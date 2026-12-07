import type { CaptureStop } from "../capture/network-event.ts";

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

/** The browser sent a request. */
export interface RequestLine {
  readonly kind: "request";
  readonly time: string;
  readonly id: string;
  readonly method: string;
  /** The origin and the path of the address, with no query. */
  readonly url: string;
  /** The body, when the recorder reads it. */
  readonly body?: string;
  /** True when the recorder cut the body at 1 MiB. */
  readonly truncated?: true;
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
  /** The size of the body in UTF-8 bytes, before a cut. Only when the recorder reads the body. */
  readonly bytes?: number;
  /** The body, or the data so far, when the recorder reads the body and keeps its media type. */
  readonly body?: string;
  /** True when the recorder cut the body at 1 MiB. */
  readonly truncated?: true;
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

/** The page received a text frame on a WebSocket. `id` is the ID of the WebSocket. */
export interface FrameLine {
  readonly kind: "frame";
  readonly time: string;
  readonly id: string;
  readonly data: string;
  /** True when the recorder cut the frame at 1 MiB. */
  readonly truncated?: true;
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
