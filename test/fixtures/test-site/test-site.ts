import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { ChatBackend, type AnswerDelivery, type AnswerOptions } from "./chat-backend.ts";
import { ChatForm, type ChatChange } from "./chat-form.ts";
import { ChatPage } from "./chat-page.ts";
import { ChatSocket } from "./chat-socket.ts";
import { LocalServer } from "./local-server.ts";
import { PageSession } from "./page-session.ts";
import { ReceivedRequests, type ReceivedRequest } from "./received-requests.ts";
import { SitePage } from "./site-page.ts";
import { SiteSignIn } from "./site-sign-in.ts";
import { SubagentBackend, type StartedSubagent, type Subagent, type SubagentRequest } from "./subagent-backend.ts";
import { UploadBackend, type UploadFlow } from "./upload-backend.ts";

/**
 * How the site answers a request for its start page: with the page, with no
 * response, or with HTTP 204 and no content. With no response, the site
 * closes the connection. Then the browser shows its own error page. After
 * HTTP 204, the browser keeps the page that it shows.
 */
export type StartPageAnswer = "page" | "no-response" | "no-content";

export interface TestSiteOptions {
  /** The email of the employee's account. The default is an empty email. */
  readonly account?: string;
  /** The conversation that the start page continues. The default is a new conversation. */
  readonly conversationId?: string;
  /**
   * True when the site keeps what it receives, so that a scenario can compare
   * it: each request, also each WebSocket upgrade request, and each frame
   * that the page sends on its WebSocket. See `takeReceivedRequests()` and
   * `takeFramesFromPage()`. The default is false: the site keeps nothing.
   */
  readonly keepReceived?: boolean;
}

/**
 * A local web site that acts as the AI product. It listens on 127.0.0.1, on a
 * free port. Its start page, its backend and its WebSocket send the requests,
 * responses and frames of ChatGPT: see `ChatPage`, `ChatBackend` and
 * `ChatSocket`. Its upload backend acts as ChatGPT in its two upload flows:
 * see `UploadBackend`. The files go to a storage host on another port, so on
 * another origin than the page, as on chatgpt.com: see `FileStorage`.
 *
 * The page gets its access token from the site, and sends it on its requests
 * to `/backend-api/`, as on chatgpt.com: see `PageSession`. An answer can
 * start subagents. The subagent backend gives their work only with that
 * token: see `SubagentBackend`.
 *
 * The start page shows the sign-in state, with the sign-in of `SiteSignIn`.
 *
 * With the option `keepReceived`, the site keeps each request that it
 * receives, also each WebSocket upgrade request, and each frame that the page
 * sends: see `ReceivedRequests`. The handlers and the list of requests read
 * each body with `RequestBody`, so each body has one reader. The storage host
 * keeps no requests.
 *
 * The AI product can change the form of its chat, as ChatGPT can change its
 * site: see `changeChat()`. The page operates as usual, but the app cannot
 * read the changed request or answer.
 */
export class TestSite {
  static readonly startPageTitle = "Test AI product";
  static readonly startPageText = "Start page of the test AI product";
  /** The name of the sign-in button on the start page. */
  static readonly signInButton = SiteSignIn.button;
  /** The status text on the start page when the employee is signed in. */
  static readonly signedInText = SiteSignIn.signedInText;
  /** The path of the page that sends a redirect: see `redirectTo()`. */
  static readonly redirectPath = "/redirect";
  /** The path of a page of the AI product that the app does not read. */
  static readonly otherPath = "/other";
  private static readonly otherPageTitle = "Other page of the test AI product";

  private readonly received: ReceivedRequests;
  private readonly socket = new ChatSocket();
  private readonly session = new PageSession();
  private readonly subagents = new SubagentBackend(this.session);
  private readonly form = new ChatForm();
  private readonly backend: ChatBackend;
  private startPageAnswer: StartPageAnswer = "page";

  private constructor(
    private readonly server: Server,
    /** The start page of the site. */
    readonly url: URL,
    private readonly options: TestSiteOptions,
    private readonly uploads: UploadBackend,
  ) {
    this.backend = new ChatBackend(options.account ?? "", this.socket, this.subagents, this.form);
    this.received = new ReceivedRequests(options.keepReceived === true);
  }

  static async start(options: TestSiteOptions = {}): Promise<TestSite> {
    const uploads = await UploadBackend.start();
    const server = createServer();
    try {
      const site = new TestSite(server, await LocalServer.listen(server), options, uploads);
      // No request can come before this, because no page has the address of the site yet.
      server.on("request", (request: IncomingMessage, response: ServerResponse) => site.respond(request, response));
      server.on("upgrade", (request: IncomingMessage, stream: Duplex, head: Buffer) => site.upgrade(request, stream, head));
      return site;
    } catch (error) {
      await uploads.close();
      throw error;
    }
  }

  /** The address of a path on this site. */
  page(path: string): URL {
    return new URL(path, this.url);
  }

  /** The address of a page of this site that sends a redirect, HTTP 302, to `to`. */
  redirectTo(to: URL): URL {
    const url = this.page(TestSite.redirectPath);
    url.searchParams.set("to", to.href);
    return url;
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
   * and then nothing more until the employee stops the answer, or until the
   * stream breaks (see `breakAnswer()`). Resolves with the event stream that
   * the site sent, when the answer has ended.
   */
  startAnswer(firstPart: string): Promise<string> {
    return this.backend.startAnswer(firstPart);
  }

  /**
   * Writes an event over the limit of the app for one event to the
   * conversation stream of the answer that the site sends now (ticket ER28).
   * Resolves when the site has written it.
   */
  sendTooLargeEvent(): Promise<void> {
    return this.backend.sendTooLargeEvent();
  }

  /** Resolves when the site has answered the first stop request, `POST /backend-api/stop_conversation`. */
  stopRequested(): Promise<void> {
    return this.backend.stopRequested();
  }

  /** Sets how the site sends the next answers. The default is in the conversation stream. */
  sendAnswers(delivery: AnswerDelivery): void {
    this.backend.sendAnswers(delivery);
  }

  /** Refuses each next prompt with this HTTP status, for example 401 when the sign-in has expired. */
  refusePrompts(status: number): void {
    this.backend.refusePrompts(status);
  }

  /** Drops the connection of each next prompt before the response, so that the answer stream does not start. */
  dropPrompts(): void {
    this.backend.dropPrompts();
  }

  /**
   * Breaks the conversation stream of the answer that the site sends now,
   * after its first part (ticket T34). The page then asks for the rest at the
   * resume address. With `rest`, the site sends the rest of the answer there.
   * Without it, each try of the resume fails. The promise of `startAnswer()`
   * resolves when the stream has broken.
   */
  breakAnswer(rest?: string): void {
    this.backend.breakAnswer(rest);
  }

  /**
   * Sets how the site answers each next request for its start page: see
   * `StartPageAnswer`. The default is the page. With no response, the
   * browser can send the request again, so the site answers each next
   * request in the same way until the next call.
   */
  answerStartPage(answer: StartPageAnswer): void {
    this.startPageAnswer = answer;
  }

  /** Sets how the page uploads files, from its next load. The default is the reservation flow. */
  uploadFiles(flow: UploadFlow): void {
    this.uploads.flow = flow;
  }

  /**
   * Changes the form of the chat, as ChatGPT can change its site: see
   * `ChatForm`. The page uses the form from its next load, and the backend
   * at once. Thus make the change before the page loads.
   */
  changeChat(change: ChatChange): void {
    this.form.change(change);
  }

  /**
   * Resolves with the file ID that the site gave to the file with this name,
   * when the site has the whole upload of the file: the claim of its
   * reservation, or its process request.
   */
  uploaded(name: string): Promise<string> {
    return this.uploads.uploaded(name);
  }

  /** The upload address of the file with this ID, on the storage host, with its signed query. The site gives this address to the page. */
  uploadUrl(fileId: string): URL {
    return this.uploads.uploadUrl(fileId);
  }

  /** The bytes that the site received in the PUTs of the file with this ID, or undefined when it received none. */
  receivedFile(fileId: string): Buffer | undefined {
    return this.uploads.receivedFile(fileId);
  }

  /** The email of the employee's account, which `GET /backend-api/me` gives when the employee is signed in. Empty when the options give none. */
  get account(): string {
    return this.options.account ?? "";
  }

  /** The access token that the page gets from the site, and sends on its requests to `/backend-api/`. It is new for each site. */
  get accessToken(): string {
    return this.session.accessToken;
  }

  /** In the next answer, the AI product starts this subagent, and the subagent ends with its final response. */
  startSubagentInNextAnswer(subagent: Subagent): void {
    this.subagents.addToNextAnswer(subagent);
  }

  /** The subagents that the AI product started, in their order, with the IDs that the site gave them. */
  get startedSubagents(): readonly StartedSubagent[] {
    return this.subagents.started;
  }

  /** Refuses each next request for the work of a subagent, also with the access token of the page. */
  refuseSubagentRequests(): void {
    this.subagents.refuseEach();
  }

  /** The requests for the work of a subagent that the site received, with or without the access token, in their order. */
  get subagentRequests(): readonly SubagentRequest[] {
    return this.subagents.requests;
  }

  /**
   * Resolves with the requests that the site received since the last call, in
   * their order, also the WebSocket upgrade requests, when their bodies have
   * ended. Then the site starts a new list. The list is empty when the site
   * keeps nothing: see the option `keepReceived`.
   */
  takeReceivedRequests(): Promise<readonly ReceivedRequest[]> {
    return this.received.take();
  }

  /**
   * The text of each frame that the page sent on its WebSocket since the last
   * call, in their order. Empty when the site keeps nothing: see the option
   * `keepReceived`. `framesFromPage` gives all frames in each case.
   */
  takeFramesFromPage(): readonly string[] {
    return this.options.keepReceived === true ? this.socket.takeFramesFromPage() : [];
  }

  /** The text of each frame that the page sent on its WebSocket, in their order. */
  get framesFromPage(): readonly string[] {
    return this.socket.framesFromPage;
  }

  /** The text of each text frame that the site sent to the page on its WebSocket, in their order. */
  get framesToPage(): readonly string[] {
    return this.socket.framesToPage;
  }

  /** The number of WebSockets that the page opened to the site, also the WebSockets that closed. */
  get openedSockets(): number {
    return this.socket.opened;
  }

  /** Waits until the page has its WebSocket open, and has sent its `connect` command on it. */
  waitForSocket(): Promise<void> {
    return this.socket.waitForConnect();
  }

  /**
   * Sends frames to the page on its WebSocket: a string as a text frame, and
   * bytes as a binary frame. Waits until the page has its WebSocket open.
   */
  sendFramesToPage(frames: readonly (string | Uint8Array)[]): Promise<void> {
    return this.socket.sendToPage(frames);
  }

  async close(): Promise<void> {
    const closed = LocalServer.close(this.server);
    // The server does not close the connections that changed to WebSockets.
    this.socket.close();
    await Promise.all([closed, this.uploads.close()]);
  }

  /** Accepts a WebSocket to the path of the chat socket, and refuses the others. */
  private upgrade(request: IncomingMessage, stream: Duplex, head: Buffer): void {
    this.received.keepUpgrade(request);
    if (SitePage.urlOf(request).pathname === ChatSocket.path) this.socket.upgrade(request, stream, head);
    else stream.end("HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n");
  }

  /** Answers a request: a request to a backend in that backend, and else a page. */
  private respond(request: IncomingMessage, response: ServerResponse): void {
    // The list and the handler read the body with RequestBody, so each one gets the whole body.
    this.received.keep(request);
    const url = SitePage.urlOf(request);
    if (this.session.handle(request, response, url) || this.subagents.handle(request, response, url)) return;
    if (this.backend.handle(request, response, url.pathname, SiteSignIn.signedIn(request))) return;
    if (this.uploads.handle(request, response, url.pathname) || SiteSignIn.handle(response, url.pathname)) return;
    switch (url.pathname) {
      case "/":
        this.answerStartPageRequest(request, response);
        return;
      case TestSite.otherPath:
        SitePage.send(response, TestSite.otherPageTitle, TestSite.otherPageTitle);
        return;
      case TestSite.redirectPath:
        TestSite.redirect(response, url.searchParams.get("to"));
        return;
      default:
        SitePage.notFound(response);
    }
  }

  /** Sends a redirect to the address in the `to` parameter. The sign-in host of a test product uses it too. */
  static redirect(response: ServerResponse, to: string | null): void {
    if (to === null || !URL.canParse(to)) {
      response.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("The to parameter must be an address");
      return;
    }
    response.writeHead(302, { location: new URL(to).href }).end();
  }

  /** Answers a request for the start page as `answerStartPage()` sets. */
  private answerStartPageRequest(request: IncomingMessage, response: ServerResponse): void {
    switch (this.startPageAnswer) {
      case "page":
        this.sendStartPage(request, response);
        return;
      case "no-response":
        request.socket.destroy();
        return;
      case "no-content":
        response.writeHead(204).end();
        return;
    }
  }

  /**
   * Sends the start page, with the chat in the form of the site. The page
   * uploads files in the flow of the upload backend, and continues the
   * conversation of the options, when they give one.
   */
  private sendStartPage(request: IncomingMessage, response: ServerResponse): void {
    const chat = ChatPage.html(this.form, this.uploads.flow, this.options.conversationId);
    SitePage.send(response, TestSite.startPageTitle, TestSite.startPageText, SiteSignIn.state(request) + chat);
  }
}
