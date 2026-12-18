import { EventEmitter } from "node:events";
import type { Debugger, Session } from "electron";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { DebuggerProbe } from "./debugger-probe.ts";

/** A request that the page of a `FakeNetworkPage` sends. */
export interface FakePageRequest {
  readonly method: string;
  /** The path on the origin of the page, with a query or none. */
  readonly path: string;
  /** The request headers, as the page writes them. The default is none. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The request body, as text. The default is no body. */
  readonly body?: string;
  /**
   * True when the event does not include the body, as for a Blob. Then the
   * tap asks the browser for it with `Network.getRequestPostData`. The
   * default is false.
   */
  readonly bodyByCommand?: boolean;
  /**
   * The HTTP status of a redirect to this request: the browser gives the
   * event with the request ID of the request to the old address, and with
   * the redirect response. The default is no redirect.
   */
  readonly redirectStatus?: number;
}

/**
 * The debugger of a `FakeNetworkPage`, with no browser. The test gives the
 * CDP events of the network of the page. The debugger answers
 * `Network.enable`, and the commands of the tap for the request bodies and
 * the response bodies that the test gave. Each other command fails.
 */
class FakeNetworkDebugger extends EventEmitter {
  /** The body that each command for a body gives, by the method of the command and the request ID. */
  private readonly bodies = new Map<string, string>();
  private attached = false;
  /** The monotonic time of the browser, in seconds. Each event is 10 ms after the event before it. */
  private timestamp = 1000;

  isAttached(): boolean {
    return this.attached;
  }

  attach(): void {
    this.attached = true;
  }

  sendCommand(method: string, params?: { requestId?: string }): Promise<unknown> {
    if (method === "Network.enable") return Promise.resolve({});
    const body = this.bodies.get(FakeNetworkDebugger.key(method, params?.requestId));
    if (body === undefined) return Promise.reject(new Error(`The fake page has no answer to ${method}.`));
    if (method === "Network.getRequestPostData") return Promise.resolve({ postData: body, base64Encoded: false });
    return Promise.resolve({ bufferedData: Buffer.from(body).toString("base64") });
  }

  /** The page sends the request `request` to `origin`. */
  request(requestId: string, origin: URL, request: FakePageRequest): void {
    const { method, path, headers = {}, body, bodyByCommand = false, redirectStatus } = request;
    if (body !== undefined && bodyByCommand) this.bodies.set(FakeNetworkDebugger.key("Network.getRequestPostData", requestId), body);
    const sentBody = body === undefined ? {} : bodyByCommand ? { hasPostData: true } : { postData: body, hasPostData: true };
    const url = new URL(path, origin).href;
    const redirect = redirectStatus === undefined ? {} : { redirectResponse: { status: redirectStatus, mimeType: "" } };
    this.event("Network.requestWillBeSent", { requestId, wallTime: Date.now() / 1000, request: { url, method, headers, ...sentBody }, ...redirect });
  }

  /** The response of the request comes with HTTP 200 and all of its body, and ends. */
  respond(requestId: string, contentType: string, body: string): void {
    this.bodies.set(FakeNetworkDebugger.key("Network.streamResourceContent", requestId), body);
    this.event("Network.responseReceived", { requestId, response: { status: 200, mimeType: contentType } });
    this.event("Network.loadingFinished", { requestId });
  }

  private event(method: string, params: object): void {
    this.timestamp += 0.01;
    this.emit("message", {}, method, { ...params, timestamp: this.timestamp });
  }

  private static key(method: string, requestId: string | undefined): string {
    return `${method} ${requestId}`;
  }
}

/** The contents of a `FakeNetworkPage`: the events of the page, its debugger, its session and its address. */
class FakeNetworkContents extends EventEmitter {
  readonly debugger: Debugger;

  constructor(
    pageDebugger: Debugger,
    readonly session: Pick<Session, "fetch">,
    private readonly address: URL,
  ) {
    super();
    this.debugger = pageDebugger;
  }

  getURL(): string {
    return this.address.href;
  }
}

/**
 * A page of an AI product in a Node or Bun test, with no Electron. It has
 * only the parts of a `ProductView` that the capture of a page uses. The test
 * sends the network traffic of the page as CDP events: see `request()` and
 * `respond()`. The page gives its debugger to the capture through a
 * `DebuggerProbe`, so that the test can hold a command of the tap. The page
 * never loads and never crashes.
 */
export class FakeNetworkPage {
  readonly isClosed = false;
  /** The probe on the debugger of the page. */
  readonly probe: DebuggerProbe;
  readonly webContents: FakeNetworkContents;
  private readonly pageDebugger = new FakeNetworkDebugger();

  constructor(
    /** The address of the page. Each request of the page goes to its origin. */
    private readonly address: URL,
    /** The session of the page, for the app's own requests. The default fails each request. */
    session: Pick<Session, "fetch"> = { fetch: () => Promise.reject(new Error("The fake page sends no request of the app.")) },
  ) {
    this.probe = new DebuggerProbe(this.pageDebugger as unknown as Debugger);
    this.webContents = new FakeNetworkContents(this.probe.debugger, session, address);
  }

  /** This page, with the type of a page of the app. The capture uses only the parts that this page has. */
  get asProductView(): ProductView {
    return this as unknown as ProductView;
  }

  /** The page sends a request: the browser gives `Network.requestWillBeSent`. */
  request(requestId: string, request: FakePageRequest): void {
    this.pageDebugger.request(requestId, this.address, request);
  }

  /**
   * The response of the request comes with HTTP 200 and this body, and ends:
   * the browser gives `Network.responseReceived` and then
   * `Network.loadingFinished`. The tap gets the body with
   * `Network.streamResourceContent`.
   */
  respond(requestId: string, contentType: string, body: string): void {
    this.pageDebugger.respond(requestId, contentType, body);
  }
}
