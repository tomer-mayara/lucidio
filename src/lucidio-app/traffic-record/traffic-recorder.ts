import { EventStreamParser } from "../capture/event-stream-parser.ts";
import type { CaptureStop, FrameReceived, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../capture/network-event.ts";
import { type MessageCompression, ProtobufFrameCutter } from "../capture/protobuf-message.ts";
import type { BodyForm, PathWithBody, RecordingRules } from "../capture/recording-rules.ts";
import { LeftOutFields, ProtobufTrees } from "./protobuf-tree.ts";
import { Redaction } from "./redaction.ts";
import type { CaptureStoppedLine, FailedLine, FrameLine, LostLine, ProtobufTree, RequestLine, ResponseLine, TrafficSink, UnreadEvent } from "./traffic-line.ts";

/** The response event of a request: its status and the media type of its body. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/** The event that the tap could not get a body. */
type BodyLost = Extract<NetworkEvent, { kind: "lost" }>;

/** The kind of host of an address (plan, item 12, decision 3). */
type HostKind = "product" | "sign-in" | "other";

/** The form of each body of a request that the recorder reads. A body with no form is a body that the recorder does not read. */
interface BodyForms {
  readonly request?: BodyForm;
  readonly response?: BodyForm;
  /** The fields that the recorder leaves out of a protobuf request body (ticket ER01). Absent: none. */
  readonly requestLeftOut?: LeftOutFields;
}

/**
 * A path that the product lists with a body (plan of more AI products, rule
 * 15), as its parts between `/`. A part `*` matches one part that is not
 * empty.
 */
class ListedPath {
  private readonly path: string;
  private readonly parts: readonly string[];
  /** The fields that the recorder leaves out of the request body. */
  private readonly leftOut: LeftOutFields;
  /** The form of each body of the path, and the fields that the recorder leaves out of its request body. */
  readonly forms: BodyForms;

  /** Left-out fields of a request body that is not protobuf are an error: the recorder would keep their text. */
  private constructor(listed: PathWithBody) {
    if (listed.requestFieldsLeftOut !== undefined && listed.requestBody !== "protobuf") {
      throw new TypeError(`The path ${listed.path} has left-out fields, and its request body is not protobuf.`);
    }
    this.path = listed.path;
    this.parts = listed.path.split("/");
    this.leftOut = LeftOutFields.of(listed.requestFieldsLeftOut ?? []);
    this.forms = { request: listed.requestBody, response: listed.responseBody, requestLeftOut: this.leftOut };
  }

  /**
   * The listed paths, in their order. The recorder uses the first listed
   * path that matches a path. Thus two listed paths that can match the same
   * path, and that leave out other fields, are an error (ticket ER01): the
   * order of the list would decide which fields the recorder leaves out.
   */
  static all(listed: readonly PathWithBody[]): ListedPath[] {
    const paths = listed.map((each) => new ListedPath(each));
    for (const [index, path] of paths.entries()) {
      const other = paths.slice(index + 1).find((each) => path.canMatchSamePathAs(each) && !path.leftOut.equals(each.leftOut));
      if (other !== undefined) throw new TypeError(`The paths ${path.path} and ${other.path} can match the same path, and they leave out other fields.`);
    }
    return paths;
  }

  matches(path: string): boolean {
    const parts = path.split("/");
    return parts.length === this.parts.length && this.parts.every((part, index) => (part === "*" ? parts[index] !== "" : part === parts[index]));
  }

  /** True when a path can match this listed path and the other: at each place, the same part, or `*` and a part that is not empty. */
  private canMatchSamePathAs(other: ListedPath): boolean {
    return (
      this.parts.length === other.parts.length &&
      this.parts.every((part, index) => {
        const otherPart = other.parts[index];
        return part === otherPart || (part === "*" && otherPart !== "") || (otherPart === "*" && part !== "");
      })
    );
  }
}

/** A text of a line after the redaction and the cut, with `truncated: true` when the cut removed a part. */
interface CutText {
  readonly text: string;
  readonly truncated?: true;
}

/**
 * Makes the texts of the lines: the bodies and the frames. First it replaces
 * the tokens and the IDs in the whole text, and then it cuts the text at
 * 1 MiB (plan, item 12, decision 3). Thus no part of a value stays at the
 * cut, as it could if the cut came first.
 */
class LineTexts {
  /** The most UTF-8 bytes of a text or a tree in a line: 1 MiB. */
  static readonly maxBytes = 1_048_576;
  static readonly encoder = new TextEncoder();
  /** The fields of a line for a text body larger than the limit of `BodyLimit`: `truncated: true`, and no text (ticket ER25). */
  static readonly tooLarge = { truncated: true, body: "" } as const;
  /** The fields of a frame line for a text frame larger than the limit of `BodyLimit`, with its size: `truncated: true`, and no text (ticket ER28). */
  static readonly tooLargeFrame = { truncated: true, data: "" } as const;
  /** The count of the UTF-16 code units that `bytes()` encodes at one time. */
  private static readonly countUnits = 16_384;
  /** The place where `bytes()` encodes a part of a text: 3 bytes for each code unit, the most that a code unit can need. */
  private static readonly countPlace = new Uint8Array(3 * LineTexts.countUnits);

  constructor(private readonly redaction: Redaction) {}

  /**
   * The size of the text in UTF-8 bytes. It encodes the text in parts of
   * 16 Ki code units into one place of 48 KiB, so it makes no copy of a long
   * text (ticket ER25). A part does not end between the two code units of a
   * character.
   */
  static bytes(text: string): number {
    let bytes = 0;
    for (let start = 0; start < text.length; ) {
      let end = Math.min(start + LineTexts.countUnits, text.length);
      if (end < text.length && LineTexts.isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
      bytes += LineTexts.encoder.encodeInto(text.slice(start, end), LineTexts.countPlace).written;
      start = end;
    }
    return bytes;
  }

  /** True for the first code unit of a pair, which can be the first half of a character. */
  private static isHighSurrogate(unit: number): boolean {
    return unit >= 0xd800 && unit <= 0xdbff;
  }

  /** The `body` field of a line for this text, and `truncated: true` when the cut removed a part. */
  body(text: string): { readonly truncated?: true; readonly body: string } {
    const { text: body, ...cut } = this.cut(text);
    return { ...cut, body };
  }

  /** The `data` field of a frame line for this text, and `truncated: true` when the cut removed a part. */
  data(text: string): { readonly truncated?: true; readonly data: string } {
    const { text: data, ...cut } = this.cut(text);
    return { ...cut, data };
  }

  /** The text with each token and each ID replaced, and then cut at 1 MiB, before the first character that does not fit. */
  private cut(text: string): CutText {
    const redacted = this.redaction.text(text);
    // A UTF-16 code unit is 3 UTF-8 bytes or fewer, thus a short text fits.
    if (redacted.length * 3 <= LineTexts.maxBytes) return { text: redacted };
    // encodeInto() writes only whole characters, and `read` counts the UTF-16 code units of these characters.
    const { read } = LineTexts.encoder.encodeInto(redacted, new Uint8Array(LineTexts.maxBytes));
    return read === redacted.length ? { text: redacted } : { text: redacted.slice(0, read), truncated: true };
  }
}

/** The fields of a line for a body: its size, and the text or the tree of the body, or why the recorder cannot read it. */
type BodyFields = Pick<ResponseLine, "bytes" | "body" | "truncated" | "protobuf" | "unread">;

/**
 * The limit of memory of the recorder for a body that it reads whole: as
 * text, or as the tree of one message (ticket ER25), and for the text of a
 * WebSocket frame (ticket ER28). It is 4 MiB, as for the message of a frame:
 * the number of the limit of the app for an event (`EventStreamParser.appLimit`).
 * The recorder checks the size of a body before it makes the text or the
 * tree of the body, and it keeps no piece of a larger body. The line of a
 * larger body has only the size.
 */
class BodyLimit {
  static readonly maxBytes = EventStreamParser.appLimit.maxEventCharacters;

  /** True when a body of this count of bytes is larger than the limit. */
  static exceeds(bytes: number): boolean {
    return bytes > BodyLimit.maxBytes;
  }

  /** True when the text has more UTF-8 bytes than the limit. The check makes no copy of the text. */
  static exceedsText(text: string): boolean {
    // A UTF-16 code unit is 1 UTF-8 byte or more.
    return text.length > BodyLimit.maxBytes || LineTexts.bytes(text) > BodyLimit.maxBytes;
  }
}

/**
 * The response body of an open request whose body the recorder reads. It
 * counts the size of the body, and keeps the part that the line has. A piece
 * is text from a data event, or bytes from a bytes event.
 */
abstract class ResponseBody {
  /** The size of the body so far: the count of the bytes, or the UTF-8 bytes of the text. */
  private size = 0;

  take(piece: string | Uint8Array): void {
    this.size += typeof piece === "string" ? LineTexts.bytes(piece) : piece.length;
    this.keep(piece, this.size);
  }

  /** The fields of the response line for the body so far. */
  fields(): BodyFields {
    return { bytes: this.size, ...this.kept(this.size) };
  }

  /** The bytes of a piece: a text from a data event is UTF-8. */
  protected static bytes(piece: string | Uint8Array): Uint8Array {
    return typeof piece === "string" ? LineTexts.encoder.encode(piece) : piece;
  }

  /** Keeps the piece, when the line has the body. `size` is the size of the body with the piece. */
  protected abstract keep(piece: string | Uint8Array, size: number): void;

  /** The fields of the response line for the part of the body that it keeps. `size` is the size of the body so far. */
  protected abstract kept(size: number): BodyFields;
}

/** A body whose line has only the size, for a media type that the line does not keep. */
class SizedBody extends ResponseBody {
  protected keep(): void {}

  protected kept(): BodyFields {
    return {};
  }
}

/**
 * A body that the line keeps whole: as text, or as the tree of one message.
 * The recorder keeps its pieces until the end of the request. Above the
 * limit of `BodyLimit`, it keeps no piece, and the line has only the size
 * (ticket ER25).
 */
abstract class WholeBody<Piece> extends ResponseBody {
  private readonly pieces: Piece[] = [];

  /** `tooLarge` is the fields of the line for a body larger than the limit. */
  constructor(private readonly tooLarge: BodyFields) {
    super();
  }

  protected keep(piece: string | Uint8Array, size: number): void {
    if (BodyLimit.exceeds(size)) this.pieces.length = 0;
    else this.pieces.push(this.pieceOf(piece));
  }

  protected kept(size: number): BodyFields {
    return BodyLimit.exceeds(size) ? this.tooLarge : this.whole(this.pieces);
  }

  /** The piece in the form that the body keeps. */
  protected abstract pieceOf(piece: string | Uint8Array): Piece;

  /** The fields of the line for the whole body, from its pieces in their order. */
  protected abstract whole(pieces: readonly Piece[]): BodyFields;
}

/** A body that the line keeps as text. It makes text of bytes with a UTF-8 decoder. */
class TextBody extends WholeBody<string> {
  private readonly decoder = new TextDecoder();

  constructor(private readonly texts: LineTexts) {
    super(LineTexts.tooLarge);
  }

  protected pieceOf(piece: string | Uint8Array): string {
    return typeof piece === "string" ? piece : this.decoder.decode(piece, { stream: true });
  }

  protected whole(pieces: readonly string[]): BodyFields {
    return this.texts.body(pieces.join("") + this.decoder.decode());
  }
}

/** A protobuf body of one message or one frame, which the line keeps as a tree. */
class ProtobufBody extends WholeBody<Uint8Array> {
  constructor(private readonly bodies: LineBodies) {
    super(LineBodies.tooLarge);
  }

  protected pieceOf(piece: string | Uint8Array): Uint8Array {
    return ResponseBody.bytes(piece);
  }

  protected whole(pieces: readonly Uint8Array[]): BodyFields {
    const bytes = new Uint8Array(pieces.reduce((size, piece) => size + piece.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      bytes.set(piece, offset);
      offset += piece.length;
    }
    return this.bodies.protobuf(bytes, LeftOutFields.none);
  }
}

/**
 * The list of the trees of a protobuf body of more than one frame: of an event
 * stream, or of a response of the type `application/connect+proto`. A line
 * keeps at most 1 MiB of the list in JSON. When a tree does not fit, the list
 * is truncated, and takes no later tree.
 */
class TreeList {
  private readonly trees: (ProtobufTree | UnreadEvent)[] = [];
  /** The size of the list in JSON, in UTF-8 bytes: `[]`, each tree, and a comma between two trees. */
  private listBytes = 2;
  private isTruncated = false;

  /** True when a tree did not fit in 1 MiB, or when the body stopped the list. Then the list takes no later tree. */
  get truncated(): boolean {
    return this.isTruncated;
  }

  /** Adds the tree at the end of the list, when it fits in 1 MiB. */
  add(tree: ProtobufTree | UnreadEvent): void {
    if (this.isTruncated) return;
    const listBytes = this.bytesWith(tree);
    if (listBytes > LineTexts.maxBytes) {
      this.isTruncated = true;
      return;
    }
    this.trees.push(tree);
    this.listBytes = listBytes;
  }

  /** Stops the list: it takes no later tree, and the line has `truncated`. */
  stop(): void {
    this.isTruncated = true;
  }

  /**
   * The fields of the line for the list. `last` is an item after the trees,
   * for example the bytes at the end of a body that are not a complete
   * frame. The fields have it when it fits in 1 MiB. The list does not keep
   * it.
   */
  fields(last?: UnreadEvent): BodyFields {
    if (last === undefined || this.isTruncated) return this.listFields(this.isTruncated);
    return this.bytesWith(last) <= LineTexts.maxBytes ? { protobuf: [...this.trees, last] } : this.listFields(true);
  }

  private listFields(truncated: boolean): BodyFields {
    return { ...(truncated ? { truncated: true } : {}), protobuf: this.trees };
  }

  /** The size of the list in JSON with this tree at its end. */
  private bytesWith(tree: ProtobufTree | UnreadEvent): number {
    return this.listBytes + LineTexts.bytes(JSON.stringify(tree)) + (this.trees.length > 0 ? 1 : 0);
  }
}

/**
 * A protobuf body of an event stream, in which each data is base64 of a
 * frame. The line keeps the list of the trees, in the order of the events.
 * It reads each event when the event is complete. When the lines of an event
 * have more than 4 Mi characters, the list stops, as for a frame with a
 * message of more than 4 MiB (ticket ER25). The parser stops while it reads
 * the event, so the recorder does not join, decode or read the event, and
 * the list is the same for each cut of the pieces.
 */
class ProtobufStream extends ResponseBody {
  /** The parser of the events, with the limit of a body as a count of characters. Undefined when the list stopped: then the recorder keeps no text of the stream. */
  private parser: EventStreamParser | undefined = new EventStreamParser({ maxEventCharacters: BodyLimit.maxBytes });
  private readonly decoder = new TextDecoder();
  private readonly trees = new TreeList();

  constructor(private readonly protobuf: ProtobufTrees) {
    super();
  }

  protected keep(piece: string | Uint8Array): void {
    if (this.parser === undefined) return;
    const text = typeof piece === "string" ? piece : this.decoder.decode(piece, { stream: true });
    for (const event of this.parser.push(text)) {
      this.trees.add(this.protobuf.event(event.data));
      if (this.trees.truncated) break;
    }
    if (this.parser.stopped) this.trees.stop();
    if (this.trees.truncated) this.parser = undefined;
  }

  protected kept(): BodyFields {
    return this.trees.fields();
  }
}

/**
 * A protobuf body of the type `application/connect+proto`: the frames of the
 * Connect protocol, one after the other, with no base64 and no event (ticket
 * T40). The line keeps the list of the trees, in the order of the frames. It
 * reads each frame when the frame is complete. A frame with a message of more
 * than 4 MiB stops the list, as a tree that does not fit in 1 MiB does.
 */
class ProtobufFrames extends ResponseBody {
  private readonly cutter = new ProtobufFrameCutter();
  private readonly trees = new TreeList();

  constructor(private readonly protobuf: ProtobufTrees) {
    super();
  }

  protected keep(piece: string | Uint8Array): void {
    if (this.trees.truncated) return;
    for (const frame of this.cutter.push(ResponseBody.bytes(piece))) {
      this.trees.add(this.protobuf.frame(frame));
      if (this.trees.truncated) return;
    }
    if (this.cutter.stopped) this.trees.stop();
  }

  /** The trees, and at the end the bytes after the last complete frame, for example of a request that the page aborted. */
  protected kept(): BodyFields {
    const incomplete = this.cutter.incompleteBytes;
    return this.trees.fields(incomplete === 0 ? undefined : { unread: "frame not complete", bytes: incomplete });
  }
}

/** Makes the body fields of the lines: a text body with the redaction and the cut, and a protobuf body as a tree. */
class LineBodies {
  /** The fields of a line for a protobuf body of one message larger than the limit of `BodyLimit`: the cause, and no part of the body (ticket ER25). */
  static readonly tooLarge = { unread: "body larger than 4 MiB" } as const;
  private static readonly decoder = new TextDecoder();

  constructor(
    private readonly texts: LineTexts,
    private readonly trees: ProtobufTrees,
  ) {}

  /**
   * True for a media type whose body a line keeps as text:
   * `application/json`, a type that ends in `+json`, `text/event-stream` or
   * `text/plain`.
   */
  private static keeps(type: string): boolean {
    return type === "application/json" || type.endsWith("+json") || type === "text/event-stream" || type === "text/plain";
  }

  /** The body fields of a request line for the body of the request event, in the form of the request body. */
  request(forms: BodyForms, event: RequestSent): Pick<RequestLine, "body" | "truncated" | "bytes" | "protobuf" | "unread"> {
    switch (forms.request) {
      case undefined:
        return {};
      case "text":
        return this.requestText(event);
      case "protobuf":
        return event.bytes === undefined ? {} : this.protobuf(event.bytes, forms.requestLeftOut ?? LeftOutFields.none);
    }
  }

  /**
   * The body fields of a request line for a text body: the text of the
   * event, or its bytes as UTF-8. The recorder checks the size of the body
   * before it decodes the bytes or redacts the text (ticket ER25).
   */
  private requestText({ body, bytes }: RequestSent): Pick<RequestLine, "body" | "truncated"> {
    if (body !== undefined) return BodyLimit.exceedsText(body) ? LineTexts.tooLarge : this.texts.body(body);
    if (bytes === undefined) return {};
    return BodyLimit.exceeds(bytes.length) ? LineTexts.tooLarge : this.texts.body(LineBodies.decoder.decode(bytes));
  }

  /**
   * The body fields of a line for a protobuf body of one message or one
   * frame: the size of the body, and its tree, with no value of the fields
   * that `leftOut` names. When the recorder cannot read the body, or its
   * tree has more than 1 MiB in JSON, the line has the cause in `unread`, and
   * no part of the body. The recorder makes no tree of a body larger than
   * the limit of `BodyLimit` (ticket ER25).
   */
  protobuf(bytes: Uint8Array, leftOut: LeftOutFields): Pick<RequestLine, "bytes" | "protobuf" | "unread"> {
    if (BodyLimit.exceeds(bytes.length)) return { bytes: bytes.length, ...LineBodies.tooLarge };
    const read = this.trees.body(bytes, leftOut);
    const tooLarge = "protobuf" in read && LineTexts.bytes(JSON.stringify(read.protobuf)) > LineTexts.maxBytes;
    return { bytes: bytes.length, ...(tooLarge ? { unread: "tree larger than 1 MiB" } : read) };
  }

  /**
   * The response body of a request whose body the recorder reads in this
   * form. On a path with protobuf bodies, a body of the media type
   * `application/proto` is a tree. An event stream is a list of trees, one
   * for each event. A body of the type `application/connect+proto` is a list
   * of trees, one for each frame (ticket T40). Another body is text, as
   * before rule 15: the line keeps it only for a media type of `keeps()`.
   */
  response(form: BodyForm, contentType: string): ResponseBody {
    const type = contentType.toLowerCase();
    if (form === "protobuf" && type === "application/proto") return new ProtobufBody(this);
    if (form === "protobuf" && type === "text/event-stream") return new ProtobufStream(this.trees);
    if (form === "protobuf" && type === "application/connect+proto") return new ProtobufFrames(this.trees);
    return LineBodies.keeps(type) ? new TextBody(this.texts) : new SizedBody();
  }
}

/** A request that started and did not end. It holds the response and its data until the end of the request. */
class OpenRequest {
  private response: ResponseStarted | undefined;
  /** The response body so far. Undefined when the line has no size and no body. */
  private body: ResponseBody | undefined;

  constructor(
    private readonly id: string,
    /** The form of the response body, or undefined when the recorder does not read it. */
    private readonly responseForm: BodyForm | undefined,
    private readonly bodies: LineBodies,
  ) {}

  /**
   * The status came. The line has the size of the body when the recorder
   * reads the body and the status is not an HTTP error, from 400 to 599. It
   * also has the body when the line keeps it. For another body, the
   * recorder counts the bytes and does not keep the data.
   */
  respond(event: ResponseStarted): void {
    this.response = event;
    const sized = this.responseForm !== undefined && (event.status < 400 || event.status > 599);
    this.body = sized ? this.bodies.response(this.responseForm, event.contentType) : undefined;
  }

  append(piece: string | Uint8Array): void {
    this.body?.take(piece);
  }

  /** The tap could not get the response body: the line has no size and no body. */
  loseResponseBody(): void {
    this.body = undefined;
  }

  /** The response line at the end of the request, with the data so far. Undefined when the status did not come. */
  responseLine(endTime: string, errorText: string | undefined): ResponseLine | undefined {
    if (this.response === undefined) return undefined;
    const { time, status, contentType } = this.response;
    return { kind: "response", time, endTime, id: this.id, status, contentType, ...(errorText === undefined ? {} : { errorText }), ...this.body?.fields() };
  }
}

/**
 * Records the traffic of the AI product for Phase 0 tasks of the product
 * brief (plan, item 12). It takes the events of the network tap in the place
 * of the reader of the capture, and writes one line for each request, each
 * end of a request, each lost body and each frame, in the order of the
 * events (decision 5). Each text in a line has its tokens and its IDs
 * replaced (decision 4), so no raw value goes to the sink. One redaction
 * serves all lines, so a value gets the same placeholder in each line. The
 * AI product declares its sign-in hosts and its recording rules: its paths
 * with no body, and can be its paths with a body (plan of more AI products,
 * rules 2 and 15).
 *
 * The recorder reads (decision 3):
 *
 * - the host of the AI product, with its port, and each of its subdomains:
 *   each request and its response, and each frame that the page receives on
 *   a WebSocket. It reads no body of a path with no body, for example a path
 *   whose response has the sign-in token of the page, and no response body
 *   of a static file, whose address ends in a type such as `.js` or `.png`.
 *   When the product lists no path with a body, it reads each other body as
 *   text. When the product lists its paths with a body, it reads only the
 *   bodies that a listed path names, each as text or as protobuf. It writes
 *   a protobuf body as a tree in `protobuf`, or, when it cannot read the
 *   body, its size and the cause in `unread`. In a protobuf request body, a
 *   field that the listed path leaves out has only the count of its bytes,
 *   and a value that holds it has no text reading (ticket ER01). For an
 *   event stream, and for a response of the type `application/connect+proto`,
 *   whose body is the frames one after the other, `protobuf` is a list of
 *   trees. In a frame of the Connect protocol, it reads the message of the
 *   flag 0, and the message of the flag 1 after it removes the compression.
 *   The tree of a compressed message names the compression. It does not
 *   read the message of a frame that ends a stream (the flags 2 and 3). A
 *   listed path names no WebSocket, so the line of a frame then has only the
 *   size of the frame;
 * - another host, also the host name of the AI product on another port, for
 *   example the storage host of the uploads: each request and its response,
 *   with no body;
 * - a sign-in host: nothing, because the body of a sign-in request can have
 *   a password. Also when the host is a subdomain of the AI product.
 *
 * The recorder writes no line for an event of a request that it does not
 * know, for example a request to a sign-in host after a redirect.
 *
 * The recorder has a limit of memory (ticket ER25). It reads a body of
 * 4 MiB or less as text or as the tree of one message: the line of a larger
 * body has only its size. So does a WebSocket text frame of more than
 * 4 MiB (ticket ER28). In an event stream, an event whose lines have
 * more than 4 Mi characters stops the list, also when it does not end. A
 * value with two readings has only the count of its bytes when its size
 * times the count of its found values is more than 64 Mi. The other bodies
 * already have a limit: a frame of `application/connect+proto` has 4 MiB or
 * less, and a list of trees has 1 MiB or less in JSON.
 */
export class TrafficRecorder implements NetworkReader {
  /** A path that ends in the type of a static file. */
  private static readonly staticFile = /\.(?:js|mjs|css|map|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico|mp3|mp4|webm|wasm)$/i;

  private static readonly bothBodies: BodyForms = { request: "text", response: "text" };
  private static readonly requestBodyOnly: BodyForms = { request: "text" };
  private static readonly noBody: BodyForms = {};

  private readonly signInHosts: ReadonlySet<string>;
  private readonly pathsWithNoBody: ReadonlySet<string>;
  /** The paths that the product lists with a body, or undefined when the product lists none. */
  private readonly pathsWithBody: readonly ListedPath[] | undefined;
  private readonly texts: LineTexts;
  private readonly bodies: LineBodies;
  /** The requests that started and did not end, by request ID, in the order in which they started. */
  private readonly open = new Map<string, OpenRequest>();

  /**
   * `product` is the address of the AI product, for example its start page.
   * `signInHosts` are the host names of its sign-in pages. `rules` are the
   * recording rules of the AI product: the paths on its host whose bodies
   * the recorder does not read, and the paths whose bodies it reads, if the
   * product lists them. The recorder writes the lines to `sink`.
   * `compression` removes the compression of the message of a frame with the
   * flag 1 (ticket T29). `redaction` replaces the tokens and the IDs.
   */
  constructor(
    private readonly product: URL,
    signInHosts: readonly string[],
    rules: RecordingRules,
    private readonly sink: TrafficSink,
    compression: MessageCompression,
    private readonly redaction = new Redaction(),
  ) {
    this.signInHosts = new Set(signInHosts.map((host) => host.toLowerCase()));
    this.pathsWithNoBody = new Set(rules.pathsWithNoBody);
    this.pathsWithBody = rules.pathsWithBody === undefined ? undefined : ListedPath.all(rules.pathsWithBody);
    this.texts = new LineTexts(redaction);
    this.bodies = new LineBodies(this.texts, new ProtobufTrees(redaction, compression));
  }

  /**
   * The bodies that the recorder reads of a request to this address, or
   * undefined for a sign-in host. It reads the bodies of a path with
   * protobuf bodies as bytes. The method does not change them.
   */
  reads(_method: string, url: string): ReadBodies | undefined {
    const forms = this.formsOf(url);
    if (forms === undefined) return undefined;
    const bytes = forms.request === "protobuf" || forms.response === "protobuf";
    return { requestBody: forms.request !== undefined, responseBody: forms.response !== undefined, ...(bytes ? { bytes } : {}) };
  }

  /** True for a WebSocket to the host of the AI product or to one of its subdomains. */
  readsSocket(url: string): boolean {
    return URL.canParse(url) && this.hostOf(new URL(url)) === "product";
  }

  receive(event: NetworkEvent): void {
    switch (event.kind) {
      case "request":
        return this.start(event);
      case "response":
        return this.open.get(event.requestId)?.respond(event);
      case "data":
        return this.open.get(event.requestId)?.append(event.data);
      case "bytes":
        return this.open.get(event.requestId)?.append(event.bytes);
      case "lost":
        return this.lose(event);
      case "finished":
        return this.end(event.requestId, event.time, undefined);
      case "failed":
        return this.end(event.requestId, event.time, event.errorText);
      case "frame":
        return this.frame(event);
      case "document-replaced":
        // A recording keeps only the traffic, as before ticket ER11. The format of its lines does not change.
        return;
    }
  }

  /**
   * Writes the response line of each open request whose status came, with
   * the data so far and the error text `capture stopped`, and forgets the
   * open requests. Then writes one `capture-stopped` line, for each cause,
   * also for `quit`.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    const open = [...this.open.values()];
    this.open.clear();
    for (const request of open) {
      const line = request.responseLine(time, "capture stopped");
      if (line !== undefined) this.sink.write(line);
    }
    const stopped: CaptureStoppedLine = { kind: "capture-stopped", time, cause };
    this.sink.write(stopped);
  }

  /**
   * The form of each body that the recorder reads of a request to this
   * address, or undefined for a sign-in host. An address that does not parse
   * is on another host.
   */
  private formsOf(url: string): BodyForms | undefined {
    const address = URL.canParse(url) ? new URL(url) : undefined;
    if (address === undefined) return TrafficRecorder.noBody;
    switch (this.hostOf(address)) {
      case "sign-in":
        return undefined;
      case "other":
        return TrafficRecorder.noBody;
      case "product":
        return this.productFormsOf(address.pathname);
    }
  }

  /** The form of each body that the recorder reads of a path on the host of the AI product. */
  private productFormsOf(path: string): BodyForms {
    if (this.pathsWithNoBody.has(path)) return TrafficRecorder.noBody;
    if (this.pathsWithBody !== undefined) {
      return this.pathsWithBody.find((each) => each.matches(path))?.forms ?? TrafficRecorder.noBody;
    }
    return TrafficRecorder.staticFile.test(path) ? TrafficRecorder.requestBodyOnly : TrafficRecorder.bothBodies;
  }

  /** A sign-in host, the host of the AI product with its port or one of its subdomains, or another host. */
  private hostOf(address: URL): HostKind {
    if (this.signInHosts.has(address.hostname)) return "sign-in";
    if (address.host === this.product.host || address.hostname.endsWith(`.${this.product.hostname}`)) return "product";
    return "other";
  }

  /**
   * Writes the request line at once. A request with the ID of an open
   * request, as after a redirect, is a new request: it takes the place of
   * the old one. The recorder makes the line before it opens the request.
   * Thus an error of the redaction leaves no part of the request.
   */
  private start(event: RequestSent): void {
    this.open.delete(event.requestId);
    const forms = this.formsOf(event.url);
    if (forms === undefined) return;
    const body = this.bodies.request(forms, event);
    const line: RequestLine = { kind: "request", time: event.time, id: event.requestId, method: event.method, url: this.redaction.text(event.url), ...body };
    this.open.set(event.requestId, new OpenRequest(event.requestId, forms.response, this.bodies));
    this.sink.write(line);
  }

  private lose(event: BodyLost): void {
    const request = this.open.get(event.requestId);
    if (request === undefined) return;
    if (event.body === "response") request.loseResponseBody();
    const line: LostLine = { kind: "lost", time: event.time, id: event.requestId, body: event.body };
    this.sink.write(line);
  }

  /** Writes the response line, or a `failed` line when the request failed before its status. */
  private end(requestId: string, time: string, errorText: string | undefined): void {
    const request = this.open.get(requestId);
    if (request === undefined) return;
    this.open.delete(requestId);
    const response = request.responseLine(time, errorText);
    if (response !== undefined) return this.sink.write(response);
    if (errorText === undefined) return;
    const failed: FailedLine = { kind: "failed", time, id: requestId, errorText };
    this.sink.write(failed);
  }

  /**
   * Writes the frame line. For a product that lists its paths, the line has
   * only the size of the frame, and its text does not go to the redaction.
   * For another product, a frame of more than 4 MiB in UTF-8 also has only
   * its size, with `truncated` and empty data (ticket ER28): the redaction
   * gets no part of it, as for a text body over the limit of `BodyLimit`.
   */
  private frame(event: FrameReceived): void {
    const head = { kind: "frame", time: event.time, id: event.requestId } as const;
    const bytes = LineTexts.bytes(event.data);
    let line: FrameLine;
    if (this.pathsWithBody !== undefined) line = { ...head, bytes };
    else if (BodyLimit.exceeds(bytes)) line = { ...head, bytes, ...LineTexts.tooLargeFrame };
    else line = { ...head, ...this.texts.data(event.data) };
    this.sink.write(line);
  }
}
