import type { Debugger } from "electron";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { JsonObject } from "../capture/json-object.ts";
import type { CaptureStop, LostCause, NetworkEvent, NetworkReader, RequestSent } from "../capture/network-event.ts";
import { WebAddress } from "./web-address.ts";

/** A response event of the tap. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/** An event with a piece of the response body: as text, or as bytes. */
type ResponsePiece = Extract<NetworkEvent, { kind: "data" | "bytes" }>;

/** The body of a request event: `body` with text, `bytes` with bytes, or neither. */
type RequestBody = Pick<RequestSent, "body" | "bytes">;

/**
 * The two clocks of the browser at the first event of a request or a
 * WebSocket. Each later event gives only a monotonic time.
 */
class BrowserClock {
  /**
   * `wallTime` is the wall time of the first event, in seconds: of
   * `Network.requestWillBeSent` for a request, or of
   * `Network.webSocketWillSendHandshakeRequest` for a WebSocket.
   * `timestamp` is its monotonic time, in seconds.
   */
  constructor(
    private readonly wallTime: number,
    private readonly timestamp: number,
  ) {}

  /** The wall time of a monotonic timestamp of the same request or WebSocket, in UTC, with milliseconds. */
  time(timestamp: number): string {
    return BrowserClock.utc(this.wallTime + (timestamp - this.timestamp));
  }

  /** A wall time in seconds, in UTC, with milliseconds. */
  static utc(seconds: number): string {
    return new Date(Math.trunc(seconds * 1000)).toISOString();
  }
}

/**
 * The way in which the tap gives the response body of a request to the
 * reader. A request has one way, so each byte of the body reaches the reader
 * one time:
 *
 * - `ask`: the reader reads the body, and the tap did not get it from the
 *   browser yet.
 * - `stream`: the browser streams the body. The tap gave the data that came
 *   before the stream, and gives the data of each later
 *   `Network.dataReceived`.
 * - `whole`: the tap gave all of the body from `Network.getResponseBody`. It
 *   does not decode or give the data of the stream. The browser can stream
 *   the body when the result of the stream command came after the time limit.
 * - `none`: the tap does not decode or give data of the body: the reader
 *   does not read it, it is the body of an HTTP error, or the tap lost it.
 */
type BodyDelivery = "ask" | "stream" | "whole" | "none";

/** The data of a response body that the tap got when it asked the browser for the body. */
interface FirstData {
  /** `stream` when the browser streams the body and `bytes` came before the stream, or `whole` when `bytes` is all of the body. */
  readonly delivery: Extract<BodyDelivery, "stream" | "whole">;
  readonly bytes: Uint8Array | undefined;
}

/** A request that the reader reads, while the tap follows it. */
class TappedRequest extends BrowserClock {
  /** The UTF-8 decoder of the response body, or undefined when the reader reads the bodies of this request as bytes. */
  private readonly decoder: TextDecoder | undefined;
  /** The way in which the tap gives the response body: see `BodyDelivery`. */
  private delivery: BodyDelivery;

  constructor(
    wallTime: number,
    timestamp: number,
    /** True when the reader reads the response body. */
    readsResponseBody: boolean,
    /** True when the reader reads the bodies of this request as bytes. */
    readsBytes: boolean,
  ) {
    super(wallTime, timestamp);
    this.decoder = readsBytes ? undefined : new TextDecoder();
    this.delivery = readsResponseBody ? "ask" : "none";
  }

  /** True when the tap asks the browser for the response body: the reader reads it, and the tap does not ignore it. */
  get asksForResponseBody(): boolean {
    return this.delivery === "ask";
  }

  /**
   * Ignores the response body, for example when the response is an HTTP
   * error. The tap calls this at the response, before it reads data. Thus
   * the request gives no data.
   */
  ignoreResponseBody(): void {
    this.delivery = "none";
  }

  /** The tap could not get the response body. It gives no data of the body after this, also when the browser streams it later. */
  loseResponseBody(): void {
    this.delivery = "none";
  }

  /**
   * The event of the first data of the response body, or undefined when the
   * data gives nothing. From now on, the request gives the body in the way of
   * `first`: after all of the body, it gives no data of the stream.
   */
  firstPiece(requestId: string, time: string, first: FirstData): ResponsePiece | undefined {
    this.delivery = first.delivery;
    return first.bytes === undefined ? undefined : this.piece(requestId, time, first.bytes);
  }

  /**
   * The event of a piece of the response body that the browser streams, or
   * undefined when the tap does not give the data of the stream. It calls
   * `bytes` only when the tap gives the data of the stream. Thus the tap does
   * not decode a piece that it drops.
   */
  streamedPiece(requestId: string, time: string, bytes: () => Uint8Array | undefined): ResponsePiece | undefined {
    if (this.delivery !== "stream") return undefined;
    const data = bytes();
    return data === undefined ? undefined : this.piece(requestId, time, data);
  }

  /** The data event of the text that the decoder holds at the end of the body, or undefined when it holds none. */
  rest(requestId: string, time: string): ResponsePiece | undefined {
    return TappedRequest.data(requestId, time, this.decoder?.decode() ?? "");
  }

  /**
   * The event of the next piece of the response body, or undefined when the
   * piece gives nothing. When the reader reads the bodies of this request as
   * bytes, it is a bytes event with the bytes of the piece, with no decoder.
   * Else it is a data event with text. A character of text can start in one
   * piece and end in the next.
   */
  private piece(requestId: string, time: string, bytes: Uint8Array): ResponsePiece | undefined {
    if (this.decoder === undefined) return bytes.length === 0 ? undefined : { kind: "bytes", requestId, time, bytes };
    return TappedRequest.data(requestId, time, this.decoder.decode(bytes, { stream: true }));
  }

  private static data(requestId: string, time: string, data: string): ResponsePiece | undefined {
    return data === "" ? undefined : { kind: "data", requestId, time, data };
  }
}

/**
 * A body that the tap does not have: its command did not end in time, the
 * browser refused it or gave no body, or the tap cannot remove the content
 * encoding of the request body.
 */
class LostBody {
  constructor(
    /** Why the tap does not have the body, for the reader: see `LostCause` (ticket ER22). */
    readonly cause: LostCause,
    /** The error that the tap reports. */
    readonly error: unknown,
  ) {}
}

/**
 * Removes the content encoding of a request body, when the reader reads the
 * bodies of the request as bytes (plan of more AI products, rule 14). It reads
 * one request header, `Content-Encoding`, and no other header. CDP gives the
 * name of a header as the page wrote it. Thus it compares the name and the
 * value with no regard to capital letters.
 */
class ContentEncoding {
  /**
   * The most bytes of a request body after the tap removes gzip: 16 MiB.
   * The bytes come from the page, and a small gzip body can become very
   * large.
   */
  private static readonly limit = 16 * 1024 * 1024;
  private static readonly gunzip = promisify(gunzip);

  /**
   * The bytes of a request body with its content encoding removed. A request
   * with no `Content-Encoding` header, or with the value `identity`, has no
   * encoding: the bytes do not change. For the value `gzip`, it removes gzip
   * with the asynchronous `gunzip` of `node:zlib`, so the main process does
   * not wait for it. Gives a lost body for another value and for gzip that is
   * not correct, with the cause `encoding`, and for a body of more than
   * `limit` bytes after it removes gzip, with the cause `size`.
   */
  static async decoded(headers: unknown, bytes: Uint8Array): Promise<Uint8Array | LostBody> {
    const encoding = ContentEncoding.of(headers);
    if (encoding === undefined || encoding === "identity") return bytes;
    if (encoding !== "gzip") return new LostBody("encoding", new Error("The request body has a content encoding that the tap cannot remove."));
    try {
      return new Uint8Array(await ContentEncoding.gunzip(bytes, { maxOutputLength: ContentEncoding.limit }));
    } catch (error) {
      return new LostBody(ContentEncoding.isTooLarge(error) ? "size" : "encoding", error);
    }
  }

  /** True for the error of `gunzip` when the bytes with gzip removed are more than `maxOutputLength`. */
  private static isTooLarge(error: unknown): boolean {
    return error instanceof RangeError && "code" in error && error.code === "ERR_BUFFER_TOO_LARGE";
  }

  /**
   * The value of the `Content-Encoding` header, in lower case, or undefined
   * when the request has no such header. When the headers have this name
   * more than one time, with other capital letters, the value has each of
   * their values, with commas between them. Such a value is another
   * encoding.
   */
  private static of(headers: unknown): string | undefined {
    if (typeof headers !== "object" || headers === null) return undefined;
    const entries: [string, unknown][] = Object.entries(headers);
    const values = entries.flatMap(([name, value]) =>
      name.toLowerCase() === "content-encoding" && typeof value === "string" ? [value.trim().toLowerCase()] : [],
    );
    return values.length === 0 ? undefined : values.join(",");
  }
}

/**
 * The result of a body command at a stop of the capture for a cause other
 * than "quit": see `NetworkTap.stop()`. Then the tap stops to wait for the
 * command, or does not send it. It is not an error.
 */
const stopped = Symbol("stopped");

/**
 * The result of a CDP command: its result, or the error when it failed or did
 * not end in time, with the cause of a body that the tap then does not have.
 */
type CommandResult =
  | { readonly ok: true; readonly result: JsonObject | undefined }
  | { readonly ok: false; readonly error: unknown; readonly cause: Extract<LostCause, "timeout" | "browser"> };

/** How the delivery of a request event to the reader ended: see `RequestObserver.requestTurnEnded()`. */
export type RequestDelivery = "delivered" | "threw";

/**
 * Gets each request that the page sends, from the tap (ticket ER29, and the
 * review of PR 218). The shell wires it: the own requests of the page keep
 * the sign-in of a request here (see `SignedInRequests`). The tap knows
 * nothing of the sign-in, and reads no header for it.
 *
 * The tap gives three signals for each CDP `Network.requestWillBeSent` event
 * that has a `request` object, with the arrival number of the event: 1 for
 * the first such event of the tap, then 2, 3 and on, in the order in which
 * CDP gave the events. After the stop for "quit", the tap gets no more
 * events, so it gives no new arrival. Only the turns of the earlier events
 * start and end.
 */
export interface RequestObserver {
  /**
   * CDP gave the event with this arrival number. `request` is its `request`
   * object, with the address and the headers of the request. The tap calls
   * this at once, in its listener, before the event waits in its queue. The
   * observer can keep facts of the request here, but the reader did not get
   * the request yet.
   */
  requestArrived(arrival: number, request: JsonObject): void;

  /** The turn of the event with this arrival number starts in the queue of the tap. The reader gets the event in its turn. */
  requestTurnStarted(arrival: number): void;

  /**
   * The turn of the event with this arrival number ends: the reader got all
   * that the event gives, and the next event did not start. That is the
   * request, a redirect and the new request, or nothing when the reader does
   * not read the address. `delivery` is `threw` when the delivery of the
   * event threw, for example when the reader threw for the event, and else
   * `delivered`. A request body that the tap did not get
   * is a `lost` event for the reader, so it ends the turn as `delivered`. So
   * does a request body whose command a stop of the capture stopped.
   */
  requestTurnEnded(arrival: number, delivery: RequestDelivery): void;
}

/**
 * Reads the network traffic of a page through its debugger, and gives it to
 * a reader as network events. It wraps `webContents.debugger` and the CDP
 * `Network` domain:
 *
 * - It enables only the `Network` domain, and adds no script to the page.
 * - It gives events only for the requests that the reader reads. For each of
 *   these requests, it gets only the bodies that the reader names: the
 *   request body, the response body, both or none. It keeps no header, and
 *   gives no header to the reader. Only the request observer gets the
 *   headers of a request, with the start and the end of the turn of its
 *   event: see `RequestObserver`.
 * - It gives the bodies as text, or as bytes when the reader asks for the
 *   bytes of a request (`ReadBodies.bytes`, plan of more AI products, rule
 *   14). The reader asks for each request, so one reader can get text for
 *   one request and bytes for another. For such a request, the request event
 *   has the exact bytes of the request body, and each piece of the response
 *   body comes in a bytes event, with no decoder, in the order of the
 *   browser. A body of 0 bytes is no body. The tap always asks the browser
 *   for such a request body with `Network.getRequestPostData`, because the
 *   text of the request event does not always tell the bytes. Only for such
 *   a request, it reads one request header, `Content-Encoding`, and removes
 *   gzip: see `ContentEncoding`. A body with another encoding, with gzip that
 *   is not correct, or of more than 16 MiB with gzip removed is a lost body.
 *   The tap has one way to get a body, for text and for bytes.
 * - It reads each response body that the reader reads as it streams: it
 *   calls `Network.streamResourceContent` when the response starts, and uses
 *   the data that came before the call, and then the data of each later
 *   `Network.dataReceived`. Thus it has all of an answer also when the page
 *   aborts the request after the answer. If the stream command fails, for
 *   example when the response is already complete, or does not end in time,
 *   it uses `Network.getResponseBody` for all of the body. Then it does not
 *   decode or give data of the stream, so each byte of the body reaches the
 *   reader one time: see `BodyDelivery`. When the reader does not read the response body, the
 *   tap gives the response and the end of the request, with no data.
 * - It never asks the browser for the body of an HTTP error, a status from
 *   400 to 599. It gives the response and the end of the request, with no
 *   data, also when the reader reads the response body.
 * - At a redirect of a request that the reader reads, it gives the response
 *   with the 3xx status, and then the end of the request. The request to the
 *   new address has the same request ID, but it is a new request: the tap
 *   asks the reader again whether it reads it.
 * - It gives the text frames that the page receives on the WebSockets that
 *   the reader reads. It never reads a frame that the page sends, because
 *   such a frame can carry the page's sign-in.
 * - It gives each event the browser's time of the event, in UTC. Data that
 *   came before the stream gets the time of the response.
 * - Each CDP command has a time limit, so that a command with no end does not
 *   stop the tap. When the browser does not give a body that the reader
 *   names, the tap gives a `lost` event in the place of that body, with the
 *   cause, and continues (plan, rule 14, and ticket ER22: see `LostCause`).
 *   A result that comes after the time limit is ignored.
 * - At a stop of the capture, it forgets each open request, and then gives
 *   the stop to the reader. It forgets the WebSockets only at a crash or a
 *   quit: after a detach or a failed `Network.enable`, the page keeps its
 *   WebSockets open, and the tap reads them again when the domain is on
 *   again. At a stop for a cause other than a quit, it stops at once to wait
 *   for each body command. Until the stop has its turn in the queue, it also
 *   sends no new body command. Then it gives no `lost` event for these
 *   bodies: see `stop()`.
 * - It gives the reader a `document-replaced` event when the page replaced
 *   its document: see `documentReplaced()`.
 *
 * The tap handles the events one at a time, in their order, after the
 * browser has sent them, so it never delays a request of the page. It
 * reports each failure to `reportError`.
 */
export class NetworkTap {
  /** The longest wait for a CDP command, in ms. */
  static readonly timeLimit = 5000;
  /** A request observer that ignores the requests. */
  private static readonly noObserver: RequestObserver = { requestArrived: () => {}, requestTurnStarted: () => {}, requestTurnEnded: () => {} };
  /** The opcode of a text frame. See RFC 6455, section 5.2. */
  private static readonly textFrame = 1;

  private readonly requests = new Map<string, TappedRequest>();
  /** The IDs of the WebSockets that the reader reads. They stay at a stop for which the page keeps its WebSockets: see `keepsSockets()`. */
  private readonly readSockets = new Set<string>();
  /** The clock of each WebSocket that the reader reads, from its handshake request. */
  private readonly socketClocks = new Map<string, BrowserClock>();
  private queue: Promise<void> = Promise.resolve();
  /**
   * A function for each body command that waits for its result. A stop calls
   * the function, so that the tap stops to wait for that command: see
   * `bodyCommand()`.
   */
  private readonly bodyWaits = new Set<() => void>();
  /**
   * The number of stops for a cause other than "quit" that wait for their
   * turn in the queue. While it is more than 0, the tap sends no body
   * command: see `stop()`.
   */
  private stopsInQueue = 0;
  /** True after the stop for "quit": then the tap gives no more events. */
  private quit = false;
  /** The number of request events that CDP gave: the arrival number of the latest event. See `RequestObserver`. */
  private arrivals = 0;
  /** Puts each event of the debugger in the queue. */
  private readonly listener = (_event: unknown, method: string, params: unknown): void => this.enqueue(method, JsonObject.from(params));

  /**
   * Starts to listen to the debugger of the page. It gets events only when
   * the debugger is attached and the `Network` domain is on: see `attach()`.
   */
  constructor(
    private readonly session: Debugger,
    private readonly reader: NetworkReader,
    private readonly reportError: (error: unknown) => void,
    /** The longest wait for a CDP command, in ms. */
    private readonly timeLimit = NetworkTap.timeLimit,
    /** Gets each request of the page, and the start and the end of its turn: see `RequestObserver`. The default ignores them. */
    private readonly requestObserver: RequestObserver = NetworkTap.noObserver,
  ) {
    session.on("message", this.listener);
  }

  /**
   * Attaches the debugger to the page, if it is not attached, and enables
   * the `Network` domain. Then load the AI product, so that the tap sees its
   * first requests. A second call, for example after a crash of the page,
   * enables the domain again.
   *
   * The page must have a document first, for example `about:blank`. Without
   * one, Chromium keeps the command until a page starts to load, and the
   * first requests of that page can come before the domain is on.
   *
   * Resolves true when the domain is on. Resolves false when the command
   * fails or does not end in `timeLimit` ms, and reports the error, so that
   * the AI product still loads. Rejects when the debugger cannot attach, for
   * example when another debugger is attached to the page.
   */
  async attach(): Promise<boolean> {
    if (!this.session.isAttached()) this.session.attach();
    const enabled = await this.command("Network.enable");
    if (!enabled.ok) this.reportError(enabled.error);
    return enabled.ok;
  }

  /**
   * Stops the capture at `time`, in UTC, with milliseconds (plan, rule 14).
   * The stop takes its place in the queue of the events. Thus the reader
   * first gets each event that came before the stop. Then the tap forgets
   * each open request, and gives the stop to the reader. The tap ignores the
   * later events of these requests. It reads the new requests and WebSockets
   * as usual, when the domain is on again.
   *
   * At a crash or a quit, the tap also forgets each WebSocket, and ignores
   * its later frames. At a detach or a failed `Network.enable`, it keeps the
   * WebSockets that the reader reads, with their clocks, and gives their
   * frames again when the domain is on again: see `keepsSockets()`.
   *
   * For each cause other than "quit", the tap stops at once to wait for each
   * body command that waits for its result. Until the stop has its turn in
   * the queue, it also sends no new body command. After a crash, the browser
   * can keep such a command with no end. These bodies are of requests that
   * started before the stop. The tap forgets the request of each such body
   * at once, and ignores the result of a command that it sent. It gives no
   * more events of the request: no `lost` event, no data and no end. For a
   * request body, the reader gets no event of the request. When two or more
   * of these stops are in the queue, the tap sends no body command until the
   * last stop has its turn. After that, it sends body commands as usual.
   *
   * At "quit", the tap sends each body command and waits for it, up to its
   * time limit. Thus the reader gets the data that the page has. The tap also
   * stops to listen to the debugger, so it gives no more events. Resolves
   * when the reader has the stop. Never rejects: an error of the reader goes
   * to `reportError`.
   *
   * At each stop, the tap waits while it removes gzip from a request body
   * that it has: see `ContentEncoding`. This work always ends, after 16 MiB
   * at most. Thus the reader first gets the request event with the bytes, as
   * for a body command that ended before the stop.
   */
  stop(time: string, cause: CaptureStop): Promise<void> {
    if (cause === "quit") {
      this.quit = true;
      this.session.removeListener("message", this.listener);
    } else {
      this.stopsInQueue += 1;
      for (const endWait of this.bodyWaits) endWait();
    }
    this.queue = this.queue
      .then(() => {
        // First, so that `stopsInQueue` is correct also after an error of the reader.
        if (cause !== "quit") this.stopsInQueue -= 1;
        this.requests.clear();
        if (!NetworkTap.keepsSockets(cause)) {
          this.readSockets.clear();
          this.socketClocks.clear();
        }
        this.reader.captureStopped(time, cause);
      })
      .catch((error: unknown) => this.reportError(error));
    return this.queue;
  }

  /**
   * The page replaced its document at `time`, by the clock of the app, in
   * UTC, with milliseconds (ticket ER11). The caller gives this when a
   * navigation of the main frame to a new document commits. The event takes
   * its place in the queue of the events, as a stop does. Thus the reader
   * first gets each event that came before it. The tap does not change its
   * requests or its WebSockets: their later events come as usual. After the
   * stop for "quit", the tap ignores this.
   */
  documentReplaced(time: string): void {
    if (this.quit) return;
    this.queue = this.queue
      .then(() => this.reader.receive({ kind: "document-replaced", time }))
      .catch((error: unknown) => this.reportError(error));
  }

  /**
   * Puts the event in the queue. A request event gets its arrival number
   * now, and the request observer gets the request now, in the order of CDP:
   * see `RequestObserver`.
   */
  private enqueue(method: string, params: JsonObject | undefined): void {
    const request = method === "Network.requestWillBeSent" ? params?.object("request") : undefined;
    const arrival = request === undefined ? undefined : this.arrive(request);
    this.queue = this.queue
      .then(() => (arrival === undefined ? this.handle(method, params) : this.requestTurn(arrival, method, params)))
      .catch((error: unknown) => this.reportError(error));
  }

  /** Gives the request event its arrival number, and the request to the request observer. An error of the observer goes to `reportError`, and the event still goes in the queue. */
  private arrive(request: JsonObject): number {
    this.arrivals += 1;
    try {
      this.requestObserver.requestArrived(this.arrivals, request);
    } catch (error) {
      this.reportError(error);
    }
    return this.arrivals;
  }

  /** The turn of a request event: tells the request observer its start, and its end with the result of the delivery to the reader. */
  private async requestTurn(arrival: number, method: string, params: JsonObject | undefined): Promise<void> {
    let delivery: RequestDelivery = "threw";
    try {
      this.requestObserver.requestTurnStarted(arrival);
      await this.handle(method, params);
      delivery = "delivered";
    } finally {
      this.requestObserver.requestTurnEnded(arrival, delivery);
    }
  }

  private async handle(method: string, params: JsonObject | undefined): Promise<void> {
    const requestId = params?.string("requestId");
    if (params === undefined || requestId === undefined) return;
    switch (method) {
      case "Network.requestWillBeSent":
        return this.requestWillBeSent(requestId, params);
      case "Network.webSocketCreated":
        return this.webSocketCreated(requestId, params);
      case "Network.webSocketWillSendHandshakeRequest":
        return this.webSocketWillSendHandshakeRequest(requestId, params);
      case "Network.webSocketFrameReceived":
        return this.webSocketFrameReceived(requestId, params);
      case "Network.webSocketClosed":
        return this.forgetSocket(requestId);
    }
    const request = this.requests.get(requestId);
    const timestamp = params.number("timestamp");
    // Each of the four events below has a timestamp. The tap skips an event with none.
    if (request === undefined || timestamp === undefined) return;
    const time = request.time(timestamp);
    switch (method) {
      case "Network.responseReceived":
        return this.responseReceived(requestId, request, time, params);
      case "Network.dataReceived":
        return this.give(request.streamedPiece(requestId, time, () => NetworkTap.bytes(params.string("data"), true)));
      case "Network.loadingFinished":
        return this.end(requestId, request, { kind: "finished", requestId, time });
      case "Network.loadingFailed":
        return this.end(requestId, request, { kind: "failed", requestId, time, errorText: params.string("errorText") ?? "" });
    }
  }

  /**
   * Starts a request, if the reader reads it. At a redirect, first ends the
   * request to the old address: see `redirect()`. When the tap gets
   * `stopped` for the request body, it does not start the request: see
   * `stop()`.
   */
  private async requestWillBeSent(requestId: string, params: JsonObject): Promise<void> {
    const request = params.object("request");
    const method = request?.string("method");
    const url = NetworkTap.addressOf(WebAddress.parse(request?.string("url")));
    const wallTime = params.number("wallTime");
    const timestamp = params.number("timestamp");
    this.redirect(requestId, params);
    this.requests.delete(requestId);
    if (request === undefined || method === undefined || url === undefined) return;
    if (wallTime === undefined || timestamp === undefined) return;
    const bodies = this.reader.reads(method, url);
    if (bodies === undefined) return;
    const readsBytes = bodies.bytes === true;
    const body = bodies.requestBody ? await this.requestBody(requestId, request, readsBytes) : undefined;
    if (body === stopped) return;
    const tapped = new TappedRequest(wallTime, timestamp, bodies.responseBody, readsBytes);
    this.requests.set(requestId, tapped);
    const time = tapped.time(timestamp);
    this.reader.receive({ kind: "request", requestId, time, method, url, ...NetworkTap.bodyOf(body) });
    if (body instanceof LostBody) this.lose(requestId, time, "request", body);
  }

  /**
   * At a redirect, the browser sends `Network.requestWillBeSent` again, with
   * the same request ID, the new address and the redirect response. Then the
   * tap ends the request to the old address, if the reader reads it: it
   * gives the response with the 3xx status, and then the end of the request.
   * Both have the time of the redirect, which is also the time of the
   * request to the new address. A redirect gives no data. The tap reads no
   * header of the redirect, thus not the new address in its `location`
   * header. The request to the new address is a new request.
   */
  private redirect(requestId: string, params: JsonObject): void {
    const request = this.requests.get(requestId);
    const response = params.object("redirectResponse");
    const wallTime = params.number("wallTime");
    if (request === undefined || response === undefined || wallTime === undefined) return;
    const time = BrowserClock.utc(wallTime);
    const started = NetworkTap.responseEvent(requestId, time, response);
    if (started !== undefined) this.reader.receive(started);
    this.end(requestId, request, { kind: "finished", requestId, time });
  }

  /** Asks the reader about the address of a new WebSocket, with no query. */
  private webSocketCreated(socketId: string, params: JsonObject): void {
    const url = NetworkTap.addressOf(WebAddress.parseSocket(params.string("url")));
    this.forgetSocket(socketId);
    if (url !== undefined && this.reader.readsSocket(url)) this.readSockets.add(socketId);
  }

  private forgetSocket(socketId: string): void {
    this.readSockets.delete(socketId);
    this.socketClocks.delete(socketId);
  }

  /** Keeps the clock of a WebSocket that the reader reads. The tap does not read the headers of the handshake. */
  private webSocketWillSendHandshakeRequest(socketId: string, params: JsonObject): void {
    const wallTime = params.number("wallTime");
    const timestamp = params.number("timestamp");
    if (!this.readSockets.has(socketId) || wallTime === undefined || timestamp === undefined) return;
    this.socketClocks.set(socketId, new BrowserClock(wallTime, timestamp));
  }

  /** Gives a text frame that the page received on a WebSocket that the reader reads. The tap ignores the other frames. */
  private webSocketFrameReceived(socketId: string, params: JsonObject): void {
    const clock = this.socketClocks.get(socketId);
    const timestamp = params.number("timestamp");
    const frame = params.object("response");
    const data = frame?.string("payloadData");
    if (clock === undefined || timestamp === undefined || frame?.number("opcode") !== NetworkTap.textFrame || data === undefined) return;
    this.reader.receive({ kind: "frame", requestId: socketId, time: clock.time(timestamp), data });
  }

  /**
   * Gives the response event, and then the data of the response that came
   * so far, or a `lost` event when the browser does not give the body. The
   * tap ignores the body of an HTTP error. When the tap gets `stopped` for
   * the body, it forgets the request: see `stop()`.
   */
  private async responseReceived(requestId: string, request: TappedRequest, time: string, params: JsonObject): Promise<void> {
    const response = params.object("response");
    const started = response === undefined ? undefined : NetworkTap.responseEvent(requestId, time, response);
    if (started === undefined) return;
    this.reader.receive(started);
    if (NetworkTap.isHttpError(started.status)) request.ignoreResponseBody();
    if (!request.asksForResponseBody) return;
    const body = await this.bodySoFar(requestId);
    if (body === stopped) {
      this.requests.delete(requestId);
    } else if (body instanceof LostBody) {
      request.loseResponseBody();
      this.lose(requestId, time, "response", body);
    } else {
      this.give(request.firstPiece(requestId, time, body));
    }
  }

  /**
   * Asks the browser to stream the response body, and gives the data that
   * came before. When the stream command fails, gives all of the body. Gives
   * a lost body when the browser gives neither: with the cause `timeout`
   * when one of the two commands did not end in time, and else `browser`.
   * Gives `stopped` when the command for the stream gives `stopped`. Then it
   * does not ask for all of the body.
   */
  private async bodySoFar(requestId: string): Promise<FirstData | LostBody | typeof stopped> {
    const stream = await this.bodyCommand("Network.streamResourceContent", requestId);
    if (stream === stopped) return stopped;
    if (stream.ok) return { delivery: "stream", bytes: NetworkTap.bytes(stream.result?.string("bufferedData"), true) };
    // Chromium does not stream a response that is already complete, for
    // example a small JSON response. Then `Network.getResponseBody` gives all
    // of the body. When the stream command did not end in time, the browser
    // can stream the body all the same: the request then gives no data of
    // the stream. Chromium gives no body of a response that is not complete,
    // so then the body is lost, and the time limit of the stream command is
    // its cause (ticket ER22).
    const whole = await this.askForBody("Network.getResponseBody", requestId, "body");
    if (whole instanceof Uint8Array) return { delivery: "whole", bytes: whole };
    return whole instanceof LostBody && stream.cause === "timeout" ? new LostBody("timeout", whole.error) : whole;
  }

  /**
   * The body of a request: as text, or as its exact bytes when the reader
   * reads the bodies of this request as bytes. For text, the tap uses the body
   * of the event when the event includes it. When the event does not include
   * the body, for example a Blob, or for bytes, the tap asks the browser for
   * it: the text of the event does not always tell the bytes. For bytes, the
   * tap then removes the content encoding: see `ContentEncoding`. Gives a lost
   * body when the browser does not give it, or when the tap cannot remove its
   * content encoding. Gives `stopped` when its command gives `stopped`.
   */
  private async requestBody(requestId: string, request: JsonObject, readsBytes: boolean): Promise<string | Uint8Array | undefined | LostBody | typeof stopped> {
    const text = request.string("postData");
    if (!readsBytes && text !== undefined) return text;
    if (request.field("hasPostData") !== true) return undefined;
    const bytes = await this.askForBody("Network.getRequestPostData", requestId, "postData");
    if (!(bytes instanceof Uint8Array)) return bytes;
    return readsBytes ? ContentEncoding.decoded(request.field("headers"), bytes) : new TextDecoder().decode(bytes);
  }

  /**
   * Asks the browser for a body with the command `method`. Gives the bytes in
   * the field `field` of the result, or a lost body when the command does not
   * end in time (`timeout`), fails or gives no body (`browser`). Gives
   * `stopped` when the command gives `stopped`: see `bodyCommand()`.
   */
  private async askForBody(method: string, requestId: string, field: string): Promise<Uint8Array | LostBody | typeof stopped> {
    const asked = await this.bodyCommand(method, requestId);
    if (asked === stopped) return stopped;
    if (!asked.ok) return new LostBody(asked.cause, asked.error);
    const bytes = NetworkTap.bytes(asked.result?.string(field), asked.result?.field("base64Encoded") === true);
    return bytes ?? new LostBody("browser", new Error(`${method} gave no body.`));
  }

  /** Reports why the tap does not have a body, and gives the `lost` event with its cause in the place of that body. */
  private lose(requestId: string, time: string, body: "request" | "response", lost: LostBody): void {
    this.reportError(lost.error);
    this.reader.receive({ kind: "lost", requestId, time, body, cause: lost.cause });
  }

  /**
   * Sends a CDP command, and waits for its result for `timeLimit` ms at most,
   * so that a command with no end does not stop the queue. A result that
   * comes later is ignored.
   */
  private async command(method: string, params?: object): Promise<CommandResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<CommandResult>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, error: new Error(`${method} did not end in ${this.timeLimit} ms.`), cause: "timeout" }), this.timeLimit);
    });
    const sent = this.session.sendCommand(method, params).then(
      (result: unknown): CommandResult => ({ ok: true, result: JsonObject.from(result) }),
      (error: unknown): CommandResult => ({ ok: false, error, cause: "browser" }),
    );
    try {
      return await Promise.race([sent, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Sends a CDP command for a body of the request `requestId`, and waits for
   * its result as `command()` does. At a stop with a cause other than "quit",
   * it stops at once to wait. Then it gives `stopped`, and the tap ignores
   * the result of the command. Until that stop has its turn in the queue, it
   * sends no command, and gives `stopped` at once: see `stop()`.
   */
  private async bodyCommand(method: string, requestId: string): Promise<CommandResult | typeof stopped> {
    if (this.stopsInQueue > 0) return stopped;
    const stop = Promise.withResolvers<typeof stopped>();
    const endWait = (): void => stop.resolve(stopped);
    this.bodyWaits.add(endWait);
    try {
      return await Promise.race([this.command(method, { requestId }), stop.promise]);
    } finally {
      this.bodyWaits.delete(endWait);
    }
  }

  /** Gives a piece of the response body, if the request gives one: see `TappedRequest`. */
  private give(piece: ResponsePiece | undefined): void {
    if (piece !== undefined) this.reader.receive(piece);
  }

  private end(requestId: string, request: TappedRequest, end: NetworkEvent): void {
    this.requests.delete(requestId);
    this.give(request.rest(requestId, end.time));
    this.reader.receive(end);
  }

  /**
   * The field of a request event with this body: `body` for text, `bytes`
   * for bytes, and neither for no body or a lost body. Bytes of length 0 are
   * no body. Thus a body of 0 bytes, also after the tap removes gzip, gives
   * the same request event as a request with no body, for which the browser
   * gives no body.
   */
  private static bodyOf(body: string | Uint8Array | undefined | LostBody): RequestBody {
    if (typeof body === "string") return { body };
    return body instanceof Uint8Array && body.length > 0 ? { bytes: body } : {};
  }

  /** The response event of a CDP `Response`: its status and its media type, and no header. Undefined when it has no status. */
  private static responseEvent(requestId: string, time: string, response: JsonObject): ResponseStarted | undefined {
    const status = response.number("status");
    return status === undefined ? undefined : { kind: "response", requestId, time, status, contentType: response.string("mimeType") ?? "" };
  }

  /**
   * True when the page keeps its WebSockets at a stop with this cause: a
   * detach or a failed `Network.enable`. Then the page does not load again,
   * and a WebSocket stays open, for example the WebSocket of the answers
   * after a hand-off. A new `Network.enable` gives no
   * `Network.webSocketCreated` for a WebSocket that is already open, but the
   * browser gives its frames with the same ID. A WebSocket that closes while
   * the domain is off gives no `Network.webSocketClosed`. Its ID stays until
   * a later stop for a crash, or the quit. A crash while the capture is
   * stopped, for example after a detach, gives no second stop, so the IDs of
   * the page that crashed also stay. Both do no harm: the browser does not
   * use an ID again, and `Network.webSocketCreated` forgets an ID first. At
   * a crash stop, the page loses its WebSockets.
   */
  private static keepsSockets(cause: CaptureStop): boolean {
    return cause === "detach" || cause === "enable";
  }

  /** True for an HTTP error: a status from 400 to 599. The tap never asks for the body of an HTTP error. */
  private static isHttpError(status: number): boolean {
    return status >= 400 && status <= 599;
  }

  /** The origin and the path of an address, with no query. */
  private static addressOf(url: URL | undefined): string | undefined {
    return url === undefined ? undefined : `${url.origin}${url.pathname}`;
  }

  /**
   * The bytes of CDP data: base64, or text in UTF-8. The result has its own
   * memory, and is not a Node.js `Buffer`, which can share its memory with
   * other buffers. Thus a reader that gets bytes gets only the bytes of the
   * body.
   */
  private static bytes(data: string | undefined, base64: boolean): Uint8Array | undefined {
    if (data === undefined) return undefined;
    return base64 ? new Uint8Array(Buffer.from(data, "base64")) : new TextEncoder().encode(data);
  }
}
