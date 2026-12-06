import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { LocalServer } from "../fixtures/test-site/local-server.ts";
import { ReceivedRequests } from "../fixtures/test-site/received-requests.ts";
import { RequestBody } from "../fixtures/test-site/request-body.ts";

// The list of requests of the test site, and the reader of the bodies (plan, item 8). Each body has one reader:
// the list and the handlers get the same bytes. A handler that starts to read late still gets the whole body.

/** A header of a request: its name, as the client writes it, and its value. */
type Header = readonly [name: string, value: string];

/**
 * A local HTTP server on 127.0.0.1 that acts as the test site: the list
 * keeps each request at once. Then the handler waits for `beforeRead`, reads
 * the body with `RequestBody`, and answers with the number of bytes that it
 * read.
 */
class BodyServer {
  private constructor(
    private readonly address: URL,
    readonly received: ReceivedRequests,
  ) {}

  static async start(t: TestContext, keeps: boolean, beforeRead: () => Promise<void> = () => Promise.resolve()): Promise<BodyServer> {
    const received = new ReceivedRequests(keeps);
    const server = createServer((request: IncomingMessage, response: ServerResponse) => {
      received.keep(request);
      BodyServer.answer(request, response, beforeRead).catch(() => response.destroy());
    });
    const address = await LocalServer.listen(server);
    t.after(() => LocalServer.close(server));
    return new BodyServer(address, received);
  }

  /** The headers of a request to this server, with these headers between the `Host` and the `Connection` headers. */
  headers(...headers: readonly Header[]): Header[] {
    return [["Host", this.address.host], ...headers, ["Connection", "close"]];
  }

  /**
   * Sends a request over TCP, with its request line and its headers as they
   * are, and then each piece of the body, with a pause before each piece.
   * Resolves with the body of the response.
   */
  async send(requestLine: string, headers: readonly Header[], pieces: readonly Buffer[] = []): Promise<string> {
    const socket = await this.open(requestLine, headers);
    const chunks: Buffer[] = [];
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    const ended = once(socket, "end");
    for (const piece of pieces) {
      await delay(10);
      socket.write(piece);
    }
    await ended;
    socket.destroy();
    const response = Buffer.concat(chunks).toString("utf8");
    return response.slice(response.indexOf("\r\n\r\n") + 4);
  }

  /** Sends a POST with this body in two pieces. Resolves with the body of the response. */
  post(target: string, body: Buffer): Promise<string> {
    const half = Math.floor(body.length / 2);
    return this.send(`POST ${target} HTTP/1.1`, this.headers(["Content-Length", String(body.length)]), [body.subarray(0, half), body.subarray(half)]);
  }

  /**
   * Sends a request over TCP, with its request line and its headers as they
   * are, and the first part of its body. When `kept` resolves, closes the
   * connection before the end of the body.
   */
  async sendPart(requestLine: string, headers: readonly Header[], part: Buffer, kept: Promise<void>): Promise<void> {
    const socket = await this.open(requestLine, headers);
    socket.write(part);
    await kept;
    socket.destroy();
  }

  /** Takes the requests of the list. Gives the path and the query of each one. */
  async takeTargets(): Promise<string[]> {
    return (await this.received.take()).map((request) => request.target);
  }

  /** Opens a connection to the server, and writes the request line and the headers as they are. */
  private async open(requestLine: string, headers: readonly Header[]): Promise<Socket> {
    const socket = connect(Number(this.address.port), this.address.hostname);
    await once(socket, "connect");
    socket.write(`${[requestLine, ...headers.map(([name, value]) => `${name}: ${value}`)].join("\r\n")}\r\n\r\n`);
    return socket;
  }

  private static async answer(request: IncomingMessage, response: ServerResponse, beforeRead: () => Promise<void>): Promise<void> {
    await beforeRead();
    const body = await RequestBody.of(request);
    response.end(String(body.length));
  }
}

test("the list keeps the method, the target, the headers in their order and the body of each request", async (t) => {
  const server = await BodyServer.start(t, true);
  // "Grüße" has characters of more than one byte in UTF-8.
  const body = Buffer.from('{"text":"Grüße"}', "utf8");
  const postHeaders = server.headers(["X-Zeta", "1"], ["x-alpha", "2"], ["X-Zeta", "3"], ["Content-Length", String(body.length)]);
  const getHeaders = server.headers(["Accept", "*/*"]);

  assert.equal(await server.send("POST /backend-api/files?name=a%20b&x=1 HTTP/1.1", postHeaders, [body]), String(body.length));
  assert.equal(await server.send("GET /backend-api/me HTTP/1.1", getHeaders), "0");

  assert.deepEqual(await server.received.take(), [
    { method: "POST", target: "/backend-api/files?name=a%20b&x=1", headers: postHeaders, body },
    { method: "GET", target: "/backend-api/me", headers: getHeaders, body: Buffer.alloc(0) },
  ]);
});

test("take() gives the requests since the last take, and starts a new list", async (t) => {
  const server = await BodyServer.start(t, true);

  await server.send("GET /first HTTP/1.1", server.headers());
  assert.deepEqual(await server.takeTargets(), ["/first"]);
  await server.send("GET /second HTTP/1.1", server.headers());
  await server.send("GET /third HTTP/1.1", server.headers());
  assert.deepEqual(await server.takeTargets(), ["/second", "/third"]);

  assert.deepEqual(await server.received.take(), []);
});

test("a handler that starts to read the body after an await gets the whole body, and so does the list", async (t) => {
  const server = await BodyServer.start(t, true, () => delay(100));
  const body = Buffer.alloc(200_000, "a");

  assert.equal(await server.post("/backend-api/files", body), String(body.length));

  const [kept, ...others] = await server.received.take();
  assert.deepEqual(kept?.body, body);
  assert.deepEqual(others, []);
});

test("when the list keeps nothing, it has no request, and a handler that reads late still gets the whole body", async (t) => {
  const server = await BodyServer.start(t, false, () => delay(100));
  const body = Buffer.alloc(200_000, "b");

  assert.equal(await server.post("/backend-api/files", body), String(body.length));
  await server.send("GET /backend-api/me HTTP/1.1", server.headers());

  assert.deepEqual(await server.received.take(), []);
});

test("take() rejects with an error that names the request when the body stops before its end", async (t) => {
  const kept = Promise.withResolvers<void>();
  const server = await BodyServer.start(t, true, () => {
    // The list has the request now. The handler reads the same body as the list.
    kept.resolve();
    return Promise.resolve();
  });

  await server.sendPart("POST /backend-api/files HTTP/1.1", server.headers(["Content-Length", "100"]), Buffer.from("0123456789"), kept.promise);

  await assert.rejects(server.received.take(), { message: "The body of POST /backend-api/files stopped before its end." });
});
