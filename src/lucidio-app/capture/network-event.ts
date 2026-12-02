/**
 * What the network tap tells a reader about one request or one WebSocket.
 * Each event has the browser's ID of the request or of the WebSocket. It also
 * has the time when the event occurred in the browser, in UTC, with
 * milliseconds: `YYYY-MM-DDTHH:mm:ss.sssZ`. The tap keeps only what a reader
 * needs. An event never has a header or a cookie, or a frame that the page
 * sent.
 */
export type NetworkEvent = RequestSent | ResponseStarted | ResponseData | ResponseFinished | RequestFailed | FrameReceived;

interface RequestEvent {
  /** The browser's ID of the request, or of the WebSocket for a frame. */
  readonly requestId: string;
  /** When the event occurred, in UTC, with milliseconds. */
  readonly time: string;
}

/** The browser sent the request. */
export interface RequestSent extends RequestEvent {
  readonly kind: "request";
  readonly method: string;
  /** The origin and the path of the address, with no query. */
  readonly url: string;
  /** The body, as text. Absent when the request has no body. */
  readonly body?: string;
}

/** The HTTP status of the response came. */
interface ResponseStarted extends RequestEvent {
  readonly kind: "response";
  readonly status: number;
  /** The media type of the body, with no parameters. Example: `text/event-stream`. */
  readonly contentType: string;
}

/** The next piece of the response body, as text. */
interface ResponseData extends RequestEvent {
  readonly kind: "data";
  readonly data: string;
}

/** The response body is complete. */
interface ResponseFinished extends RequestEvent {
  readonly kind: "finished";
}

/** The request failed, or the page aborted it. */
interface RequestFailed extends RequestEvent {
  readonly kind: "failed";
  /** The browser's error text. Example: `net::ERR_ABORTED` when the page aborted the request. */
  readonly errorText: string;
}

/** The page received a text frame on a WebSocket. `requestId` is the ID of the WebSocket. */
export interface FrameReceived extends RequestEvent {
  readonly kind: "frame";
  /** The text of the frame. */
  readonly data: string;
}

/** Reads the network events of the requests and the WebSockets that it names. */
export interface NetworkReader {
  /**
   * True when the reader reads the request with this method and address. The
   * address has the origin and the path, with no query. The tap gets the
   * bodies only of these requests.
   */
  reads(method: string, url: string): boolean;

  /**
   * True when the reader reads the WebSocket to this ws or wss address. The
   * address has the origin and the path, with no query. The tap gives the
   * frames that the page receives only on these WebSockets.
   */
  readsSocket(url: string): boolean;

  /**
   * Takes the next event of a request or a WebSocket that the reader reads.
   * The events come in the order in which they occurred.
   */
  receive(event: NetworkEvent): void;
}
