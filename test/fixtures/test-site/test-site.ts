import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

/**
 * A local web site that acts as the AI product. It listens on 127.0.0.1, on a
 * free port. Later work items add the requests and responses of ChatGPT.
 */
export class TestSite {
  static readonly startPageTitle = "Test AI product";
  static readonly startPageText = "Start page of the test AI product";
  private static readonly otherPageTitle = "Other page of the test AI product";

  private constructor(
    private readonly server: Server,
    /** The start page of the site. */
    readonly url: URL,
  ) {}

  static async start(): Promise<TestSite> {
    const server = createServer((request, response) => TestSite.respond(request, response));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      server.close();
      throw new Error("The test site did not get a TCP port.");
    }
    return new TestSite(server, new URL(`http://127.0.0.1:${address.port}/`));
  }

  /** The address of a path on this site. */
  page(path: string): URL {
    return new URL(path, this.url);
  }

  async close(): Promise<void> {
    const closed = once(this.server, "close");
    this.server.close();
    this.server.closeAllConnections();
    await closed;
  }

  private static respond(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(request.url ?? "/", "http://test-site.invalid");
    switch (url.pathname) {
      case "/":
        TestSite.sendPage(response, TestSite.startPageTitle, TestSite.startPageText);
        return;
      case "/other":
        TestSite.sendPage(response, TestSite.otherPageTitle, TestSite.otherPageTitle);
        return;
      case "/redirect":
        TestSite.redirect(response, url.searchParams.get("to"));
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

  private static sendPage(response: ServerResponse, title: string, heading: string): void {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
        `<body><h1>${heading}</h1></body></html>`,
    );
  }
}
