/**
 * What the network tap tells a reader about one request or one WebSocket, or
 * about the page (`document-replaced`). Each event of a request or a
 * WebSocket has the browser's ID of the request or of the WebSocket. Each
 * event has the time when the event occurred, in UTC, with milliseconds:
 * `YYYY-MM-DDTHH:mm:ss.sssZ`. The tap keeps only what a reader needs. An
 * event never has a header or a cookie, or a frame that the page sent.
 *
 * The events of a request come in this order: the request, the response, the
 * pieces of the response body, and then the end: `finished` or `failed`.
 * Each piece is a `data` event with text, or a `bytes` event for a request
 * whose bodies the reader reads as bytes (`ReadBodies.bytes`). Thus one
 * reader can get `data` events for one request and `bytes` events for
 * another. No event has a body as text and as bytes. A request can end
 * before its response. A redirect ends a request with the response with the
 * 3xx status and `finished`. Then the request to the new address starts,
 * with the same request ID. The tap gives no data of an HTTP error, a status
 * from 400 to 599: the end of the request comes after the response. When the
 * tap cannot get a body that the reader names, `lost` comes in the place of
 * that body. When the capture stops for a cause other than "quit" before the
 * tap has a body, no `lost` comes: see `NetworkReader.captureStopped()`.
 *
 * The `document-replaced` event comes in the order of the events: after the
 * events that the browser gave before the page replaced its document. It
 * does not end a request or a WebSocket: their events can come after it.
 */
export type NetworkEvent = RequestSent | ResponseStarted | ResponseData | ResponseBytes | ResponseFinished | RequestFailed | BodyLost | FrameReceived | DocumentReplaced;

interface RequestEvent {
  /** The browser's ID of the request, or of the WebSocket for a frame. */
  readonly requestId: string;
  /** When the event occurred, in UTC, with milliseconds. */
  readonly time: string;
}

/**
 * The browser sent the request. After a redirect, the request to the new
 * address is a new request, with the same request ID.
 */
export interface RequestSent extends RequestEvent {
  readonly kind: "request";
  readonly method: string;
  /** The origin and the path of the address, with no query. */
  readonly url: string;
  /**
   * The body, as text. Absent when the request has no body, when the reader
   * does not read it, or when the reader reads the bodies of this request as
   * bytes.
   */
  readonly body?: string;
  /**
   * The exact bytes of the body, when the reader reads the bodies of this
   * request as bytes (`ReadBodies.bytes`). Then the request event has `bytes`
   * in the place of `body`. Absent when the request has no body, when the
   * body has 0 bytes, also after the tap removes gzip, or when the reader does
   * not read it. Thus a request event with no `bytes` and no `lost` event
   * after it is a request with a body of 0 bytes, or with no body.
   */
  readonly bytes?: Uint8Array;
}

/**
 * The HTTP status of the response came. At a redirect, the status is 301,
 * 302, 303, 307 or 308, the time is the time of the redirect, and the end of
 * the request comes next, at the same time, with no data.
 */
interface ResponseStarted extends RequestEvent {
  readonly kind: "response";
  readonly status: number;
  /** The media type of the body, with no parameters. Example: `text/event-stream`. */
  readonly contentType: string;
}

/**
 * The next piece of the response body, as text. For a request whose bodies
 * the reader reads as bytes, a bytes event comes in the place of this event.
 */
interface ResponseData extends RequestEvent {
  readonly kind: "data";
  readonly data: string;
}

/**
 * The next piece of the response body, as its exact bytes, for a request
 * whose bodies the reader reads as bytes (`ReadBodies.bytes`). It comes in
 * the place of the data event. The pieces come in the order of the browser.
 * A piece has 1 byte or more.
 */
interface ResponseBytes extends RequestEvent {
  readonly kind: "bytes";
  readonly bytes: Uint8Array;
}

/** The response body is complete. A redirect also ends a request with this event. */
interface ResponseFinished extends RequestEvent {
  readonly kind: "finished";
}

/** The request failed, or the page aborted it. */
interface RequestFailed extends RequestEvent {
  readonly kind: "failed";
  /** The browser's error text. Example: `net::ERR_ABORTED` when the page aborted the request. */
  readonly errorText: string;
}

/**
 * Why the tap could not get a body (ticket ER22). The cause is a fact of the
 * browser, the same for each AI product:
 *
 * - `timeout`: a CDP command of the body did not end in its time limit, 5
 *   seconds. For a response body, also when the command for the stream did
 *   not end in time, and then the browser did not give all of the body.
 * - `browser`: the browser refused the CDP command of the body, or gave no
 *   body.
 * - `encoding`: the request body has a content encoding that the tap cannot
 *   remove, or gzip that is not correct.
 * - `size`: the request body is more than 16 MiB with gzip removed.
 *
 * The tap gives `encoding` and `size` only for a request body that the
 * reader reads as bytes: see `ReadBodies.bytes`.
 */
export type LostCause = "timeout" | "browser" | "encoding" | "size";

/**
 * The tap could not get a body that the reader names, for the cause
 * `cause`. For the request body, this event comes right after the request
 * event, which then has no body. For the response body, it comes after the
 * response event, and no data of the response comes. The end of the request
 * comes as usual. When the capture stops for a cause other than "quit"
 * before the tap has the body, this event does not come: see
 * `NetworkReader.captureStopped()`.
 */
export interface BodyLost extends RequestEvent {
  readonly kind: "lost";
  readonly body: "request" | "response";
  readonly cause: LostCause;
}

/** The page received a text frame on a WebSocket. `requestId` is the ID of the WebSocket. */
export interface FrameReceived extends RequestEvent {
  readonly kind: "frame";
  /** The text of the frame. */
  readonly data: string;
}

/**
 * The page replaced its document: a navigation of the main frame to a new
 * document committed, for example at a reload or at a click on a link to
 * another page. The error page of the browser, for example when no response
 * came, is also a new document. The scripts of the old document stopped. The new document
 * has none of their state, for example the topics to which the old document
 * subscribed on a WebSocket. A change of the page inside the same document,
 * for example of the hash of the address or with the history API, is not a
 * replacement. A navigation that does not commit is not a replacement
 * either, for example a download or a response with HTTP 204. The event is of the page, so it has no
 * request ID. Its time is the time of the clock of the app at the commit,
 * because the browser gives no time for it.
 */
interface DocumentReplaced {
  readonly kind: "document-replaced";
  /** When the new document committed, by the clock of the app, in UTC, with milliseconds. */
  readonly time: string;
}

/**
 * The bodies of one request that the reader reads. A reader can name a
 * request with no body. Then it gets the request, the response and the end
 * of the request, with no body and no data, for example to know the status
 * and the media type of the response.
 */
export interface ReadBodies {
  /** True when the request event has the body of the request. */
  readonly requestBody: boolean;
  /**
   * True when the tap gives the response body: in data events, or in bytes
   * events when `bytes` is true. The tap never gives the body of an HTTP
   * error, a status from 400 to 599: the reader gets the response and the
   * end of the request, with no data and no bytes.
   */
  readonly responseBody: boolean;
  /**
   * True when the reader reads the bodies of this request as bytes (plan of
   * more AI products, rule 14). The reader tells it for each request, so it
   * can read some requests as bytes and the other requests as text. Then the
   * request event has `bytes` in the place of `body`, and each piece of the
   * response body comes in a bytes event in the place of a data event. No
   * event of this request then has a body as text. The bytes are the exact
   * bytes that the page sent and received. When the request has the header
   * `Content-Encoding: gzip`, the request event has the bytes with gzip
   * removed. A request body with another content encoding, with gzip that is
   * not correct, or of more than 16 MiB with gzip removed, is lost. The
   * default is false: the bodies come as text.
   */
  readonly bytes?: boolean;
}

/**
 * Why the capture stopped: the page crashed, the debugger detached,
 * `Network.enable` failed or did not end in time, or the app quits.
 */
export type CaptureStop = "crash" | "detach" | "enable" | "quit";

/** Reads the network events of the requests and the WebSockets that it names. */
export interface NetworkReader {
  /**
   * The bodies that the reader reads of the request with this method and
   * address, or undefined when the reader does not read the request. The
   * address has the origin and the path, with no query. The tap gets only
   * these bodies. The reader gets the events of each request that it reads,
   * also when it names no body. After a redirect, the tap asks again, for
   * the request to the new address.
   */
  reads(method: string, url: string): ReadBodies | undefined;

  /**
   * True when the reader reads the WebSocket to this ws or wss address. The
   * address has the origin and the path, with no query. The tap gives the
   * frames that the page receives only on these WebSockets.
   */
  readsSocket(url: string): boolean;

  /**
   * Takes the next event of a request or a WebSocket that the reader reads,
   * or of the page. The events come in the order in which they occurred. A
   * reader that does not need an event of the page ignores it.
   */
  receive(event: NetworkEvent): void;

  /**
   * The capture stopped at `time`, in UTC, with milliseconds. No more events
   * come for the requests that are open now. The reader writes the lines
   * that it holds, and then forgets the open requests and what it read so
   * far on the WebSockets. For each cause other than "quit", it then writes
   * one `capture-stopped` gap line with this time (plan, rule 14). When the
   * capture starts again, the events of new requests come as usual.
   *
   * At "crash" and "quit", no more frames come for the WebSockets that are
   * open now. At "detach" and "enable", the page keeps its WebSockets open.
   * When the capture starts again, their frames come again, with the same
   * IDs. The frames that the page received while the capture was stopped do
   * not come.
   *
   * When the capture stops for a cause other than "quit", the tap stops to
   * wait for each body command that waits for its result. From then until
   * this call, it also sends no new body command. Then no `lost` event comes
   * for these bodies, and the gap line tells that the body is missing. For a
   * request body, no event of the request comes. At "quit", the tap first
   * waits for each body command, up to its time limit. Thus the reader gets
   * the data that the page has.
   */
  captureStopped(time: string, cause: CaptureStop): void;
}
