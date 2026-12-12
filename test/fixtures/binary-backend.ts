import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import { LocalServer } from "./test-site/local-server.ts";

/**
 * A local backend with binary bodies, as the RPC paths of Claude. It listens
 * on 127.0.0.1, on a port of its own, so it is on another origin than the page
 * of the test site.
 *
 * - It answers each POST to `path` with HTTP 200, the media type
 *   `application/proto`, and the two pieces of `answer`. It sends the first
 *   piece at once. It sends the second piece, and ends the answer, when the
 *   test lets it: see `sendRest()`.
 * - It lets the page read the answer, and send a POST with the header
 *   `Content-Encoding`. Before such a POST, the browser sends a CORS
 *   `OPTIONS` request.
 * - It reads no request body.
 */
export class BinaryBackend {
  static readonly path = "/rpc/Send";
  /**
   * The two pieces of each answer. They are not UTF-8 text. The first piece
   * ends with the first byte of the UTF-8 character `é`, and the second piece
   * starts with its last byte. Thus a UTF-8 decoder changes the two pieces.
   */
  static readonly answer: readonly Uint8Array[] = [Uint8Array.of(0x0a, 0x04, 0xff, 0x00, 0x80, 0xc3), Uint8Array.of(0xa9, 0xfe, 0x01)];
  /** The page is on another origin. Without this header, the browser does not give the response to the page. */
  private static readonly allowPage = { "access-control-allow-origin": "*" };

  private readonly rest = Promise.withResolvers<void>();

  private constructor(
    /** The address of `path`, for example `http://127.0.0.1:53213/rpc/Send`. */
    readonly url: string,
  ) {}

  /** Starts the backend. It stops when the test ends. */
  static async start(t: TestContext): Promise<BinaryBackend> {
    const server: Server = createServer();
    const backend = new BinaryBackend(new URL(BinaryBackend.path, await LocalServer.listen(server)).href);
    t.after(() => LocalServer.close(server));
    // No request can come before this, because no page has the address of the backend yet.
    server.on("request", (request: IncomingMessage, response: ServerResponse) => backend.respond(request, response));
    return backend;
  }

  /** Lets the backend send the second piece of each answer, also of each later answer. */
  sendRest(): void {
    this.rest.resolve();
  }

  private respond(request: IncomingMessage, response: ServerResponse): void {
    request.resume();
    if (request.method === "OPTIONS") {
      response.writeHead(204, { ...BinaryBackend.allowPage, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-encoding" }).end();
      return;
    }
    const [first, second] = BinaryBackend.answer;
    response.writeHead(200, { ...BinaryBackend.allowPage, "content-type": "application/proto" }).write(first);
    void this.rest.promise.then(() => {
      // The test can end before it lets the backend send the rest. Then the server closed the connection.
      if (!response.destroyed) response.end(second);
    });
  }
}
