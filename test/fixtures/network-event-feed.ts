import type { CaptureStop, LostCause, NetworkEvent, NetworkReader } from "../../src/lucidio-app/capture/network-event.ts";

/** The body that a lost event names: the request body or the response body. */
type LostBody = Extract<NetworkEvent, { kind: "lost" }>["body"];

/**
 * Gives network events to a reader, as the network tap does, for requests to
 * one origin and for the frames of its WebSockets. `requestTo()` sends a
 * request to another origin, for example the PUT of an upload to a storage
 * host. `captureStopped()` tells the reader that the capture stopped, as the
 * shell does. Its clock starts at `start`, and goes forward 10 ms for each
 * event. `waitUntil()` lets time pass with no event. Each method returns the
 * time of its event.
 */
export class NetworkEventFeed {
  private static readonly start = "2026-12-01T14:05:12.000Z";
  /** The time between two events, in ms. */
  private static readonly step = 10;

  private now = Date.parse(NetworkEventFeed.start);

  constructor(
    private readonly reader: NetworkReader,
    private readonly origin: string,
  ) {}

  /** A request to a path on the origin of the feed. */
  request(requestId: string, method: string, path: string, body?: string): string {
    return this.requestTo(requestId, method, `${this.origin}${path}`, body);
  }

  /** A request to an address on any origin. As from the tap, the event has the origin and the path of the address, with no query. */
  requestTo(requestId: string, method: string, address: string, body?: string): string {
    const time = this.tick();
    const { origin, pathname } = new URL(address);
    this.reader.receive({ kind: "request", requestId, time, method, url: `${origin}${pathname}`, ...(body === undefined ? {} : { body }) });
    return time;
  }

  /**
   * A request to a path on the origin of the feed, as the tap gives it to a
   * reader that reads the bodies of the request as bytes: the event has the
   * exact bytes of the body. With no bytes, the request has a body of 0
   * bytes, or no body.
   */
  requestBytes(requestId: string, method: string, path: string, bytes?: Uint8Array): string {
    const time = this.tick();
    this.reader.receive({ kind: "request", requestId, time, method, url: `${this.origin}${path}`, ...(bytes === undefined ? {} : { bytes }) });
    return time;
  }

  response(requestId: string, status = 200, contentType = "text/event-stream"): string {
    const time = this.tick();
    this.reader.receive({ kind: "response", requestId, time, status, contentType });
    return time;
  }

  data(requestId: string, data: string): string {
    const time = this.tick();
    this.reader.receive({ kind: "data", requestId, time, data });
    return time;
  }

  /** The next piece of the response body, as bytes, for a reader that reads the bodies of the request as bytes. */
  bytes(requestId: string, bytes: Uint8Array): string {
    const time = this.tick();
    this.reader.receive({ kind: "bytes", requestId, time, bytes });
    return time;
  }

  finished(requestId: string): string {
    const time = this.tick();
    this.reader.receive({ kind: "finished", requestId, time });
    return time;
  }

  failed(requestId: string, errorText: string): string {
    const time = this.tick();
    this.reader.receive({ kind: "failed", requestId, time, errorText });
    return time;
  }

  /**
   * A redirect of the request, as the tap gives it: the response with this
   * redirect status (301, 302, 303, 307 or 308), and then the end of the
   * request, both at the time of the redirect. The request to the new
   * address is a new request, with the same request ID.
   */
  redirect(requestId: string, status = 302): string {
    const time = this.tick();
    this.reader.receive({ kind: "response", requestId, time, status, contentType: "" });
    this.reader.receive({ kind: "finished", requestId, time });
    return time;
  }

  /**
   * The tap could not get this body of the request, for this cause (ticket
   * ER22). The default cause is a timeout: the CDP command of the body did
   * not end in 5 seconds. As from the tap, a lost request body comes right
   * after the request event, which has no body. A lost response body comes
   * after the response event, and no data comes.
   */
  lost(requestId: string, body: LostBody, cause: LostCause = "timeout"): string {
    const time = this.tick();
    this.reader.receive({ kind: "lost", requestId, time, body, cause });
    return time;
  }

  /**
   * The capture stopped for this cause, and the shell tells the reader. The
   * shell gives the time of its own clock, because no browser event has it.
   * Here the time comes from the clock of the feed.
   */
  captureStopped(cause: CaptureStop): string {
    const time = this.tick();
    this.reader.captureStopped(time, cause);
    return time;
  }

  /**
   * The page replaced its document, for example at a reload. The shell
   * gives the time of its own clock, because the browser gives no time for
   * it. Here the time comes from the clock of the feed.
   */
  documentReplaced(): string {
    const time = this.tick();
    this.reader.receive({ kind: "document-replaced", time });
    return time;
  }

  /** Lets time pass with no event: the next event has the time `time`. */
  waitUntil(time: string): void {
    this.now = Date.parse(time) - NetworkEventFeed.step;
  }

  /** A text frame that the page received on the WebSocket with the ID `socketId`. */
  frame(socketId: string, data: string): string {
    const time = this.tick();
    this.reader.receive({ kind: "frame", requestId: socketId, time, data });
    return time;
  }

  private tick(): string {
    this.now += NetworkEventFeed.step;
    return new Date(this.now).toISOString();
  }
}
