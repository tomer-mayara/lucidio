import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { LocalServer } from "./test-site/local-server.ts";

/**
 * A local backend with binary bodies, as the RPC paths of Claude. It listens
 * on 127.0.0.1, on a port of its own, so it is on another origin than the page
 * of the test site.
 *
 * - It answers each POST to `path` with HTTP 200, the media type
 *   `application/proto`, and the two pieces of `answer`. It sends the first
 *   piece at once. It sends the second piece, and ends the answer, when the
 *   test lets it: see `sendRest()` and `sendRestInTwoWrites()`.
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
  /** The wait between two writes of the second piece, in ms: see `sendRestInTwoWrites()`. */
  private static readonly writeGap = 50;

  /** The writes of the second piece of each answer, when the test lets the backend send it. */
  private readonly rest = Promise.withResolvers<readonly Uint8Array[]>();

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

  /** Lets the backend send the second piece of each answer, also of each later answer, in one write. */
  sendRest(): void {
    this.rest.resolve([BinaryBackend.second]);
  }

  /**
   * Lets the backend send the second piece of each answer, as `sendRest()`
   * does, but in two writes: its first byte, and then, `writeGap` ms later,
   * its other bytes. Thus the browser can get the second piece in two parts,
   * each in its own `Network.dataReceived` event.
   */
  sendRestInTwoWrites(): void {
    const second = BinaryBackend.second;
    this.rest.resolve([second.subarray(0, 1), second.subarray(1)]);
  }

  /** The second piece of each answer. */
  private static get second(): Uint8Array {
    return BinaryBackend.answer[1] ?? new Uint8Array();
  }

  private respond(request: IncomingMessage, response: ServerResponse): void {
    request.resume();
    if (request.method === "OPTIONS") {
      response.writeHead(204, { ...BinaryBackend.allowPage, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-encoding" }).end();
      return;
    }
    const [first] = BinaryBackend.answer;
    response.writeHead(200, { ...BinaryBackend.allowPage, "content-type": "application/proto" }).write(first);
    void this.rest.promise.then(async (writes) => {
      for (const [index, piece] of writes.entries()) {
        if (index > 0) await delay(BinaryBackend.writeGap);
        // The test can end before it lets the backend send the rest. Then the server closed the connection.
        if (response.destroyed) return;
        // The last write ends the answer.
        if (index < writes.length - 1) response.write(piece);
        else response.end(piece);
      }
    });
  }
}
