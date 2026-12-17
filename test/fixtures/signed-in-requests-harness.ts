import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import type { Session } from "electron";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import { type PageRequests, SignedInRequests } from "../../src/lucidio-app/shell/signed-in-requests.ts";
import { DebuggerProbe } from "./debugger-probe.ts";
import { Poll } from "./poll.ts";
import { ProductWindow } from "./product-window.ts";
import { LocalServer } from "./test-site/local-server.ts";

/** A request that a test server received. */
interface ReceivedRequest {
  readonly method: string;
  /** The path and the query. */
  readonly path: string;
  /** The headers, with names in lower case. */
  readonly headers: IncomingHttpHeaders;
}

/** How a test server answers a request. */
type Answer = (response: ServerResponse, request: ReceivedRequest) => void;

/** The answers that a test server can give. */
export class ServerAnswer {
  /** Never answers. */
  static readonly none: Answer = () => {};

  /** Sends the status and the start of the body, and then nothing more. */
  static readonly stalledBody: Answer = (response) => {
    response.writeHead(200, { "content-type": "application/json" }).write('{"data":');
  };

  /** Answers with an event stream: sends `first` at once, then `rest` when it resolves, and then ends the stream. */
  static stream(first: string, rest: Promise<string>): Answer {
    return (response) => {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" }).write(first);
      void rest.then((text) => response.end(text));
    };
  }

  /** Answers with this HTTP status and this JSON body. */
  static json(status: number, body: string): Answer {
    return (response) => response.writeHead(status, { "content-type": "application/json" }).end(body);
  }

  /** Redirects to this address, with this status. */
  static redirect(to: URL, status = 302): Answer {
    return (response) => response.writeHead(status, { location: to.href }).end();
  }

  /**
   * Answers with HTTP 200. The body is the number of the path and query of
   * the request in `targets`, from 1, or 0. Thus each request gets its own
   * body, and the body has no value of the query.
   */
  static numberIn(targets: readonly string[]): Answer {
    return (response, request) => ServerAnswer.json(200, String(targets.indexOf(request.path) + 1))(response, request);
  }
}

/**
 * Holds each request that it gets until the test lets it go. Thus the
 * requests that it holds are the open requests. It records the most
 * requests that it held at the same time.
 */
export class HeldAnswers {
  private readonly held: { readonly response: ServerResponse; readonly request: ReceivedRequest }[] = [];
  private mostHeld = 0;

  /** Holds the request. Give this answer to the server. */
  readonly answer: Answer = (response, request) => {
    this.held.push({ response, request });
    this.mostHeld = Math.max(this.mostHeld, this.held.length);
  };

  /** The most requests that it held at the same time. */
  get most(): number {
    return this.mostHeld;
  }

  /** Waits until it holds this number of requests, or more. */
  async waitFor(count: number): Promise<void> {
    await Poll.until(`${count} held requests`, () => (this.held.length >= count ? true : undefined));
  }

  /** Answers the first request that it holds. */
  release(answer: Answer): void {
    const first = this.held.shift();
    if (first === undefined) throw new Error("No request is held.");
    answer(first.response, first.request);
  }

  /** Answers the first request that it holds with the sign-in `signIn`. */
  releaseOf(signIn: FakeSignIn, answer: Answer): void {
    const index = this.held.findIndex(({ request }) => signIn.isIn(request.headers));
    const [first] = index === -1 ? [] : this.held.splice(index, 1);
    if (first === undefined) throw new Error("No request with this sign-in is held.");
    answer(first.response, first.request);
  }
}

/**
 * Takes the place of the session of the page for the app's own requests
 * (see `SignedInRequestsHarnessOptions.session`). It sends nothing. It
 * records the headers of each call of `fetch`, and a call ends only when the
 * test ends it. Thus the test controls the order in which the requests end.
 */
export class HeldFetches {
  /** The headers of each call, with names in lower case, in the order of the calls. */
  private readonly calls: IncomingHttpHeaders[] = [];
  private readonly results: PromiseWithResolvers<Response>[] = [];

  /** The session of the page, for the harness. */
  readonly session: Pick<Session, "fetch"> = {
    fetch: (_address, init) => {
      this.calls.push(Object.fromEntries(new Headers(init?.headers)));
      const result = Promise.withResolvers<Response>();
      this.results.push(result);
      return result.promise;
    },
  };

  /** The number of calls of `fetch`: the requests that went. */
  get count(): number {
    return this.calls.length;
  }

  /** The name in `signIns` of the sign-in of each call, or `none`, in the order of the calls. */
  signIns(signIns: Readonly<Record<string, FakeSignIn>>): string[] {
    return this.calls.map((headers) => FakeSignIn.nameIn(signIns, headers));
  }

  /** The call with this index, from 0, ends with HTTP 200 and this body. */
  answer(index: number, body: string): void {
    this.result(index).resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
  }

  /** The call with this index, from 0, fails, as when the connection fails. */
  fail(index: number): void {
    this.result(index).reject(new TypeError("net::ERR_CONNECTION_RESET"));
  }

  private result(index: number): PromiseWithResolvers<Response> {
    const result = this.results[index];
    if (result === undefined) throw new Error(`The app sent no request with the index ${index}.`);
    return result;
  }
}

/**
 * An HTTP server of a test. It listens on 127.0.0.1, on a free port, and
 * records each request that it receives. It answers each path as the test
 * sets, and each other path with an empty JSON object. A page of each origin
 * can send requests to it, with each header (CORS).
 */
export class RecordingServer {
  /** The requests that the server received, in their order. */
  readonly received: ReceivedRequest[] = [];
  private readonly answers = new Map<string, Answer>();
  private closed: Promise<void> | undefined;

  private constructor(
    private readonly server: Server,
    /** The address of the server, for example `http://127.0.0.1:53211/`. */
    readonly url: URL,
  ) {
    server.on("request", (request: IncomingMessage, response: ServerResponse) => this.receive(request, response));
  }

  /** Starts a server. It stops when the test ends. */
  static async start(t: TestContext): Promise<RecordingServer> {
    const server = createServer();
    const recording = new RecordingServer(server, await LocalServer.listen(server));
    t.after(() => recording.close());
    return recording;
  }

  /** The address of a path on this server. */
  page(path: string): URL {
    return new URL(path, this.url);
  }

  /** The requests that the server received for this path, with any query, in their order. */
  receivedAt(path: string): readonly ReceivedRequest[] {
    return this.received.filter((request) => RecordingServer.pathOf(request.path) === path);
  }

  /** Answers each next request to this path with `answer`. */
  answer(path: string, answer: Answer): void {
    this.answers.set(path, answer);
  }

  /** Stops the server, and closes its connections. A second call has no effect. */
  close(): Promise<void> {
    this.closed ??= LocalServer.close(this.server);
    return this.closed;
  }

  private receive(request: IncomingMessage, response: ServerResponse): void {
    const received: ReceivedRequest = { method: request.method ?? "", path: request.url ?? "/", headers: request.headers };
    this.received.push(received);
    response.setHeader("access-control-allow-origin", "*");
    if (request.method === "OPTIONS") {
      response.writeHead(204, { "access-control-allow-headers": request.headers["access-control-request-headers"] ?? "" }).end();
      return;
    }
    (this.answers.get(RecordingServer.pathOf(received.path)) ?? ServerAnswer.json(200, "{}"))(response, received);
  }

  /** The path of a request target, with no query. */
  private static pathOf(target: string): string {
    return target.split("?", 1)[0] ?? target;
  }
}

/** The names of the headers of a fake sign-in, as the page writes them. */
interface SignInHeaderNames {
  /** The header with the Bearer token. */
  readonly token: string;
  readonly account: string;
  readonly device: string;
}

/** A new fake sign-in of the page, for one test. The token has the form of a JWT, as the token of ChatGPT. */
export class FakeSignIn {
  /** The names of the sign-in headers of ChatGPT. */
  private static readonly chatGptHeaders: SignInHeaderNames = { token: "Authorization", account: "ChatGPT-Account-Id", device: "OAI-Device-Id" };

  readonly token = FakeSignIn.jwt();
  readonly deviceId = randomUUID();
  readonly accountId = randomUUID();

  /** The names of the headers. The default is the names of ChatGPT. */
  constructor(private readonly names: SignInHeaderNames = FakeSignIn.chatGptHeaders) {}

  /** The sign-in headers of a request of the page. The names are not in lower case, so that the test checks this case. */
  headers(): Record<string, string> {
    return { [this.names.token]: `Bearer ${this.token}`, [this.names.device]: this.deviceId, [this.names.account]: this.accountId };
  }

  /** The names of the headers, in lower case, sorted. */
  headerNames(): string[] {
    return Object.values(this.names)
      .map((name) => name.toLowerCase())
      .toSorted();
  }

  /** The name in `signIns` of the sign-in that the headers have, or `none`. Thus a failed check shows names, and no header value. */
  static nameIn(signIns: Readonly<Record<string, FakeSignIn>>, headers: IncomingHttpHeaders): string {
    return Object.entries(signIns).find(([, signIn]) => signIn.isIn(headers))?.[0] ?? "none";
  }

  /** Whether the headers that a server received have this sign-in: its token, its device ID and its account ID. */
  isIn(headers: IncomingHttpHeaders): boolean {
    return (
      headers[this.names.token.toLowerCase()] === `Bearer ${this.token}` &&
      headers[this.names.device.toLowerCase()] === this.deviceId &&
      headers[this.names.account.toLowerCase()] === this.accountId
    );
  }

  private static jwt(): string {
    const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
    return [part({ alg: "RS256", typ: "JWT" }), part({ sub: randomUUID() }), randomBytes(32).toString("base64url")].join(".");
  }
}

export interface SignedInRequestsHarnessOptions {
  /** The own requests that the AI product declares, or none. The default is the own requests of ChatGPT. */
  readonly declaration?: Pick<WebProduct, "ownRequests">;
  /** The longest time of one request of the app, in ms. The default is the default of the app. */
  readonly timeLimit?: number;
  /** Sends the requests of the app instead of the session of the page. */
  readonly session?: Pick<Session, "fetch">;
}

/**
 * `SignedInRequests` on the page of a window of the app, as in the app. Runs
 * only in Electron. The page shows the start page of a test AI product,
 * which sets a sign-in cookie. A second server is another host. Both servers
 * record each request that they receive. The app may request only the turns
 * of a subagent, as in the app.
 *
 * The harness attaches the debugger of the page and enables the `Network`
 * domain, as `NetworkTap` does in the app. It does this after it creates
 * `SignedInRequests`. Thus the attach fails if `SignedInRequests` attached
 * the debugger itself.
 */
export class SignedInRequestsHarness {
  /** The only path that the app may request: the turns of a subagent. */
  static readonly turnsPath = "/backend-api/flora/subagent/thread/turns";
  /** A path of the API of the AI product, other than the turns. */
  static readonly accountPath = "/backend-api/me";
  /** The body of the answer to the app's request. It has characters of more than one byte. */
  static readonly turns = JSON.stringify({
    data: [{ id: "turn-1", items: [{ type: "agentMessage", phase: "final_answer", text: "Zwölf € — fertig. 😀" }] }],
  });

  /** The sign-in cookie of the page, as the browser sends it back. */
  readonly cookie = `page-session=${randomUUID()}`;
  readonly requests: PageRequests;
  private readonly window: ProductWindow;
  private readonly probe: DebuggerProbe;

  private constructor(
    /** The AI product. */
    readonly product: RecordingServer,
    /** Another host. */
    readonly otherHost: RecordingServer,
    options: SignedInRequestsHarnessOptions,
  ) {
    product.answer("/", (response) => this.startPage(response));
    product.answer(SignedInRequestsHarness.turnsPath, ServerAnswer.json(200, SignedInRequestsHarness.turns));
    this.window = new ProductWindow(ProductWindow.newStorage(product.url));
    const contents = this.window.page.webContents;
    this.requests = SignedInRequests.forPage(contents.debugger, options.session ?? contents.session, {
      product: product.url,
      ownRequests: (options.declaration ?? new ChatGptProduct()).ownRequests,
      timeLimit: options.timeLimit,
    });
    // The probe listens after SignedInRequests. Thus SignedInRequests has each event that the probe has.
    this.probe = new DebuggerProbe(contents.debugger);
  }

  /** Opens the window on the start page of the AI product. The window and the servers close when the test ends. */
  static async open(t: TestContext, options: SignedInRequestsHarnessOptions = {}): Promise<SignedInRequestsHarness> {
    const harness = new SignedInRequestsHarness(await RecordingServer.start(t), await RecordingServer.start(t), options);
    t.after(() => harness.window.close());
    await harness.window.page.load(() => harness.enableNetwork());
    return harness;
  }

  /**
   * Sends `GET` from the page to the address, with these headers, as the
   * page of the AI product does. Resolves when the page has the response,
   * and `SignedInRequests` has the request.
   */
  async sendFromPage(address: URL, headers: Readonly<Record<string, string>>): Promise<void> {
    // The query makes the request different from each other request of the test.
    const url = new URL(address);
    url.searchParams.set("page-request", randomUUID());
    const script = `fetch(${JSON.stringify(url.href)}, { headers: ${JSON.stringify(headers)} }).then((response) => response.text())`;
    await this.window.page.webContents.executeJavaScript(script, true);
    await this.probe.waitForEvent(
      `the page's request to ${url.origin}${url.pathname}`,
      ({ method, params }) => method === "Network.requestWillBeSent" && SignedInRequestsHarness.isGet(params, url),
    );
  }

  /**
   * Gives the listeners of the debugger of the page a
   * `Network.requestWillBeSent` event of a `GET` from the page to the
   * address, with these headers. Use it for a header value that the page
   * cannot send, because the browser changes it. For example, the browser
   * removes the white space at the end of a value.
   */
  emitRequestEvent(address: URL, headers: Readonly<Record<string, string>>): void {
    const params = { requestId: randomUUID(), request: { url: address.href, method: "GET", headers } };
    this.window.page.webContents.debugger.emit("message", {}, "Network.requestWillBeSent", params);
  }

  /**
   * The name of the sign-in of each request that the app sent to `path`, the
   * turns by default, in their order: the name in `signIns` of the sign-in
   * that the request has, or `none`. Thus a failed check shows names, and no
   * header value.
   */
  signInsOfRequests(signIns: Readonly<Record<string, FakeSignIn>>, path = SignedInRequestsHarness.turnsPath): string[] {
    return this.product.receivedAt(path).map(({ headers }) => FakeSignIn.nameIn(signIns, headers));
  }

  /** The number of listeners to the messages of the debugger of the page, other than the probe of the harness. */
  get debuggerListeners(): number {
    return this.window.page.webContents.debugger.listenerCount("message") - 1;
  }

  /** An address of the turns of a subagent, with a new query in the form of the page's request. */
  turnsAddress(): URL {
    const url = this.product.page(SignedInRequestsHarness.turnsPath);
    url.search = new URLSearchParams({ conversationId: randomUUID(), threadId: randomUUID(), limit: "1" }).toString();
    return url;
  }

  private async enableNetwork(): Promise<void> {
    const pageDebugger = this.window.page.webContents.debugger;
    pageDebugger.attach();
    await pageDebugger.sendCommand("Network.enable");
  }

  private startPage(response: ServerResponse): void {
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "set-cookie": `${this.cookie}; Path=/; HttpOnly; SameSite=Lax`,
    });
    // The page has an icon, so that the browser does not request /favicon.ico.
    response.end('<!doctype html><title>Test AI product</title><link rel="icon" href="data:,">');
  }

  private static isGet(params: unknown, url: URL): boolean {
    const request = JsonObject.from(params)?.object("request");
    return request?.string("url") === url.href && request.string("method") === "GET";
  }
}
