import type { CaptureStop } from "../capture/network-event.ts";
import type { CompressionName } from "../capture/protobuf-message.ts";

/**
 * One line of a traffic recording (plan, item 12, decision 5). The recorder
 * writes the lines in the order of the events. Each text in a line has no
 * token and no ID of the AI product: the recorder replaced them with
 * placeholders before it made the line (decision 4).
 *
 * Each time is in UTC, with milliseconds: `YYYY-MM-DDTHH:mm:ss.sssZ`. `id` is
 * the browser's ID of the request or of the WebSocket. It is not an ID of the
 * AI product.
 */
export type TrafficLine = RequestLine | ResponseLine | FailedLine | LostLine | FrameLine | CaptureStoppedLine;

/**
 * A protobuf message in a line (plan of more AI products, rule 15): a JSON
 * object with one key for each field number, for example `{ "1": "Hello" }`.
 * The key of a field is never a word, so each form of a value has one
 * meaning. See `ValueTree`.
 */
export interface MessageTree {
  readonly [fieldNumber: string]: ValueTree | readonly ValueTree[];
}

/**
 * The form of one value of a field in a tree. A field that occurs more than
 * one time has a list of its values, in the order of the message.
 *
 * - A JSON number: a varint of `Number.MAX_SAFE_INTEGER` or less.
 * - `{ "varint": "18446744073709551615" }`: a larger varint, as its decimal digits.
 * - `{ "fixed32": "0000803f" }` and `{ "fixed64": "000000000000f03f" }`: a
 *   32-bit or a 64-bit value, as the hex digits of its bytes, in the order of
 *   the message.
 * - A JSON string: a value with a length that is text, after the redaction.
 * - A `MessageTree`: a value with a length that is a message.
 * - `{ "text": …, "message": … }`: a value with a length that has the two
 *   readings. A reading stays only when it shows no token and no ID that the
 *   redaction finds in one of the two readings, at any place, and when it
 *   hides each byte of the value that the redaction removes in a query or a
 *   fragment of the other reading, at the same place in the bytes of the
 *   value (ticket ER02 and its review). The text reading shows its text
 *   after the redaction. The message reading shows the bytes of the value,
 *   with each text in it after the redaction. When only one reading stays,
 *   the tree has only that reading. When no reading stays, the tree has
 *   `{ "bytes": … }`. So does a value whose size in bytes, times the count
 *   of the tokens and the IDs that the redaction finds in its two readings,
 *   is more than 64 Mi: the recorder does not check its readings (ticket
 *   ER25).
 * - `{ "bytes": 32 }`: another value with a length, as the count of its
 *   bytes. A value of 0 bytes is `{ "bytes": 0 }`. A field that the product
 *   leaves out of a request body also has this form, with each wire type, and
 *   so does a value on its path that is not a message (ticket ER01). A value
 *   that holds a left-out field has no text reading. It has its message
 *   reading only when that reading passes the check of the two readings
 *   against the rest of the value as text: its bytes with no byte of a
 *   left-out value. The bytes that the rest hides are compared at their
 *   places in the value. Else it also has this form.
 */
export type ValueTree =
  | number
  | string
  | MessageTree
  | { readonly varint: string }
  | { readonly fixed32: string }
  | { readonly fixed64: string }
  | { readonly text: string; readonly message: MessageTree }
  | { readonly bytes: number };

/**
 * The message of a frame with the flag 1 (plan of more AI products, rule 15,
 * ticket T29): the name of the compression that the recorder removed, and the
 * tree of the message. For example
 * `{ "compressed": "gzip", "message": { "1": "Hello" } }`. The name is
 * `gzip`, `zstd` or `br`. Its keys are words, so it is not a message.
 */
interface CompressedTree {
  readonly compressed: CompressionName;
  readonly message: MessageTree;
}

/**
 * The tree of a protobuf body of one message or one frame, of one event of a
 * stream, or of one frame of a response of the type
 * `application/connect+proto`: a message, or a compressed message of a frame
 * with the flag 1.
 */
export type ProtobufTree = MessageTree | CompressedTree;

/**
 * An event of a stream, or a frame of a response of the type
 * `application/connect+proto`, that the recorder cannot read, in the list of
 * the trees: the cause, and the count of the bytes that the recorder did not
 * read. For example `{ "unread": "frame flag 2", "bytes": 2 }`. The bytes at
 * the end of a response of the type `application/connect+proto` that are not
 * a complete frame are the last item: `{ "unread": "frame not complete",
 * "bytes": 7 }`. A request that the page aborted can have them (ticket T40).
 */
export interface UnreadEvent {
  readonly unread: string;
  readonly bytes: number;
}

/** The browser sent a request. */
export interface RequestLine {
  readonly kind: "request";
  readonly time: string;
  readonly id: string;
  readonly method: string;
  /** The origin and the path of the address, with no query. */
  readonly url: string;
  /** The body, when the recorder reads it as text. Empty, with `truncated`, for a body of more than 4 MiB in UTF-8 (ticket ER25). */
  readonly body?: string;
  /** True when the recorder cut the body at 1 MiB, or kept no text of a body of more than 4 MiB. */
  readonly truncated?: true;
  /** The size of a protobuf body, in bytes. Only with `protobuf` or `unread`. */
  readonly bytes?: number;
  /** The tree of a protobuf body (plan of more AI products, rule 15). A body of one frame with the flag 1 has the form of a compressed message. */
  readonly protobuf?: ProtobufTree;
  /** Why the recorder cannot read a protobuf body, for example `body larger than 4 MiB` (ticket ER25). Then the line has the size of the body, and no part of it. */
  readonly unread?: string;
}

/** A request ended after its response came. The recorder writes this line at the end of the request. */
export interface ResponseLine {
  readonly kind: "response";
  /** When the status came. */
  readonly time: string;
  /** When the request ended: finished, failed, or stopped with the capture. */
  readonly endTime: string;
  readonly id: string;
  readonly status: number;
  /** The media type of the body, with no parameters. */
  readonly contentType: string;
  /**
   * The size of the body, before a cut: the count of the bytes when the
   * recorder gets the body as bytes, and the count of the UTF-8 bytes of the
   * text when it gets the body as text. Only when the recorder reads the body.
   */
  readonly bytes?: number;
  /**
   * The body, or the data so far, when the recorder reads the body as text
   * and keeps its media type. Empty, with `truncated`, for a body of more
   * than 4 MiB (ticket ER25).
   */
  readonly body?: string;
  /**
   * True when the recorder cut the body at 1 MiB, kept no text of a body of
   * more than 4 MiB, or kept only the trees of a list that fit in 1 MiB. In
   * a response of the type `application/connect+proto`, a frame with a
   * message of more than 4 MiB also stops the list: the line keeps the trees
   * before it. In an event stream, an event whose lines have more than
   * 4 Mi characters also stops the list, also when it does not end (ticket
   * ER25).
   */
  readonly truncated?: true;
  /**
   * The tree of a protobuf body, or of the data so far (plan of more AI
   * products, rule 15). For an event stream, the list of the trees of its
   * events, in their order, with an `UnreadEvent` in the place of each event
   * that the recorder cannot read. For a response of the type
   * `application/connect+proto`, whose body is the frames one after the
   * other, the list of the trees of its frames, in the same form (ticket
   * T40). The message of a frame with the flag 1 has the form of a
   * compressed message (`CompressedTree`).
   */
  readonly protobuf?: ProtobufTree | readonly (ProtobufTree | UnreadEvent)[];
  /**
   * Why the recorder cannot read a protobuf body of one message or one
   * frame, for example `body larger than 4 MiB` (ticket ER25). Then the line
   * has the size of the body, and no part of it.
   */
  readonly unread?: string;
  /** The browser's error text when the request failed after its status, or `capture stopped`. */
  readonly errorText?: string;
}

/** A request failed before its response came. */
export interface FailedLine {
  readonly kind: "failed";
  readonly time: string;
  readonly id: string;
  readonly errorText: string;
}

/** The tap could not get a body. */
export interface LostLine {
  readonly kind: "lost";
  readonly time: string;
  readonly id: string;
  readonly body: "request" | "response";
}

/**
 * The page received a text frame on a WebSocket. For a product that lists
 * no path with a body, the line has the text of the frame, or only its size
 * for a frame of more than 4 MiB in UTF-8 (ticket ER28). For a product that
 * lists its paths, the line has only the size of the frame: a listed path
 * names the bodies of a request, and no WebSocket (plan of more AI products,
 * rule 15).
 */
export type FrameLine = FrameTextLine | FrameSizeLine;

/** The fields of each frame line. `id` is the ID of the WebSocket. */
interface FrameLineHead {
  readonly kind: "frame";
  readonly time: string;
  readonly id: string;
}

/** The frame line of a product that lists no path with a body. */
interface FrameTextLine extends FrameLineHead {
  /** The text of the frame, with its tokens and its IDs replaced. Empty, with `truncated` and `bytes`, for a frame of more than 4 MiB in UTF-8 (ticket ER28). */
  readonly data: string;
  /** True when the recorder cut the frame at 1 MiB, or kept no text of a frame of more than 4 MiB. */
  readonly truncated?: true;
  /** The size of the text of a frame of more than 4 MiB, in UTF-8 bytes. Only with `truncated` and empty `data`. */
  readonly bytes?: number;
}

/** The frame line of a product that lists its paths. */
interface FrameSizeLine extends FrameLineHead {
  /** The size of the text of the frame, in UTF-8 bytes. */
  readonly bytes: number;
  readonly data?: never;
  readonly truncated?: never;
}

/** The tap stopped (plan, rule 14). The cause `quit` also gives this line. */
export interface CaptureStoppedLine {
  readonly kind: "capture-stopped";
  readonly time: string;
  readonly cause: CaptureStop;
}

/** Takes the lines of a recording, for example to write them to a file. */
export interface TrafficSink {
  write(line: TrafficLine): void;
}
