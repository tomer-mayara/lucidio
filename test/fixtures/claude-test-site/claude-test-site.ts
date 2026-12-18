import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Page } from "playwright";
import { JsonObject } from "../../../src/lucidio-app/capture/json-object.ts";
import { ProtobufMessage, type ProtobufField } from "../../../src/lucidio-app/capture/protobuf-message.ts";
import { ClaudeFixtures } from "../claude/claude-fixtures.ts";
import { Poll } from "../poll.ts";
import { LocalServer } from "../test-site/local-server.ts";
import { ReceivedRequests, type ReceivedRequest } from "../test-site/received-requests.ts";
import { RequestBody } from "../test-site/request-body.ts";
import { SitePage } from "../test-site/site-page.ts";
import { SiteSignIn } from "../test-site/site-sign-in.ts";
import { ClaudeChatPage } from "./claude-chat-page.ts";
import { ClaudeConversationStreams } from "./claude-conversation-streams.ts";

/**
 * How the site fails each next prompt request (ticket T18): it answers with
 * this HTTP status, or it closes the connection before the response.
 */
export type PromptFailure = { readonly status: number } | "close-connection";

/**
 * A file of `2.15` of a prompt request (tickets T38 and T42): the text of
 * `2.15.1`, the number of `2.15.2`, the text of `2.15.3`, and the bytes of
 * `2.15.4`. Each is undefined when the file has no such field.
 */
export interface FileInsidePrompt {
  readonly name: string | undefined;
  readonly size: bigint | undefined;
  readonly type: string | undefined;
  readonly content: Uint8Array | undefined;
}

/**
 * A local web site that acts as the Claude web app (plan of more AI products,
 * tickets T07, T14, T15, T16, T17, T18, T19, T20, T22, T32 and T37). It listens on 127.0.0.1, on a
 * free port. It uses the server code of the test site of ChatGPT:
 * `LocalServer`, the sign-in of `SiteSignIn` and the pages of `SitePage`.
 *
 * The start page has the sign-in, the account, the chat of `ClaudeChatPage`,
 * and two buttons that each send a POST that the site answers with an event
 * stream. The first sends it to an address that the app does not know: see
 * `unknownStreamPath`. The second sends it to a connector, at
 * `POST /v1/toolbox/shttp/mcp/<connector ID>`, with a fake ID (ticket T32):
 * see `connectorButton`. The site holds each such request until
 * `answerWithStream()`.
 *
 * The account has the part of Claude that ticket T16 needs, in the form of
 * the fixtures of Claude:
 *
 * - When it opens, the page sends the account request and shows the email of
 *   the account. With the sign-in, the request is
 *   `GET /edge-api/bootstrap/<org>/app_start`, and the response has the
 *   account of `useAccount()`, as app-start.response.json. With no sign-in,
 *   the request is `GET /edge-api/bootstrap`, and the response has no
 *   account, as bootstrap-signed-out.response.json. When the request has
 *   ended, the page shows `accountEndedText`: see `waitForAccountRequest()`.
 * - With the sign-in, the page has a sign-out button. The page then sends
 *   `POST /api/auth/logout`, with no body. The site answers as
 *   logout.response.json, and removes the sign-in cookie. Then the page
 *   opens the start page again, with no sign-in.
 *
 * The chat has the part of the chat of Claude that ticket T14 needs, in the
 * form of the fixtures of Claude: the actions of `PerformAction`, and the
 * change of the model. The site answers each action with the response of
 * perform-action.response.message.json, and the change of the model with the
 * form of model-selector-state.response.json. After `failPrompts()`, it fails
 * each next prompt request (ticket T18). The upload of a file,
 * `POST /api/<org>/upload` with the file in `multipart/form-data`, gets a
 * response in the form of upload.response.json, with a new fake file ID, and
 * with the name, the size and the media type of the file that the page sent
 * (ticket T22).
 *
 * The answer stream has the part of the chat that ticket T15 needs (see
 * `ClaudeConversationStreams`): the page opens the stream of a conversation
 * with `POST …/ConversationService/StreamTimeline`, and the site writes the
 * events of each prompt, and the answer of `answer()`, in the form of the
 * fixtures. The site can have a conversation before the page opens: see
 * `addConversation()`. The page lists it, and opens it from the list. The
 * page can also load at the address of that conversation (ticket T37): see
 * `conversationAddress()`. A stream with no position of a conversation with
 * messages lists them, as in Claude. An
 * answer can also start with a first part, and end later with a last part,
 * so that the employee can stop it between the two (ticket T17): see
 * `startAnswer()` and `endAnswer()`. At the stop, the site writes the events
 * after a stop to the stream, in the form of
 * answer-stopped-with-text.response.events.json. Claude can change the form
 * of its answer stream, so that the app cannot read it (ticket T19): see
 * `changeAnswerStream()`. An answer can have a web search before its text
 * (ticket T20): see `searchWeb()`. An answer can have the thinking before its
 * text (ticket T21): see `showThinking()`. An answer can run a command before
 * its text (ticket T39): see `runCommand()`. The site can send an event over
 * the limit of the app for one event (ticket ER28): see `sendTooLargeEvent()`.
 *
 * The site keeps each request that it receives, with its headers and its
 * body: see `takeReceivedRequests()`.
 */
export class ClaudeTestSite {
  static readonly startPageTitle = "Test Claude";
  static readonly startPageText = "Start page of the test Claude";
  /** The path of a POST that the site answers with an event stream. The app does not know this path. */
  static readonly unknownStreamPath = "/test-api/unknown-stream";
  /** The name of the button on the start page that sends the POST to `unknownStreamPath`. */
  static readonly sendButton = "Send a request";
  /** The name of the button on the start page that sends the POST to `connectorPath`. */
  static readonly connectorButton = "Call a connector";
  /** The text that the start page shows when the stream of the POST of a button has ended. */
  static readonly streamEndedText = "The stream ended.";
  /** The text that the start page shows when its account request has ended: see `waitForAccountRequest()`. */
  static readonly accountEndedText = "The account request ended.";
  /** The path of each action on a conversation (README of the fixtures of Claude, "The paths"). */
  static readonly performActionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
  /** The path of the answer stream of a conversation (README of the fixtures of Claude, "The paths"). */
  static readonly streamPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline";
  /** The fake organization ID in the paths of the site. */
  private static readonly organizationId = "00000000-0000-4000-8000-0000000d0001";
  /** The path of the change of the model. */
  private static readonly modelPath = `/api/organizations/${ClaudeTestSite.organizationId}/model_selector_state/chat`;
  /** The path of the upload of a file. */
  static readonly uploadPath = `/api/${ClaudeTestSite.organizationId}/upload`;
  /** The path of the account request of a page with the sign-in. */
  private static readonly appStartPath = `/edge-api/bootstrap/${ClaudeTestSite.organizationId}/app_start`;
  /** The path of the account request of a page with no sign-in. Claude sent it after the sign-out. */
  private static readonly bootstrapPath = "/edge-api/bootstrap";
  /** The path of the sign-out. */
  static readonly logoutPath = "/api/auth/logout";
  /** The path of a request of the page to a connector, with a fake ID of a connector (ticket T32). */
  private static readonly connectorPath = "/v1/toolbox/shttp/mcp/00000000-0000-4000-8000-0000000c0001";
  /** The name of the sign-out button on the start page. */
  static readonly signOutButton = "Sign out";
  /** The address of a conversation, as in Claude: `/chat/<conversation ID>`. The site sends the start page, which loads at that conversation (ticket T37). */
  private static readonly conversationPath = /^\/chat\/([^/]+)$/;
  /** The events of the stream: each one is the data of one event. */
  private static readonly streamEvents = ['{"text":"Hello"}', '{"text":" from the test Claude."}', "[DONE]"];

  /** The responses of the requests to `unknownStreamPath` and to `connectorPath` that wait for `answerWithStream()`, in the order of the requests. */
  private readonly waiting: ServerResponse[] = [];
  /** The method and the target of each request that the site received, in their order. */
  private readonly received: string[] = [];
  /** Each request that the site received, with its headers and its body, since the last `takeReceivedRequests()`. */
  private readonly receivedWithBodies = new ReceivedRequests(true);
  /** The email of the account. The default is the email of app-start.response.json. */
  private account = ClaudeTestSite.appStartAccount().email_address;
  /** True when the site fails the account request of a page with no sign-in: see `failAccountAfterSignOut()`. */
  private failSignedOutAccount = false;
  /** How the site fails each next prompt request, or undefined when it answers each prompt request. */
  private promptFailure: PromptFailure | undefined;
  /** The conversations, and the answer stream of each. A new conversation has the first model of the page until the first `PATCH` of the model. */
  private readonly streams = new ClaudeConversationStreams(ClaudeChatPage.models[0]);

  private constructor(
    private readonly server: Server,
    /** The start page of the site. */
    readonly url: URL,
  ) {}

  static async start(): Promise<ClaudeTestSite> {
    const server = createServer();
    const site = new ClaudeTestSite(server, await LocalServer.listen(server));
    // No request can come before this, because no page has the address of the site yet.
    server.on("request", (request: IncomingMessage, response: ServerResponse) => site.respond(request, response));
    return site;
  }

  /**
   * Answers the next request to `unknownStreamPath` or to `connectorPath`
   * with an event stream, and waits for the request if it has not come yet.
   * Resolves when the site has sent the whole stream.
   */
  async answerWithStream(): Promise<void> {
    const response = await Poll.until("request to the stream address that the app does not know, or to a connector", () => this.waiting.shift());
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
    for (const event of ClaudeTestSite.streamEvents) response.write(`data: ${event}\n\n`);
    await new Promise<void>((resolve) => response.end(resolve));
  }

  /**
   * Adds a conversation with the model `model` to the list of the site, as
   * a conversation that the employee had before (ticket T15). The page lists
   * it from its next load. Gives the title of the conversation in the list.
   */
  addConversation(model: string): string {
    return this.streams.add(model);
  }

  /**
   * The address of the conversation with the title `title` that the site had
   * before the page opened: `/chat/<conversation ID>`, as in Claude (ticket
   * T37). The page that loads at this address shows that conversation.
   */
  conversationAddress(title: string): URL {
    return new URL(`/chat/${this.streams.idOf(title)}`, this.url);
  }

  /**
   * Answers the last prompt of the page with the complete answer `text`, in
   * the open stream of its conversation (ticket T15). Resolves when the site
   * has written the events of the answer, with the count of the events of
   * that stream, as `startAnswer()` does. The stream stays open.
   */
  answer(text: string): Promise<number> {
    return this.streams.answer(text);
  }

  /**
   * Starts the answer of the last prompt of the page, with the first part
   * `part` of its text, in the open stream of its conversation (ticket T17).
   * Then the site sends nothing more of the answer until `endAnswer()`.
   * Resolves when the site has written the events, with the count of the
   * events of that stream: the page shows it when it has read them (see
   * `ClaudeChatPage.streamEventsText()`).
   */
  startAnswer(part: string): Promise<number> {
    return this.streams.startAnswer(part);
  }

  /**
   * Sends the last part `part` of the answer of `startAnswer()`, and ends
   * the answer (ticket T17). Resolves when the site has written the events.
   */
  endAnswer(part: string): Promise<void> {
    return this.streams.endAnswer(part);
  }

  /**
   * Writes an event over the limit of the app for one event to the open
   * stream of the conversation of the last prompt (ticket ER28). Resolves
   * with the count of the events of that stream, as `startAnswer()` does.
   */
  sendTooLargeEvent(): Promise<number> {
    return this.streams.sendTooLargeEvent();
  }

  /**
   * Claude changed the form of its answer stream (ticket T19): from now on,
   * after the events of each prompt, the site writes a compressed frame
   * whose bytes no compression knows to the open stream of the conversation,
   * and then the events of a complete answer of the prompt. The page reads
   * the stream as usual.
   */
  changeAnswerStream(): void {
    this.streams.changeForm();
  }

  /**
   * The next answer of `answer()` has a web search for `query` before its
   * text (ticket T20), in the form of answer-web-search.response.events.json.
   * The search finds the pages of `findPage()`.
   */
  searchWeb(query: string): void {
    this.streams.searchWeb(query);
  }

  /** The web search of the next answer finds the page `title` at `address` (ticket T20). */
  findPage(title: string, address: string): void {
    this.streams.findPage(title, address);
  }

  /**
   * The next answer of `answer()` runs the command `input` before its text
   * (ticket T39), in the form of answer-command.response.events.json. The
   * command gives the output of `giveOutput()`.
   */
  runCommand(input: string): void {
    this.streams.runCommand(input);
  }

  /** The command of the next answer gives the output `output`, as one text (ticket T39). */
  giveOutput(output: string): void {
    this.streams.giveOutput(output);
  }

  /**
   * The next answer of `answer()` shows the thinking in the parts `parts`
   * before its text (tickets T21 and T36), in the form of the first thinking
   * block of answer-web-search.response.events.json: the start of the block,
   * one part `1.2.6.1` for each part, and the complete block with each part
   * in `.12`.
   */
  showThinking(parts: readonly string[]): void {
    this.streams.showThinking(parts);
  }

  /** The account request gives the email `email` from now on, when the employee is signed in. */
  useAccount(email: string): void {
    this.account = email;
  }

  /**
   * Fails each next account request of a page with no sign-in, as after a
   * sign-out: the site answers it with the HTTP status 500, with no body.
   * Thus only the response of the sign-out tells who is signed in.
   */
  failAccountAfterSignOut(): void {
    this.failSignedOutAccount = true;
  }

  /**
   * Fails each next prompt request: an action of `PerformAction` with a
   * prompt in field 2. The site answers it with the HTTP status of
   * `failure`, with no body, or closes the connection before the response.
   * The site answers each other action as usual.
   */
  failPrompts(failure: PromptFailure): void {
    this.promptFailure = failure;
  }

  /** The method and the target of each request that the site received, in their order, for example `GET /`. */
  receivedRequests(): readonly string[] {
    return [...this.received];
  }

  /**
   * Resolves with each request that the site received since the last call, in
   * their order, with its headers and its body. Then the list starts again.
   */
  takeReceivedRequests(): Promise<readonly ReceivedRequest[]> {
    return this.receivedWithBodies.take();
  }

  close(): Promise<void> {
    return LocalServer.close(this.server);
  }

  /**
   * Answers a request: the sign-in, the start page, the account request, the
   * sign-out, an action of the chat, the answer stream of a conversation, the
   * change of the model, the upload of a file, or a request to the stream
   * address that the app does not know or to a connector, which waits.
   */
  private respond(request: IncomingMessage, response: ServerResponse): void {
    this.received.push(`${request.method ?? ""} ${request.url ?? ""}`);
    // The list reads the body of each request. A handler that needs the body gets the same bytes from `RequestBody`.
    this.receivedWithBodies.keep(request);
    const { pathname } = SitePage.urlOf(request);
    if (SiteSignIn.handle(response, pathname)) return;
    const loadAt = ClaudeTestSite.conversationPath.exec(pathname)?.[1];
    if (pathname === "/" || loadAt !== undefined) {
      const signedIn = SiteSignIn.signedIn(request);
      const { performActionPath, streamPath, modelPath, uploadPath } = ClaudeTestSite;
      const chat = ClaudeChatPage.html({ performActionPath, streamPath, modelPath, uploadPath }, this.streams.stored, loadAt);
      const content = SiteSignIn.state(request) + ClaudeTestSite.accountPart(signedIn) + chat + ClaudeTestSite.streamRequests();
      SitePage.send(response, ClaudeTestSite.startPageTitle, ClaudeTestSite.startPageText, content);
      return;
    }
    if (request.method === "GET" && (pathname === ClaudeTestSite.appStartPath || pathname === ClaudeTestSite.bootstrapPath)) {
      this.answerAccount(request, response);
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.logoutPath) {
      ClaudeTestSite.answerSignOut(response);
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.performActionPath) {
      // A body that stops before its end gets no answer.
      this.answerAction(request, response).catch(() => response.destroy());
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.streamPath) {
      // A body that stops before its end gets no answer.
      RequestBody.of(request)
        .then((body) => this.streams.open(body, response))
        .catch(() => response.destroy());
      return;
    }
    if (request.method === "PATCH" && pathname === ClaudeTestSite.modelPath) {
      this.answerModel(request, response).catch(() => response.destroy());
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.uploadPath) {
      ClaudeTestSite.answerUpload(request, response).catch(() => response.destroy());
      return;
    }
    if (request.method === "POST" && (pathname === ClaudeTestSite.unknownStreamPath || pathname === ClaudeTestSite.connectorPath)) {
      // The site does not use the body. The response waits for answerWithStream().
      this.waiting.push(response);
      return;
    }
    SitePage.notFound(response);
  }

  /** The account of app-start.response.json. */
  private static appStartAccount(): { readonly uuid: string; readonly email_address: string } {
    const sample = JSON.parse(ClaudeFixtures.text("app-start.response.json")) as { account: { uuid: string; email_address: string } };
    return sample.account;
  }

  /**
   * Answers the account request. With the sign-in, the response has the
   * account, with the email of `useAccount()`, as app-start.response.json.
   * With no sign-in, it has no account, as
   * bootstrap-signed-out.response.json, or the HTTP status 500 after
   * `failAccountAfterSignOut()`.
   */
  private answerAccount(request: IncomingMessage, response: ServerResponse): void {
    if (this.failSignedOutAccount && !SiteSignIn.signedIn(request)) {
      response.writeHead(500).end();
      return;
    }
    const body = SiteSignIn.signedIn(request)
      ? JSON.stringify({ account: { ...ClaudeTestSite.appStartAccount(), email_address: this.account } })
      : ClaudeFixtures.text("bootstrap-signed-out.response.json");
    response.writeHead(200, { "content-type": "application/json" }).end(body);
  }

  /** Answers the sign-out as logout.response.json, and removes the sign-in cookie. */
  private static answerSignOut(response: ServerResponse): void {
    response
      .writeHead(200, { "content-type": "application/json", "set-cookie": SiteSignIn.signOutCookie })
      .end(ClaudeFixtures.text("logout.response.json"));
  }

  /**
   * Answers an action of `PerformAction`, after its body has come, with the
   * response of each action: `{6: a time of the server}`. After
   * `failPrompts()`, a prompt request fails. Before the response, the
   * conversations take the action: a prompt writes its events to the stream
   * of its conversation.
   */
  private async answerAction(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await RequestBody.of(request);
    const failure = ClaudeTestSite.isPrompt(body) ? this.promptFailure : undefined;
    if (failure === "close-connection") response.destroy();
    else if (failure !== undefined) response.writeHead(failure.status).end();
    else {
      this.streams.action(body);
      response.writeHead(200, { "content-type": "application/proto" }).end(ClaudeFixtures.body("perform-action.response.message.json"));
    }
  }

  /**
   * Each file of `2.15` of the prompt request with this body (tickets T38
   * and T42), in the order of the request. Empty when the prompt has no file
   * in `2.15`. Undefined when the body is not a prompt request: a protobuf
   * message with a message in field 2. Thus a test can check the files of
   * each prompt, and the fields of a file or of a pasted text that the page
   * sent inside the prompt.
   */
  static filesInsidePrompt(body: Uint8Array): FileInsidePrompt[] | undefined {
    const prompts = ClaudeTestSite.lengthValues(body, 2);
    if (prompts.length === 0) return undefined;
    return prompts
      .flatMap((prompt) => ClaudeTestSite.lengthValues(prompt, 15))
      .map((file) => {
        const [name] = ClaudeTestSite.lengthValues(file, 1);
        const [size] = ClaudeTestSite.fields(file, 2).flatMap((field) => (field.wireType === "varint" ? [field.varint] : []));
        const [type] = ClaudeTestSite.lengthValues(file, 3);
        const [content] = ClaudeTestSite.lengthValues(file, 4);
        const text = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : ProtobufMessage.text(bytes));
        return { name: text(name), size, type: text(type), content };
      });
  }

  /** True when the body of an action is a prompt: a protobuf message with field 2 (README of the fixtures of Claude). */
  private static isPrompt(body: Uint8Array): boolean {
    const message = ProtobufMessage.read(body);
    return message instanceof ProtobufMessage && message.field(2).length > 0;
  }

  /** The bytes of each value with a length of the field with this number, in the order of the message. Empty when the bytes are not a message. */
  private static lengthValues(bytes: Uint8Array, number: number): Uint8Array[] {
    return ClaudeTestSite.fields(bytes, number).flatMap((field) => (field.wireType === "length" ? [field.bytes] : []));
  }

  /** Each value of the field with this number, in the order of the message. Empty when the bytes are not a message. */
  private static fields(bytes: Uint8Array, number: number): ProtobufField[] {
    const message = ProtobufMessage.read(bytes);
    return message instanceof ProtobufMessage ? message.field(number) : [];
  }

  /**
   * Answers the change of the model with the model of the request, in the
   * form of model-selector-state.response.json. The model is the model of
   * each next new conversation.
   */
  private async answerModel(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const model = JsonObject.parse((await RequestBody.of(request)).toString("utf8"))?.text("model");
    this.streams.selectModel(model);
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "chat", model }));
  }

  /**
   * Answers the upload of a file, in the form of upload.response.json: a new
   * fake file ID, and the name, the size and the media type of the file in
   * the `multipart/form-data` body. A body with no file gets the status 400.
   */
  private static async answerUpload(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = new Request("http://test-claude.invalid/", {
      method: "POST",
      headers: { "content-type": request.headers["content-type"] ?? "" },
      body: new Uint8Array(await RequestBody.of(request)),
    });
    const file = (await body.formData()).get("file");
    if (!(file instanceof File)) {
      response.writeHead(400).end();
      return;
    }
    const fileId = randomUUID();
    const sample = JSON.parse(ClaudeFixtures.text("upload.response.json")) as Readonly<Record<string, unknown>>;
    const upload = { ...sample, file_uuid: fileId, uuid: fileId, file_name: file.name, size_bytes: file.size, media_type: file.type };
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(upload));
  }

  /**
   * Resolves when the start page `page` shows that its account request has
   * ended, with a response or not. A step that opens a new document in the
   * page right after the start page has loaded waits for this first. If the
   * new document starts to load before the response of the account request
   * has come, the browser does not give the response body to the app, and
   * the app then correctly writes a not-available gap line for the account
   * request.
   */
  static async waitForAccountRequest(page: Page): Promise<void> {
    await page.getByText(ClaudeTestSite.accountEndedText, { exact: true }).waitFor();
  }

  /**
   * The HTML of the account on the start page: the email of the account, and
   * the sign-out button when the employee is signed in. The page sends the
   * account request when it opens, and shows the email when the response
   * has come. When the request has ended, with a response or not, it shows
   * `accountEndedText`. After the sign-out, it opens the start page again.
   */
  private static accountPart(signedIn: boolean): string {
    const settings = {
      accountPath: signedIn ? ClaudeTestSite.appStartPath : ClaudeTestSite.bootstrapPath,
      logoutPath: ClaudeTestSite.logoutPath,
      ended: ClaudeTestSite.accountEndedText,
    };
    const script = `"use strict";
const accountSettings = ${JSON.stringify(settings)};
fetch(accountSettings.accountPath)
  .then((response) => response.json())
  .then((body) => { document.getElementById("account").textContent = body.account === null ? "" : body.account.email_address; })
  .finally(() => { document.getElementById("account-state").textContent = accountSettings.ended; });
document.getElementById("sign-out")?.addEventListener("click", async () => {
  await fetch(accountSettings.logoutPath, { method: "POST" });
  location.assign("/");
});`;
    const signOut = signedIn ? `<button type="button" id="sign-out">${ClaudeTestSite.signOutButton}</button>` : "";
    return `<p id="account"></p><p id="account-state"></p>${signOut}<script>${script}</script>`;
  }

  /**
   * The HTML of the two buttons that each send a POST with a small JSON body:
   * one to `unknownStreamPath`, and one to `connectorPath`. The content of a
   * request of the page to a connector is not known (README of the fixtures
   * of Claude). The start page shows a text when the stream has ended.
   */
  private static streamRequests(): string {
    const paths = { "send-request": ClaudeTestSite.unknownStreamPath, "call-connector": ClaudeTestSite.connectorPath };
    const script = `"use strict";
for (const [id, path] of Object.entries(${JSON.stringify(paths)})) {
  document.getElementById(id).addEventListener("click", async () => {
    const state = document.getElementById("stream-state");
    state.textContent = "";
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ text: "Hello" }),
    });
    await response.text();
    state.textContent = ${JSON.stringify(ClaudeTestSite.streamEndedText)};
  });
}`;
    const buttons =
      `<button type="button" id="send-request">${ClaudeTestSite.sendButton}</button>` +
      `<button type="button" id="call-connector">${ClaudeTestSite.connectorButton}</button>`;
    return `${buttons}<p id="stream-state"></p><script>${script}</script>`;
  }
}
