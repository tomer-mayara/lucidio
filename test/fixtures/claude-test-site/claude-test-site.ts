import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { JsonObject } from "../../../src/lucidio-app/capture/json-object.ts";
import { ClaudeFixtures } from "../claude/claude-fixtures.ts";
import { Poll } from "../poll.ts";
import { LocalServer } from "../test-site/local-server.ts";
import { ReceivedRequests, type ReceivedRequest } from "../test-site/received-requests.ts";
import { RequestBody } from "../test-site/request-body.ts";
import { SitePage } from "../test-site/site-page.ts";
import { SiteSignIn } from "../test-site/site-sign-in.ts";
import { ClaudeChatPage } from "./claude-chat-page.ts";

/**
 * A local web site that acts as the Claude web app (plan of more AI products,
 * tickets T07 and T14). It listens on 127.0.0.1, on a free port. It uses the
 * server code of the test site of ChatGPT: `LocalServer`, the sign-in of
 * `SiteSignIn` and the pages of `SitePage`.
 *
 * The start page has the sign-in, the chat of `ClaudeChatPage`, and a
 * button that sends a POST to an address that the app does not know: see
 * `unknownStreamPath`. The site holds that request until
 * `answerWithStream()`.
 *
 * The chat has the part of the chat of Claude that ticket T14 needs, in the
 * form of the fixtures of Claude: the actions of `PerformAction`, and the
 * change of the model. The site answers each action with the response of
 * perform-action.response.message.json, and the change of the model with the
 * form of model-selector-state.response.json. The later tickets of the
 * reader of Claude (T15 to T23) add the other parts.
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
  /** The text that the start page shows when the stream of `unknownStreamPath` has ended. */
  static readonly streamEndedText = "The stream ended.";
  /** The path of each action on a conversation (README of the fixtures of Claude, "The paths"). */
  static readonly performActionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
  /** The path of the change of the model, with a fake organization ID. */
  private static readonly modelPath = "/api/organizations/00000000-0000-4000-8000-0000000d0001/model_selector_state/chat";
  /** The events of the stream: each one is the data of one event. */
  private static readonly streamEvents = ['{"text":"Hello"}', '{"text":" from the test Claude."}', "[DONE]"];

  /** The responses of the requests to `unknownStreamPath` that wait for `answerWithStream()`, in the order of the requests. */
  private readonly waiting: ServerResponse[] = [];
  /** The method and the target of each request that the site received, in their order. */
  private readonly received: string[] = [];
  /** Each request that the site received, with its headers and its body, since the last `takeReceivedRequests()`. */
  private readonly receivedWithBodies = new ReceivedRequests(true);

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
   * Answers the next request to `unknownStreamPath` with an event stream, and
   * waits for the request if it has not come yet. Resolves when the site has
   * sent the whole stream.
   */
  async answerWithStream(): Promise<void> {
    const response = await Poll.until("request to the stream address that the app does not know", () => this.waiting.shift());
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
    for (const event of ClaudeTestSite.streamEvents) response.write(`data: ${event}\n\n`);
    await new Promise<void>((resolve) => response.end(resolve));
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

  /** Answers a request: the sign-in, the start page, an action of the chat, the change of the model, or a request to the stream address, which waits. */
  private respond(request: IncomingMessage, response: ServerResponse): void {
    this.received.push(`${request.method ?? ""} ${request.url ?? ""}`);
    // The list reads the body of each request. A handler that needs the body gets the same bytes from `RequestBody`.
    this.receivedWithBodies.keep(request);
    const { pathname } = SitePage.urlOf(request);
    if (SiteSignIn.handle(response, pathname)) return;
    if (pathname === "/") {
      const chat = ClaudeChatPage.html(ClaudeTestSite.performActionPath, ClaudeTestSite.modelPath);
      SitePage.send(response, ClaudeTestSite.startPageTitle, ClaudeTestSite.startPageText, SiteSignIn.state(request) + chat + ClaudeTestSite.unknownRequest());
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.performActionPath) {
      // A body that stops before its end gets no answer.
      ClaudeTestSite.answerAction(request, response).catch(() => response.destroy());
      return;
    }
    if (request.method === "PATCH" && pathname === ClaudeTestSite.modelPath) {
      ClaudeTestSite.answerModel(request, response).catch(() => response.destroy());
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.unknownStreamPath) {
      // The site does not use the body. The response waits for answerWithStream().
      this.waiting.push(response);
      return;
    }
    SitePage.notFound(response);
  }

  /** Answers an action of `PerformAction`, after its body has come, with the response of each action: `{6: a time of the server}`. */
  private static async answerAction(request: IncomingMessage, response: ServerResponse): Promise<void> {
    await RequestBody.of(request);
    response.writeHead(200, { "content-type": "application/proto" }).end(ClaudeFixtures.body("perform-action.response.message.json"));
  }

  /** Answers the change of the model with the model of the request, in the form of model-selector-state.response.json. */
  private static async answerModel(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const model = JsonObject.parse((await RequestBody.of(request)).toString("utf8"))?.text("model");
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "chat", model }));
  }

  /**
   * The HTML of the button that sends a POST with a small JSON body to
   * `unknownStreamPath`, and of the text that the start page shows when the
   * stream has ended.
   */
  private static unknownRequest(): string {
    const script = `"use strict";
document.getElementById("send-request").addEventListener("click", async () => {
  const state = document.getElementById("stream-state");
  state.textContent = "";
  const response = await fetch(${JSON.stringify(ClaudeTestSite.unknownStreamPath)}, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ text: "Hello" }),
  });
  await response.text();
  state.textContent = ${JSON.stringify(ClaudeTestSite.streamEndedText)};
});`;
    return `<button type="button" id="send-request">${ClaudeTestSite.sendButton}</button><p id="stream-state"></p><script>${script}</script>`;
  }
}
