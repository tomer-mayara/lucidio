import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Poll } from "../poll.ts";
import { LocalServer } from "../test-site/local-server.ts";
import { SitePage } from "../test-site/site-page.ts";
import { SiteSignIn } from "../test-site/site-sign-in.ts";

/**
 * A local web site that acts as the Claude web app (plan of more AI products,
 * ticket T07). It listens on 127.0.0.1, on a free port. It uses the server
 * code of the test site of ChatGPT: `LocalServer`, the sign-in of
 * `SiteSignIn` and the pages of `SitePage`.
 *
 * The site has a start page with the sign-in, and one address that answers a
 * POST with an event stream. The app does not know that address: see
 * `unknownStreamPath`. The start page has a button that sends this request.
 * The site holds the request until `answerWithStream()`.
 *
 * The site does not have the chat of Claude yet. The tickets of the reader
 * of Claude (T14 to T23) add it, in the form of the fixtures of Claude.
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
  /** The events of the stream: each one is the data of one event. */
  private static readonly streamEvents = ['{"text":"Hello"}', '{"text":" from the test Claude."}', "[DONE]"];

  /** The responses of the requests to `unknownStreamPath` that wait for `answerWithStream()`, in the order of the requests. */
  private readonly waiting: ServerResponse[] = [];
  /** The method and the target of each request that the site received, in their order. */
  private readonly received: string[] = [];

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

  close(): Promise<void> {
    return LocalServer.close(this.server);
  }

  /** Answers a request: the sign-in, the start page, or a request to the stream address, which waits. */
  private respond(request: IncomingMessage, response: ServerResponse): void {
    this.received.push(`${request.method ?? ""} ${request.url ?? ""}`);
    const { pathname } = SitePage.urlOf(request);
    if (SiteSignIn.handle(response, pathname)) return;
    if (pathname === "/") {
      SitePage.send(response, ClaudeTestSite.startPageTitle, ClaudeTestSite.startPageText, SiteSignIn.state(request) + ClaudeTestSite.chat());
      return;
    }
    if (request.method === "POST" && pathname === ClaudeTestSite.unknownStreamPath) {
      // The site does not read the body. The response waits for answerWithStream().
      request.resume();
      this.waiting.push(response);
      return;
    }
    SitePage.notFound(response);
  }

  /**
   * The HTML of the button that sends a POST with a small JSON body to
   * `unknownStreamPath`, and of the text that the start page shows when the
   * stream has ended.
   */
  private static chat(): string {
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
