import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request, type IncomingMessage, type Server } from "node:http";
import type { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { WebSocketConnection } from "../../src/shared/web-socket-connection.ts";
import { Poll } from "../fixtures/poll.ts";
import { RawWebSocketClient } from "../fixtures/raw-web-socket-client.ts";
import { LocalServer } from "../fixtures/test-site/local-server.ts";
import { WebSocketClient } from "../fixtures/web-socket-client.ts";

/** A text message from a client, as the server got it. */
interface ReceivedText {
  readonly from: WebSocketConnection;
  readonly text: string;
  /** True when `accept()` had given the connection to the server before the message came. */
  readonly afterAccept: boolean;
}

/**
 * A local HTTP server that accepts each WebSocket with `WebSocketConnection`.
 * It keeps each connection and each message from the clients.
 */
class SocketServer {
  /** Each text message from a client, in their order. */
  readonly received: ReceivedText[] = [];
  /** Each connection that the server accepted, in their order. */
  readonly connections: WebSocketConnection[] = [];
  /** Each connection that closed, in the order of the close. */
  readonly closedConnections: WebSocketConnection[] = [];

  private constructor(
    private readonly server: Server,
    readonly url: URL,
  ) {}

  /**
   * Starts the server. It stops when the test ends. The server does not
   * close a socket after its upgrade, thus the stop first destroys each
   * connection.
   */
  static async start(t: TestContext): Promise<SocketServer> {
    const server = createServer();
    const socketServer = new SocketServer(server, await LocalServer.listen(server));
    server.on("upgrade", (incoming: IncomingMessage, socket: Duplex, head: Buffer) => socketServer.accept(incoming, socket, head));
    t.after(async () => {
      for (const connection of socketServer.connections) connection.destroy();
      await LocalServer.close(server);
    });
    return socketServer;
  }

  /** The WebSocket address of the server. */
  get socketUrl(): URL {
    return new URL(this.url.href.replace("http:", "ws:"));
  }

  /** The text of each text message from a client, in their order. */
  get texts(): string[] {
    return this.received.map(({ text }) => text);
  }

  /** The connection with this index, from 0. Waits for the connection. */
  connection(index: number): Promise<WebSocketConnection> {
    return Poll.until(`connection ${index + 1}`, () => this.connections[index]);
  }

  private accept(incoming: IncomingMessage, socket: Duplex, head: Buffer): void {
    const connection = WebSocketConnection.accept(
      incoming,
      socket,
      head,
      (from, text) => this.received.push({ from, text, afterAccept: this.connections.includes(from) }),
      (closed) => this.closedConnections.push(closed),
    );
    if (connection !== undefined) this.connections.push(connection);
  }
}

test("accepts a WebSocket of version 13, and gives the text of each message of the client", async (t) => {
  const server = await SocketServer.start(t);
  const client = await WebSocketClient.open(server.socketUrl);
  t.after(() => client.close());

  client.send("hello");
  client.send("Zwölf € 😀");

  await Poll.until("two messages", () => (server.texts.length === 2 ? true : undefined));
  assert.deepEqual(server.texts, ["hello", "Zwölf € 😀"]);
  const connection = await server.connection(0);
  assert.ok(server.received.every(({ from, afterAccept }) => from === connection && afterAccept));
  assert.equal(connection.open, true);
});

test("reads the first data of a connection only after accept() has returned, also a message in the TCP write of the upgrade request", async (t) => {
  const server = await SocketServer.start(t);
  const client = await RawWebSocketClient.open(server.socketUrl, { firstTexts: ["sent with the upgrade request"] });
  t.after(() => client.destroy());

  const message = await Poll.until("message from the first write", () => server.received[0]);

  assert.equal(message.text, "sent with the upgrade request");
  assert.equal(message.from, await server.connection(0));
  assert.equal(message.afterAccept, true, "onText got the message before accept() returned the connection");
});

test("sends text and binary messages to the client, also messages with a length of 2 and 8 bytes in the frame header", async (t) => {
  const server = await SocketServer.start(t);
  const client = await WebSocketClient.open(server.socketUrl);
  t.after(() => client.close());
  const connection = await server.connection(0);
  const texts = ["short", "é".repeat(200), "x".repeat(70_000)];

  for (const text of texts) connection.sendText(text);
  connection.sendBinary(new Uint8Array([0, 1, 254, 255]));

  await client.text(texts.length - 1);
  assert.deepEqual(client.texts, texts);
  await Poll.until("a binary message", () => client.binaries[0]);
  assert.deepEqual(client.binaries, [new Uint8Array([0, 1, 254, 255])]);
});

test("answers the close frame of the client with a close frame with the same code, and then closes", async (t) => {
  const server = await SocketServer.start(t);
  const client = await WebSocketClient.open(server.socketUrl);
  const connection = await server.connection(0);

  client.close(4000);

  assert.equal((await client.closed).code, 4000);
  await Poll.until("the end of the connection", () => (connection.open ? undefined : true));
  connection.sendText("after the close");
});

test("destroy() closes the connection at once, with no close frame", async (t) => {
  const server = await SocketServer.start(t);
  const client = await WebSocketClient.open(server.socketUrl);
  const connection = await server.connection(0);

  connection.destroy();

  // 1006: the connection closed with no close frame (RFC 6455, section 7.4.1).
  assert.equal((await client.closed).code, 1006);
  assert.equal(connection.open, false);
});

test("refuses a request that is not a WebSocket request of version 13, with HTTP 400", async (t) => {
  const server = await SocketServer.start(t);
  const upgrade = request(server.url, {
    headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", "sec-websocket-version": "8" },
  });
  upgrade.end();

  const [response] = (await once(upgrade, "response")) as [IncomingMessage];
  response.resume();

  assert.equal(response.statusCode, 400);
  assert.deepEqual(server.connections, []);
});

test("close() sends a close frame with the status code, and then closes the connection", async (t) => {
  const server = await SocketServer.start(t);
  const client = await WebSocketClient.open(server.socketUrl);
  const connection = await server.connection(0);

  connection.close(1008);
  connection.sendText("after the close");

  assert.deepEqual(await client.closed, { code: 1008, reason: "" });
  await Poll.until("the end of the connection", () => (connection.open ? undefined : true));
  assert.deepEqual(client.texts, []);
});

test("gives each connection to onClose once, when it closes: after the close of the client, after close() and after destroy()", async (t) => {
  const server = await SocketServer.start(t);
  const clients = await Promise.all([1, 2, 3].map(() => WebSocketClient.open(server.socketUrl)));
  const connections = await Promise.all([0, 1, 2].map((index) => server.connection(index)));
  const [byClient, byClose, byDestroy] = connections;
  assert.ok(byClient !== undefined && byClose !== undefined && byDestroy !== undefined);
  assert.deepEqual(server.closedConnections, []);

  clients[0]?.close(1000);
  await Poll.until("the close of the first connection", () => server.closedConnections[0]);
  byClose.close(1001);
  await Poll.until("the close of the second connection", () => server.closedConnections[1]);
  byDestroy.destroy();
  await Poll.until("the close of the third connection", () => server.closedConnections[2]);

  assert.deepEqual(server.closedConnections, [byClient, byClose, byDestroy]);
  await Promise.all(clients.map((client) => client.closed));
  // A second close or destroy does not call onClose again.
  byClose.close(1001);
  byDestroy.destroy();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(server.closedConnections.length, 3);
});
