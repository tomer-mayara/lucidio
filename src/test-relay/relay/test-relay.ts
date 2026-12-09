import { createHash, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type OutgoingHttpHeaders, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketConnection } from "../../shared/web-socket-connection.ts";
import type { LinkKey } from "../link/link-key.ts";
import { LinkMessages, type LaptopMessage, type ReplyMessage } from "../link/link-messages.ts";
import { BodyLimit } from "./body-limit.ts";
import { RelayLog, type LinkLogEvent, type RelayConsole } from "./relay-log.ts";

/** Where the relay listens, the link key that a laptop part must give, the console of the relay, and its limits. */
export interface RelayOptions {
  /** The IP address, or `localhost`. */
  readonly host: string;
  /** The TCP port. 0 gives a free port. */
  readonly port: number;
  readonly linkKey: LinkKey;
  /** Gets the console lines of the relay (plan, rule 4). */
  readonly console: RelayConsole;
  /** The longest time, in ms, from the start of a link to its correct key (plan, rule 2). The default is 5 seconds. */
  readonly keyLimitMs?: number;
  /** The longest time, in ms, that a request waits for the reply of the laptop part (plan, rule 3). The default is 120 seconds. */
  readonly replyLimitMs?: number;
  /** The largest body of a request, in bytes (plan, item 4). The default is 1 MiB. */
  readonly bodyLimitBytes?: number;
  /** The time, in ms, between two pings on the link of the laptop part (plan, item 4). The default is 30 seconds. */
  readonly pingIntervalMs?: number;
  /** The clock of the durations and of the limit of the reply. The default is `performance.now()` and the timers of Node. A test gives a clock that it controls. */
  readonly clock?: RelayClock;
}

/** The monotonic clock of the relay, for each duration, and the timer of the limit of the reply. */
export interface RelayClock {
  /** The time on a monotonic clock, in ms. */
  now(): number;
  /** Calls `callback` once after `ms` ms. The call can come a little early on the clock of `now()`. Gives a function that cancels the call. */
  after(ms: number, callback: () => void): () => void;
}

/**
 * `performance.now()` and the timers of Node. A timer does not keep the
 * process running. Node counts the time of a timer in whole ms of the loop
 * time of libuv. On Linux, libuv reads the loop time from
 * `CLOCK_MONOTONIC_COARSE`, which changes only at each tick of the kernel.
 * Thus the loop time can be about 2 ms behind `performance.now()`, or more
 * when a tick is late, and a timer can fire that much early on the clock of
 * `now()`.
 */
class SystemClock implements RelayClock {
  now(): number {
    return performance.now();
  }

  after(ms: number, callback: () => void): () => void {
    const timer = setTimeout(callback, ms).unref();
    return () => clearTimeout(timer);
  }
}

/** The limits of the relay. */
type RelayLimits = Required<Pick<RelayOptions, "keyLimitMs" | "replyLimitMs" | "bodyLimitBytes" | "pingIntervalMs">>;

/** A WebSocket at `/link`, as the relay knows it. */
interface Link {
  /** The number of the link, from 1, for the console lines. */
  readonly number: number;
  /** `waiting`: the link has not given its first message. `accepted`: its first message had the correct key. `refused`: the relay closed it with the code 1008. */
  state: "waiting" | "accepted" | "refused";
}

/** An HTTP request that waits for the reply of the laptop part. It holds no body and no header (plan, rule 1). */
interface OpenRequest {
  readonly response: ServerResponse;
  /** The link that got the request. Only this link can reply to it. */
  readonly link: WebSocketConnection;
  /** When the relay had the whole request. */
  readonly relayIn: Date;
  /** The same moment on the monotonic clock of the relay, in ms. */
  readonly clockIn: number;
  /** Stops the current timer of the limit of the reply. When the timer fires early, the relay starts a new timer, and replaces this function. */
  stopTimer: () => void;
}

/**
 * The test relay (plan of Phase 0 task 6, rules 1 to 4). It runs on a cloud
 * host, and sends each HTTP request that comes to it to the laptop part,
 * over a WebSocket that the laptop part opens.
 *
 * Rule 1: the relay accepts each method and each path, except the path of
 * the link. It gives each HTTP request a number, from 1. It sends the
 * laptop part the method, the path with no query, the names of the headers
 * in lower case, and the body. It never sends or keeps a header value. It
 * holds the body only until the request goes on the link. It returns the
 * status, the media type and the body of the reply of the laptop part. Then
 * it sends the laptop part its own times of the request: when it had the
 * whole request, and when it had written the reply.
 *
 * Rule 2: the laptop part opens a WebSocket at `/link`. Its first message is
 * `hello`, with the link key. The relay compares the key in constant time.
 * A wrong key, another first message, or no key in 5 seconds closes the link
 * with the code 1008. The time limit refuses only an open link: a link that
 * closes before its first message has only the console line `closed`. After
 * the correct key, the relay sends `linked`, and then sends the requests on
 * this link. A new link with the correct key
 * replaces the old link: the relay closes the old link with the code 1000.
 * The relay reads only the first message of a new link. It ignores each
 * message of a link that it refused. `WebSocketConnection` destroys that
 * link when the laptop part does not answer the close frame in 1 second.
 *
 * Rule 3: each answer of the relay itself has a JSON-RPC error with no ID
 * and the code -32000.
 *
 * - When no laptop part is linked, the relay answers HTTP 503 at once. It
 *   does not read the body, and closes the connection after the answer. It
 *   gives the same answer to each open request of a link that closes, and
 *   to each open request when the relay stops. When the laptop part sends a
 *   close frame, or closes its side of the TCP connection,
 *   `WebSocketConnection` closes the link at once. It does not wait for a
 *   proxy between them to close its side.
 * - When the laptop part gives no reply in 120 seconds, the relay answers
 *   HTTP 504, and drops a later reply to the request. The relay measures
 *   the limit on its monotonic clock, and never answers before the limit.
 *
 * Rule 4: the relay writes one console line for each HTTP request and one
 * at each event of a link. See `RelayLog`.
 *
 * The limits for the cloud host (plan, item 4):
 *
 * - A body over 1 MiB gets HTTP 413, and does not go to the laptop part.
 *   At the limit, the relay reads no more of the body. It closes the
 *   connection after the answer.
 * - A message from a laptop part over 4 MiB closes its link with the code
 *   1009. The laptop part sends only replies. The reply to a request of
 *   1 MiB can be a little more than 2 MiB on the link: for example, a
 *   JSON-RPC ID of quotes is escaped in the reply, and again in the link
 *   message.
 * - A message in more than 1024 frames also closes the link with the code
 *   1009. A frame that breaks RFC 6455 closes the link with the code 1002
 *   (see `WebSocketConnection`). When the laptop part does not close the link
 *   in 1 second after the close frame, `WebSocketConnection` destroys the
 *   link. Then the open requests of the link and each new request get
 *   HTTP 503.
 * - Every 30 seconds, the relay sends a ping on the link of the laptop part.
 *   Thus a proxy of the cloud host does not close a link with no calls.
 * - When the laptop part answered a ping before, but sent no data after the
 *   last ping until the next ping, the link broke with no close frame, for
 *   example when the laptop sleeps. The relay destroys it. Then the open
 *   requests of the link and each new request get HTTP 503. A link that
 *   never answered a ping stays, because a proxy can drop the pongs.
 */
export class TestRelay {
  /** The default of each limit. */
  private static readonly defaults: RelayLimits = { keyLimitMs: 5000, replyLimitMs: 120_000, bodyLimitBytes: 1024 * 1024, pingIntervalMs: 30_000 };
  /** The largest message from a laptop part, in bytes: 4 MiB. */
  private static readonly linkMessageBytes = 4 * 1024 * 1024;
  /** The close code of a link that a new link replaces: a normal close. */
  private static readonly replacedCode = 1000;
  /** The longest time, in ms, that `close()` waits for its answers to the open requests. Thus an HTTP client that does not read cannot stop the close. */
  private static readonly closeAnswersMs = 1000;
  /** The JSON-RPC code of each error of the relay: an error of the server, not of JSON-RPC. */
  private static readonly errorCode = -32000;
  /** The message of the answer when no laptop part is linked (plan, rule 3). */
  private static readonly notConnected = "The laptop is not connected.";

  /** The number of the last HTTP request. */
  private count = 0;
  /** The number of the last link. */
  private linkCount = 0;
  /** The link that gets the requests: the last link that gave the correct key. */
  private laptop: WebSocketConnection | undefined;
  /** Each open WebSocket at `/link`, also a link that has not given its key, and a link that the relay refused. */
  private readonly links = new Map<WebSocketConnection, Link>();
  /** The requests that wait for their reply, by number. */
  private readonly open = new Map<number, OpenRequest>();
  /** True after `close()` started. Then the relay accepts no new link, and no first message. */
  private stopping = false;
  private readonly bodyLimit: BodyLimit;
  /** The timer of the pings, and of the check of the pongs. */
  private readonly pinger: ReturnType<typeof setInterval>;

  private constructor(
    private readonly server: Server,
    /** The SHA-256 hash of the link key. The relay compares the hashes, so that a key of another length takes the same time. */
    private readonly keyHash: Buffer,
    /** The address of the relay, for example `http://127.0.0.1:8080/`. */
    readonly address: URL,
    private readonly limits: RelayLimits,
    private readonly log: RelayLog,
    private readonly clock: RelayClock,
  ) {
    this.bodyLimit = new BodyLimit(limits.bodyLimitBytes);
    // The timer does not keep the process running.
    this.pinger = setInterval(() => this.pingLaptop(), limits.pingIntervalMs).unref();
  }

  /** Starts the relay. Rejects when it cannot listen, for example when the port is in use. */
  static async start(options: RelayOptions): Promise<TestRelay> {
    const { host, port, linkKey } = options;
    const server = createServer();
    server.listen(port, host);
    await once(server, "listening");
    const listening = server.address();
    if (listening === null || typeof listening === "string") {
      server.close();
      throw new Error("The test relay did not get a TCP port.");
    }
    const address = new URL(`http://${host.includes(":") ? `[${host}]` : host}:${listening.port}/`);
    const relay = new TestRelay(server, TestRelay.hash(linkKey.text()), address, TestRelay.limitsOf(options), new RelayLog(options.console), options.clock ?? new SystemClock());
    // No request can come before this: the event loop runs no I/O between the "listening" event and this line.
    server.on("request", (request: IncomingMessage, response: ServerResponse) => void relay.relay(request, response));
    server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => relay.upgrade(request, socket, head));
    return relay;
  }

  /**
   * Closes each link, and stops the relay. An open request gets HTTP 503 when
   * it can. The relay first answers each open request. Then it waits until
   * these answers go out, for no more than 1 second. Resolves when the relay
   * is closed.
   */
  async close(): Promise<void> {
    // From now, a new request gets HTTP 503 at once, and the relay accepts no new link.
    this.stopping = true;
    this.laptop = undefined;
    clearInterval(this.pinger);
    const answers = [...this.open.keys()].map((id) => this.answerNotConnected(id));
    await TestRelay.waitAtMost(Promise.all(answers), TestRelay.closeAnswersMs);
    for (const link of this.links.keys()) link.destroy();
    const closed = once(this.server, "close");
    this.server.close();
    this.server.closeAllConnections();
    await closed;
  }

  /** Sends the HTTP request to the laptop part, or answers with an error of rule 3 or of a limit. */
  private async relay(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const id = ++this.count;
    const came = new Date();
    const clock = this.clock.now();
    response.once("close", () => this.logRequest(id, request, came, clock, response.headersSent ? response.statusCode : undefined));
    const path = TestRelay.pathOf(request);
    if (path === LinkMessages.path) {
      TestRelay.answer(response, 426, { connection: "Upgrade", upgrade: "websocket" }, "");
      return;
    }
    if (this.laptop === undefined) {
      // The relay does not read the body. Thus the connection closes after the answer, and no part of the body stays on it.
      void TestRelay.answerError(response, 503, TestRelay.notConnected, { connection: "close" });
      return;
    }
    const body = this.bodyLimit.isExceededBy(request) ? ({ kind: "too-large" } as const) : await this.bodyLimit.read(request);
    if (body.kind === "gone") {
      response.destroy();
      return;
    }
    if (body.kind === "too-large") {
      // The rest of the body stays on the connection. Thus the connection closes after the answer.
      void TestRelay.answerError(response, 413, `The body of the request is larger than ${this.limits.bodyLimitBytes} bytes.`, { connection: "close" });
      return;
    }
    const relayIn = new Date();
    const clockIn = this.clock.now();
    const link = this.laptop;
    if (link === undefined) {
      // The link closed while the body came.
      void TestRelay.answerError(response, 503, TestRelay.notConnected);
      return;
    }
    const stopTimer = this.clock.after(this.limits.replyLimitMs, () => this.timeOut(id));
    this.open.set(id, { response, link, relayIn, clockIn, stopTimer });
    link.sendText(LinkMessages.text({ type: "request", id, httpMethod: request.method ?? "GET", path, headerNames: Object.keys(request.headers), body: body.text }));
  }

  /**
   * Accepts a WebSocket at `/link`, and refuses a WebSocket to another path.
   * A refused WebSocket request gets a number and a console line, as an HTTP
   * request. An accepted WebSocket gets a link number and link lines.
   */
  private upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const came = new Date();
    const clock = this.clock.now();
    if (this.stopping || TestRelay.pathOf(request) !== LinkMessages.path) {
      socket.on("error", () => socket.destroy());
      socket.end("HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n");
      this.logRequest(++this.count, request, came, clock, 404);
      return;
    }
    const connection = WebSocketConnection.accept(
      request,
      socket,
      head,
      (from, message) => this.receive(from, message),
      (closed) => this.unlink(closed),
      TestRelay.linkMessageBytes,
    );
    if (connection === undefined) {
      // `accept()` refuses a request that is not a WebSocket request of version 13 with HTTP 400.
      this.logRequest(++this.count, request, came, clock, 400);
      return;
    }
    const link: Link = { number: ++this.linkCount, state: "waiting" };
    this.links.set(connection, link);
    // The timer does not keep the process running.
    setTimeout(() => {
      // A link that closed is not in `links`, and has its line `closed`. Thus the relay does not refuse it.
      if (this.links.get(connection)?.state === "waiting" && !this.stopping) this.refuse(connection, link);
    }, this.limits.keyLimitMs).unref();
  }

  /**
   * A message of a link. The relay reads the replies of a link that gave the
   * correct key, and the first message of a new link. It ignores each other
   * message, also each message of a link that it refused (plan, rule 2).
   */
  private receive(connection: WebSocketConnection, text: string): void {
    const link = this.links.get(connection);
    if (link?.state === "accepted") {
      const message = LinkMessages.fromLaptop(text);
      if (message?.type === "reply") this.reply(connection, message);
    } else if (link?.state === "waiting" && !this.stopping) {
      this.check(connection, link, LinkMessages.fromLaptop(text));
    }
  }

  /** Checks the first message of a link. It must be the hello with the correct key. A correct key replaces the old link. */
  private check(connection: WebSocketConnection, link: Link, message: LaptopMessage | undefined): void {
    if (message?.type !== "hello" || !this.isKey(message.key)) {
      this.refuse(connection, link);
      return;
    }
    link.state = "accepted";
    const old = this.laptop;
    this.laptop = connection;
    connection.sendText(LinkMessages.text({ type: "linked" }));
    this.logLink(link, "accepted");
    if (old === undefined) return;
    // The old link can still send the replies to its open requests until its close frame, for no more than 1 second.
    old.close(TestRelay.replacedCode);
    const oldLink = this.links.get(old);
    if (oldLink !== undefined) this.logLink(oldLink, "replaced");
  }

  /** Closes the link with the code 1008. When the laptop part does not answer in 1 second, `WebSocketConnection` destroys the link. */
  private refuse(connection: WebSocketConnection, link: Link): void {
    link.state = "refused";
    connection.close(LinkMessages.refusedCode);
    this.logLink(link, "refused");
  }

  /**
   * Sends a ping on the link of the laptop part. When the laptop part
   * answered a ping before, but sent no data after the last ping in the
   * interval, destroys the link. Then `unlink()` answers its open requests.
   */
  private pingLaptop(): void {
    const laptop = this.laptop;
    if (laptop === undefined) return;
    if (laptop.answersPings && laptop.pongDue) laptop.destroy();
    else laptop.ping();
  }

  /** Returns the reply of the laptop part to the HTTP client. Then sends the times of the relay to the laptop part. */
  private reply(link: WebSocketConnection, { id, status, contentType, body }: ReplyMessage): void {
    const request = this.open.get(id);
    if (request?.link !== link) return;
    this.take(id);
    TestRelay.answer(request.response, status, contentType === undefined ? {} : { "content-type": contentType }, body, () => {
      const relayMs = LinkMessages.duration(this.clock.now() - request.clockIn);
      const relayOut = new Date().toISOString();
      link.sendText(LinkMessages.text({ type: "timing", id, relayIn: request.relayIn.toISOString(), relayOut, relayMs }));
    });
  }

  /**
   * Answers HTTP 504 when the laptop part gave no reply in the limit. A later
   * reply to the request finds no open request. The timer can fire early on
   * the clock of the relay (see `SystemClock`). Then the relay starts a new
   * timer for the rest of the limit, and does not answer yet.
   */
  private timeOut(id: number): void {
    const request = this.open.get(id);
    if (request === undefined) return;
    const restMs = this.limits.replyLimitMs - (this.clock.now() - request.clockIn);
    if (restMs > 0) {
      request.stopTimer = this.clock.after(Math.ceil(restMs), () => this.timeOut(id));
      return;
    }
    this.take(id);
    void TestRelay.answerError(request.response, 504, `The laptop did not answer in ${this.limits.replyLimitMs / 1000} seconds.`);
  }

  /** Forgets a closed link, and answers HTTP 503 to each request that waits for a reply on it. */
  private unlink(connection: WebSocketConnection): void {
    const link = this.links.get(connection);
    this.links.delete(connection);
    if (this.laptop === connection) this.laptop = undefined;
    // A refused link has its console line.
    if (link !== undefined && link.state !== "refused") this.logLink(link, "closed");
    for (const [id, request] of this.open) {
      if (request.link === connection) void this.answerNotConnected(id);
    }
  }

  /** Takes the open request from the requests that wait, and stops the timer of its limit. Undefined when the request is not open. */
  private take(id: number): OpenRequest | undefined {
    const request = this.open.get(id);
    if (request === undefined) return undefined;
    this.open.delete(id);
    request.stopTimer();
    return request;
  }

  /** Answers HTTP 503 to the open request. Resolves when the relay has written the answer, or at once when it writes none. */
  private answerNotConnected(id: number): Promise<void> {
    const request = this.take(id);
    return request === undefined ? Promise.resolve() : TestRelay.answerError(request.response, 503, TestRelay.notConnected);
  }

  /** Writes the console line of an HTTP request (plan, rule 4). `came` and `clock` are when the request came. */
  private logRequest(number: number, request: IncomingMessage, came: Date, clock: number, status: number | undefined): void {
    this.log.request({ number, came, method: request.method ?? "GET", path: TestRelay.pathOf(request), status, ms: this.clock.now() - clock });
  }

  /** Writes the console line of an event of a link (plan, rule 4). */
  private logLink(link: Link, event: LinkLogEvent): void {
    this.log.link(link.number, event, new Date());
  }

  /** True when the key is the link key. The comparison takes the same time for each key. */
  private isKey(key: string): boolean {
    return timingSafeEqual(TestRelay.hash(key), this.keyHash);
  }

  private static hash(key: string): Buffer {
    return createHash("sha256").update(key, "utf8").digest();
  }

  /** The limits in the options, with the default of each limit that the options do not give. */
  private static limitsOf(options: RelayOptions): RelayLimits {
    const { defaults } = TestRelay;
    return {
      keyLimitMs: options.keyLimitMs ?? defaults.keyLimitMs,
      replyLimitMs: options.replyLimitMs ?? defaults.replyLimitMs,
      bodyLimitBytes: options.bodyLimitBytes ?? defaults.bodyLimitBytes,
      pingIntervalMs: options.pingIntervalMs ?? defaults.pingIntervalMs,
    };
  }

  /** The path of the address of the request, with no query. */
  private static pathOf(request: IncomingMessage): string {
    return URL.parse(request.url ?? "/", "http://relay")?.pathname ?? "/";
  }

  /**
   * Writes the answer, when the HTTP client is still there. `written` runs
   * when the relay has written the whole answer. Gives false, and writes
   * nothing, when the HTTP client has gone or the request has its answer.
   */
  private static answer(response: ServerResponse, status: number, headers: OutgoingHttpHeaders, body: string, written?: () => void): boolean {
    if (response.headersSent || response.destroyed) return false;
    response.writeHead(status, headers);
    response.end(body, written);
    return true;
  }

  /**
   * Answers with the status and a JSON-RPC error of the relay (plan, rule 3),
   * with these other headers. Resolves when the relay has written the
   * answer, or at once when it writes none.
   */
  private static answerError(response: ServerResponse, status: number, message: string, headers: OutgoingHttpHeaders = {}): Promise<void> {
    const body = JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: TestRelay.errorCode, message } });
    return new Promise((resolve) => {
      if (!TestRelay.answer(response, status, { "content-type": "application/json", ...headers }, body, resolve)) resolve();
    });
  }

  /** Resolves when the work is done, or after the time limit, in ms. */
  private static async waitAtMost(work: Promise<unknown>, limitMs: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, limitMs);
    });
    await Promise.race([work, limit]);
    clearTimeout(timer);
  }
}
