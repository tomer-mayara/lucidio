import type { FrameReceived, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../../src/lucidio-app/capture/network-event.ts";
import { Poll } from "./poll.ts";

/** The events of one request, in their order. */
export interface RecordedRequest {
  readonly requestId: string;
  readonly events: readonly NetworkEvent[];
}

/** A reader that reads the requests and the WebSockets that it names, and keeps their events. */
export class RecordingNetworkReader implements NetworkReader {
  private static readonly bothBodies: ReadBodies = { requestBody: true, responseBody: true };

  readonly events: NetworkEvent[] = [];
  /** The bodies that the reader reads of each request that it names, by the method and the address. */
  private readonly named: ReadonlyMap<string, ReadBodies>;
  private readonly namedSockets: ReadonlySet<string>;

  /**
   * `requests` names each request with its method and path, for example
   * "GET /backend-api/me". `sockets` names each WebSocket with its path.
   * `bodies` gives the bodies that the reader reads of a request, by the same
   * name. The default is both bodies.
   */
  constructor(
    site: URL,
    requests: readonly string[],
    sockets: readonly string[],
    bodies: Readonly<Partial<Record<string, ReadBodies>>> = {},
  ) {
    this.named = new Map(
      requests.map((request): [string, ReadBodies] => {
        const [method = "", path = ""] = request.split(" ");
        return [`${method} ${new URL(path, site).href}`, bodies[request] ?? RecordingNetworkReader.bothBodies];
      }),
    );
    this.namedSockets = new Set(
      sockets.map((path) => {
        const url = new URL(path, site);
        url.protocol = site.protocol === "https:" ? "wss:" : "ws:";
        return url.href;
      }),
    );
  }

  reads(method: string, url: string): ReadBodies | undefined {
    return this.named.get(`${method} ${url}`);
  }

  readsSocket(url: string): boolean {
    return this.namedSockets.has(url);
  }

  receive(event: NetworkEvent): void {
    this.events.push(event);
  }

  /** The requests to this path, in the order in which the page sent them. */
  private requestsTo(path: string): RecordedRequest[] {
    return this.sentTo(path).map(({ requestId }) => ({ requestId, events: this.eventsOf(requestId) }));
  }

  /**
   * The events with this request ID, in their order. A redirect ends a
   * request, and the request to the new address has the same ID. Thus the
   * events can be the events of more than one request.
   */
  eventsOf(requestId: string): NetworkEvent[] {
    return this.events.filter((event) => event.requestId === requestId);
  }

  /** Waits until the requests with this ID have ended `count` times. Resolves with their events. */
  waitForEnds(requestId: string, count: number): Promise<NetworkEvent[]> {
    return Poll.until(`${count} ends of request ${requestId}`, () => {
      const events = this.eventsOf(requestId);
      return events.filter((event) => RecordingNetworkReader.isEnd(event)).length >= count ? events : undefined;
    });
  }

  /** Waits until the page has sent `count` requests to this path. Resolves with their request events. */
  waitForRequests(path: string, count: number): Promise<RequestSent[]> {
    return Poll.until(`${count} requests to ${path}`, () => {
      const sent = this.sentTo(path);
      return sent.length >= count ? sent : undefined;
    });
  }

  /** Waits until the first request to this path has ended. Resolves with its events. */
  waitForEnd(path: string): Promise<RecordedRequest> {
    return Poll.until(`end of a request to ${path}`, () =>
      this.requestsTo(path).find(({ events }) => events.some((event) => RecordingNetworkReader.isEnd(event))),
    );
  }

  /** The frames that the reader received, in their order. */
  frames(): FrameReceived[] {
    return this.events.flatMap((event) => (event.kind === "frame" ? [event] : []));
  }

  /** Waits until the reader has received `count` frames. Resolves with all frames. */
  waitForFrames(count: number): Promise<FrameReceived[]> {
    return Poll.until(`${count} frames`, () => {
      const frames = this.frames();
      return frames.length >= count ? frames : undefined;
    });
  }

  /** The request events of the requests to this path. */
  private sentTo(path: string): RequestSent[] {
    return this.events.flatMap((event) => (event.kind === "request" && new URL(event.url).pathname === path ? [event] : []));
  }

  /** The response body of the request: the data of its data events, joined. */
  static body(request: RecordedRequest): string {
    return request.events.map((event) => (event.kind === "data" ? event.data : "")).join("");
  }

  /** True for the end of a request: its response body is complete, or the request failed. */
  private static isEnd(event: NetworkEvent): boolean {
    return event.kind === "finished" || event.kind === "failed";
  }
}
