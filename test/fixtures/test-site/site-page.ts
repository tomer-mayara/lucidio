import type { IncomingMessage, ServerResponse } from "node:http";

/** The pages of a test site, and the address of a request. Each test site uses them. */
export class SitePage {
  /** The address of the request. The host is not the host of the site. */
  static urlOf(request: IncomingMessage): URL {
    return new URL(request.url ?? "/", "http://test-site.invalid");
  }

  /** Sends an HTML page with this title and this first heading, and then `content`. */
  static send(response: ServerResponse, title: string, heading: string, content = ""): void {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
        `<body><h1>${heading}</h1>${content}</body></html>`,
    );
  }

  /** Sends the status 404 for an address that the site does not have. */
  static notFound(response: ServerResponse): void {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
  }
}
