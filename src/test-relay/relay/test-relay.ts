import { createHash, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type OutgoingHttpHeaders, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { text } from "node:stream/consumers";
import { WebSocketConnection } from "../../shared/web-socket-connection.ts";
import type { LinkKey } from "../link/link-key.ts";
import { LinkMessages, type LaptopMessage, type ReplyMessage } from "../link/link-messages.ts";

/** Where the relay listens, and the link key that a laptop part must give. */
export interface RelayOptions {
  /** The IP address, or `localhost`. */
  readonly host: string;
  /** The TCP port. 0 gives a free port. */
  readonly port: number;
  readonly linkKey: LinkKey;
  /** The longest time, in ms, from the start of a link to its correct key (plan, rule 2). The default is 5 seconds. */
  readonly keyLimitMs?: number;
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
}

/**
 * The test relay (plan of Phase 0 task 6, rules 1 and 2). It runs on a cloud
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
 * with the code 1008. After the correct key, the relay sends `linked`, and
 * then sends the requests on this link. A new link with the correct key
 * replaces the old link: the relay closes the old link with the code 1000.
 * The relay reads only the first message of a new link. It ignores each
 * message of a link that it refused, and destroys that link when the
 * laptop part does not close it in 1 second.
 *
 * When no laptop part is linked, the relay immediately answers HTTP 503 with
 * a JSON-RPC error (rule 3). The relay does not read the body, and closes
 * the connection after the answer. The relay gives the same answer to each
 * open request of a link that closes, and to each open request when the
 * relay stops. Item 4 of the plan makes this answer exact, and adds the
 * limit of 120 seconds for a reply.
 */
export class TestRelay {
  /** The default time limit for the key of a link, in ms (plan, rule 2). */
  private static readonly defaultKeyLimitMs = 5000;
  /** The close code of a link that a new link replaces: a normal close. */
  private static readonly replacedCode = 1000;
  /** The time, in ms, that the laptop part has to close a refused link. Then the relay destroys the link. */
  private static readonly refusedCloseMs = 1000;
  /** The longest time, in ms, that `close()` waits for its answers to the open requests. Thus an HTTP client that does not read cannot stop the close. */
  private static readonly closeAnswersMs = 1000;
  /** The body of the answer when no laptop part is linked (plan, rule 3). */
  private static readonly notConnected = JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "The laptop is not connected." } });

  /** The number of the last HTTP request. */
  private count = 0;
  /** The link that gets the requests: the last link that gave the correct key. */
  private laptop: WebSocketConnection | undefined;
  /** Each open WebSocket at `/link`, also a link that has not given its key. */
  private readonly links = new Set<WebSocketConnection>();
  /** The links that wait for their first message. A link stays here until its first message, or until the end of its time limit. */
  private readonly pending = new Set<WebSocketConnection>();
  /** The links that gave the correct key. */
  private readonly accepted = new WeakSet<WebSocketConnection>();
  /** The requests that wait for their reply, by number. */
  private readonly open = new Map<number, OpenRequest>();

  private constructor(
    private readonly server: Server,
    /** The SHA-256 hash of the link key. The relay compares the hashes, so that a key of another length takes the same time. */
    private readonly keyHash: Buffer,
    /** The address of the relay, for example `http://127.0.0.1:8080/`. */
    readonly address: URL,
    private readonly keyLimitMs: number,
  ) {}

  /** Starts the relay. Rejects when it cannot listen, for example when the port is in use. */
  static async start({ host, port, linkKey, keyLimitMs = TestRelay.defaultKeyLimitMs }: RelayOptions): Promise<TestRelay> {
    const server = createServer();
    server.listen(port, host);
    await once(server, "listening");
    const listening = server.address();
    if (listening === null || typeof listening === "string") {
      server.close();
      throw new Error("The test relay did not get a TCP port.");
    }
    const address = new URL(`http://${host.includes(":") ? `[${host}]` : host}:${listening.port}/`);
    const relay = new TestRelay(server, TestRelay.hash(linkKey.text()), address, keyLimitMs);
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
    this.laptop = undefined;
    this.pending.clear();
    const answers =[...this.open.values()].map(({ response }) => TestRelay.answerNotConnected(response));
    this.open.clear();
    await TestRelay.waitAtMost(Promise.all(answers), TestRelay.closeAnswersMs);
    for (const link of this.links) link.destroy();
    const closed = once(this.server, "close");
    this.server.close();
    this.server.closeAllConnections();
    await closed;
  }

  /** Sends the HTTP request to the laptop part, or answers HTTP 503 when no laptop part is linked. */
  private async relay(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const id = ++this.count;
    const path = TestRelay.pathOf(request);
    if (path === LinkMessages.path) {
      TestRelay.answer(response, 426, { connection: "Upgrade", upgrade: "websocket" }, "");
      return;
    }
    if (this.laptop === undefined) {
      // The relay does not read the body. Thus the connection closes after the answer, and no part of the body stays on it.
      void TestRelay.answerNotConnected(response, { connection: "close" });
      return;
    }
    let body: string;
    try {
      body = await text(request);
    } catch {
      // The client went away before the whole body came.
      response.destroy();
      return;
    }
    const relayIn = new Date();
    const clockIn = performance.now();
    const link = this.laptop;
    if (link === undefined) {
      // The link closed while the body came.
      void TestRelay.answerNotConnected(response);
      return;
    }
    this.open.set(id, { response, link, relayIn, clockIn });
    link.sendText(LinkMessages.text({ type: "request", id, httpMethod: request.method ?? "GET", path, headerNames: Object.keys(request.headers), body }));
  }

  /** Accepts a WebSocket at `/link`, and refuses a WebSocket to another path. */
  private upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    if (TestRelay.pathOf(request) !== LinkMessages.path) {
      socket.on("error", () => socket.destroy());
      socket.end("HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n");
      return;
    }
    const link = WebSocketConnection.accept(
      request,
      socket,
      head,
      (from, message) => this.receive(from, message),
      (closed) => this.unlink(closed),
    );
    if (link === undefined) return;
    this.links.add(link);
    this.pending.add(link);
    // The timer does not keep the process running.
    setTimeout(() => {
      if (this.pending.delete(link)) this.refuse(link);
    }, this.keyLimitMs).unref();
  }

  /**
   * A message of a link. The relay reads the replies of a link that gave the
   * correct key, and the first message of a new link. It ignores each other
   * message, also each message of a link that it refused (plan, rule 2).
   */
  private receive(link: WebSocketConnection, text: string): void {
    if (this.accepted.has(link)) {
      const message = LinkMessages.fromLaptop(text);
      if (message?.type === "reply") this.reply(link, message);
    } else if (this.pending.delete(link)) {
      this.check(link, LinkMessages.fromLaptop(text));
    }
  }

  /** Checks the first message of a link. It must be the hello with the correct key. A correct key replaces the old link. */
  private check(link: WebSocketConnection, message: LaptopMessage | undefined): void {
    if (message?.type !== "hello" || !this.isKey(message.key)) {
      this.refuse(link);
      return;
    }
    this.accepted.add(link);
    const old = this.laptop;
    this.laptop = link;
    link.sendText(LinkMessages.text({ type: "linked" }));
    // The old link can still send the replies to its open requests until it closes.
    old?.close(TestRelay.replacedCode);
  }

  /** Closes the link with the code 1008. When the laptop part does not close the link in a short time, destroys it. */
  private refuse(link: WebSocketConnection): void {
    link.close(LinkMessages.refusedCode);
    // The timer does not keep the process running.
    setTimeout(() => link.destroy(), TestRelay.refusedCloseMs).unref();
  }

  /** Returns the reply of the laptop part to the HTTP client. Then sends the times of the relay to the laptop part. */
  private reply(link: WebSocketConnection, { id, status, contentType, body }: ReplyMessage): void {
    const request = this.open.get(id);
    if (request?.link !== link) return;
    this.open.delete(id);
    TestRelay.answer(request.response, status, contentType === undefined ? {} : { "content-type": contentType }, body, () => {
      const relayMs = LinkMessages.duration(performance.now() - request.clockIn);
      const relayOut = new Date().toISOString();
      link.sendText(LinkMessages.text({ type: "timing", id, relayIn: request.relayIn.toISOString(), relayOut, relayMs }));
    });
  }

  /** Forgets a closed link, and answers HTTP 503 to each request that waits for a reply on it. */
  private unlink(link: WebSocketConnection): void {
    this.links.delete(link);
    this.pending.delete(link);
    if (this.laptop === link) this.laptop = undefined;
    for (const [id, request] of this.open) {
      if (request.link !== link) continue;
      this.open.delete(id);
      void TestRelay.answerNotConnected(request.response);
    }
  }

  /** True when the key is the link key. The comparison takes the same time for each key. */
  private isKey(key: string): boolean {
    return timingSafeEqual(TestRelay.hash(key), this.keyHash);
  }

  private static hash(key: string): Buffer {
    return createHash("sha256").update(key, "utf8").digest();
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
   * Answers HTTP 503 with the JSON-RPC error of rule 3, and with these other
   * headers. Resolves when the relay has written the answer, or at once when
   * it writes none.
   */
  private static answerNotConnected(response: ServerResponse, headers: OutgoingHttpHeaders = {}): Promise<void> {
    return new Promise((resolve) => {
      if (!TestRelay.answer(response, 503, { "content-type": "application/json", ...headers }, TestRelay.notConnected, resolve)) resolve();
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
