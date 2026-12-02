import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { ChatBackend, type AnswerDelivery, type AnswerOptions } from "./chat-backend.ts";
import { ChatPage } from "./chat-page.ts";
import { ChatSocket } from "./chat-socket.ts";

export interface TestSiteOptions {
  /** The email of the employee's account. The default is an empty email. */
  readonly account?: string;
}

/**
 * A local web site that acts as the AI product. It listens on 127.0.0.1, on a
 * free port. Its start page, its backend and its WebSocket send the requests,
 * responses and frames of ChatGPT: see `ChatPage`, `ChatBackend` and
 * `ChatSocket`.
 *
 * The start page shows the sign-in state. When the employee is signed out, the
 * start page also has a sign-in button. The sign-in sets a cookie with an
 * expiry, as the sign-in of ChatGPT does. The browser keeps such a cookie
 * after a restart, but not a cookie with no expiry.
 */
export class TestSite {
  static readonly startPageTitle = "Test AI product";
  static readonly startPageText = "Start page of the test AI product";
  /** The name of the sign-in button on the start page. */
  static readonly signInButton = "Sign in";
  /** The status text on the start page when the employee is signed in. */
  static readonly signedInText = "Signed in";
  private static readonly signedOutText = "Signed out";
  private static readonly otherPageTitle = "Other page of the test AI product";
  /** The sign-in cookie, as the browser sends it back. */
  private static readonly signInCookie = "test-session=signed-in";
  /** The sign-in cookie expires after 30 days. */
  private static readonly signInSeconds = 30 * 24 * 60 * 60;

  private constructor(
    private readonly server: Server,
    /** The start page of the site. */
    readonly url: URL,
    private readonly backend: ChatBackend,
    private readonly socket: ChatSocket,
  ) {}

  static async start(options: TestSiteOptions = {}): Promise<TestSite> {
    const socket = new ChatSocket();
    const backend = new ChatBackend(options.account ?? "", socket);
    const server = createServer((request, response) => TestSite.respond(backend, request, response));
    server.on("upgrade", (request: IncomingMessage, stream: Duplex, head: Buffer) => TestSite.upgrade(socket, request, stream, head));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      server.close();
      throw new Error("The test site did not get a TCP port.");
    }
    return new TestSite(server, new URL(`http://127.0.0.1:${address.port}/`), backend, socket);
  }

  /** The address of a path on this site. */
  page(path: string): URL {
    return new URL(path, this.url);
  }

  /** Resolves when the site has the first account request, `GET /backend-api/me`. */
  accountRequested(): Promise<void> {
    return this.backend.accountRequested();
  }

  /**
   * Answers the next prompt with `text`, as a stream, and waits for the
   * prompt if it has not come yet. Resolves with the event stream that the
   * site sent.
   */
  answer(text: string, options?: AnswerOptions): Promise<string> {
    return this.backend.answer(text, options);
  }

  /**
   * Starts to answer the next prompt, and waits for the prompt if it has not
   * come yet. The site sends the answer up to its first text, `firstPart`,
   * and then nothing more until the employee stops the answer. Resolves with
   * the event stream that the site sent, when the answer has ended.
   */
  startAnswer(firstPart: string): Promise<string> {
    return this.backend.startAnswer(firstPart);
  }

  /** Resolves when the site has answered the first stop request, `POST /backend-api/stop_conversation`. */
  stopRequested(): Promise<void> {
    return this.backend.stopRequested();
  }

  /** Sets how the site sends the next answers. The default is in the conversation stream. */
  sendAnswers(delivery: AnswerDelivery): void {
    this.backend.sendAnswers(delivery);
  }

  /** The text of each frame that the page sent on its WebSocket, in their order. */
  get framesFromPage(): readonly string[] {
    return this.socket.framesFromPage;
  }

  /** The text of each text frame that the site sent to the page on its WebSocket, in their order. */
  get framesToPage(): readonly string[] {
    return this.socket.framesToPage;
  }

  /**
   * Sends frames to the page on its WebSocket: a string as a text frame, and
   * bytes as a binary frame. Waits until the page has its WebSocket open.
   */
  sendFramesToPage(frames: readonly (string | Uint8Array)[]): Promise<void> {
    return this.socket.sendToPage(frames);
  }

  async close(): Promise<void> {
    const closed = once(this.server, "close");
    this.server.close();
    this.server.closeAllConnections();
    // The server does not close the connections that changed to WebSockets.
    this.socket.close();
    await closed;
  }

  /** Accepts a WebSocket to the path of the chat socket, and refuses the others. */
  private static upgrade(socket: ChatSocket, request: IncomingMessage, stream: Duplex, head: Buffer): void {
    if (TestSite.urlOf(request).pathname === ChatSocket.path) socket.upgrade(request, stream, head);
    else stream.end("HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n");
  }

  /** The address of the request. The host is not the host of the site. */
  private static urlOf(request: IncomingMessage): URL {
    return new URL(request.url ?? "/", "http://test-site.invalid");
  }

  private static respond(backend: ChatBackend, request: IncomingMessage, response: ServerResponse): void {
    const url = TestSite.urlOf(request);
    if (backend.handle(request, response, url.pathname, TestSite.signedIn(request))) return;
    switch (url.pathname) {
      case "/":
        TestSite.sendStartPage(request, response);
        return;
      case "/other":
        TestSite.sendPage(response, TestSite.otherPageTitle, TestSite.otherPageTitle);
        return;
      case "/redirect":
        TestSite.redirect(response, url.searchParams.get("to"));
        return;
      case "/sign-in":
        TestSite.signIn(response);
        return;
      default:
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
    }
  }

  /** Sends a redirect to the address in the `to` parameter. */
  private static redirect(response: ServerResponse, to: string | null): void {
    if (to === null || !URL.canParse(to)) {
      response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("The to parameter must be an address");
      return;
    }
    response.writeHead(302, { location: new URL(to).href }).end();
  }

  /** Sets the sign-in cookie, and sends the employee back to the start page. */
  private static signIn(response: ServerResponse): void {
    response
      .writeHead(303, {
        location: "/",
        "set-cookie": `${TestSite.signInCookie}; Max-Age=${TestSite.signInSeconds}; Path=/; HttpOnly; SameSite=Lax`,
      })
      .end();
  }

  private static signedIn(request: IncomingMessage): boolean {
    return request.headers.cookie?.split("; ").includes(TestSite.signInCookie) === true;
  }

  private static sendStartPage(request: IncomingMessage, response: ServerResponse): void {
    const signInState = TestSite.signedIn(request)
      ? `<p role="status">${TestSite.signedInText}</p>`
      : `<p role="status">${TestSite.signedOutText}</p>` +
        `<form method="post" action="/sign-in"><button>${TestSite.signInButton}</button></form>`;
    TestSite.sendPage(response, TestSite.startPageTitle, TestSite.startPageText, signInState + ChatPage.html());
  }

  private static sendPage(response: ServerResponse, title: string, heading: string, content = ""): void {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
        `<body><h1>${heading}</h1>${content}</body></html>`,
    );
  }
}
