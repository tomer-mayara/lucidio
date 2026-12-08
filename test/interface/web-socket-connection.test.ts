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
 * It keeps each connection and each message from the clients. It also keeps
 * the bytes that the clients send after the upgrade, as they come on the TCP
 * connection.
 */
class SocketServer {
  /** Each text message from a client, in their order. */
  readonly received: ReceivedText[] = [];
  /** Each connection that the server accepted, in their order. */
  readonly connections: WebSocketConnection[] = [];
  /** Each connection that closed, in the order of the close. */
  readonly closedConnections: WebSocketConnection[] = [];
  /** The server calls this function with each connection, immediately after `accept()` gives it. */
  afterAccept: (connection: WebSocketConnection) => void = () => undefined;
  /** The bytes from the clients after the upgrade, in their order. */
  private readonly bytes: Buffer[] = [];

  private constructor(
    private readonly server: Server,
    readonly url: URL,
    /** The limit of the size of a message that the server gives to each connection. Undefined: the server gives none. */
    private readonly maxMessageBytes: number | undefined,
  ) {}

  /**
   * Starts the server. It stops when the test ends. The server does not
   * close a socket after its upgrade, thus the stop first destroys each
   * connection.
   */
  static async start(t: TestContext, maxMessageBytes?: number): Promise<SocketServer> {
    const server = createServer();
    const socketServer = new SocketServer(server, await LocalServer.listen(server), maxMessageBytes);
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

  /** The first `count` bytes from the clients after the upgrade. Waits for them. */
  bytesFromClients(count: number): Promise<Buffer> {
    return Poll.until(`${count} bytes from the clients`, () => {
      const bytes = Buffer.concat(this.bytes);
      return bytes.length >= count ? bytes.subarray(0, count) : undefined;
    });
  }

  private accept(incoming: IncomingMessage, socket: Duplex, head: Buffer): void {
    const connection = WebSocketConnection.accept(
      incoming,
      socket,
      head,
      (from, text) => this.received.push({ from, text, afterAccept: this.connections.includes(from) }),
      (closed) => this.closedConnections.push(closed),
      this.maxMessageBytes,
    );
    if (connection === undefined) return;
    this.connections.push(connection);
    this.afterAccept(connection);
    // The connection reads the data after accept() returns. This listener also gets each chunk.
    this.bytes.push(head);
    socket.on("data", (data: Buffer) => this.bytes.push(data));
  }
}

/** The status code of a close frame for a message that is too big to process (RFC 6455, section 7.4.1). */
const tooBig = 1009;
/** The status code of a close frame for an error of the protocol (RFC 6455, section 7.4.1). */
const protocolError = 1002;
/** The opcodes of the frames that the tests send (RFC 6455, section 5.2). The opcodes 0x3 and 0xB are reserved. */
const opcode = { continuation: 0x0, text: 0x1, reservedData: 0x3, ping: 0x9, reservedControl: 0xb } as const;

/** Opens a raw WebSocket client to the server, which can send after the close frame of the server. It closes when the test ends. */
async function openRawClient(t: TestContext, server: SocketServer): Promise<RawWebSocketClient> {
  const client = await RawWebSocketClient.open(server.socketUrl, { allowHalfOpen: true });
  t.after(() => client.destroy());
  return client;
}

/** A server, a WebSocket client of the runtime, and the connection of that client on the server. */
interface RuntimeClient {
  readonly server: SocketServer;
  readonly client: WebSocketClient;
  readonly connection: WebSocketConnection;
}

/** Starts a server, and opens a WebSocket client of the runtime to it. The client closes when the test ends. */
async function openRuntimeClient(t: TestContext): Promise<RuntimeClient> {
  const server = await SocketServer.start(t);
  const client = await WebSocketClient.open(server.socketUrl);
  t.after(() => client.close());
  return { server, client, connection: await server.connection(0) };
}

/**
 * Sends a short text after the close of the server, from a client that keeps
 * its side open, and waits 50 ms. A server that still reads the messages
 * gets the text then.
 */
async function sendAfterClose(client: RawWebSocketClient): Promise<void> {
  client.sendText("after the close");
  await new Promise((resolve) => setTimeout(resolve, 50));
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
  const { client, connection } = await openRuntimeClient(t);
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

test("after the close frame of the client, reads no frame, and closes the TCP connection at once, also when the client keeps its side open", async (t) => {
  const server = await SocketServer.start(t);
  const client = await openRawClient(t, server);
  const connection = await server.connection(0);

  client.sendClose(4000);
  client.sendText("after the close frame of the client");

  assert.equal(await client.closeCode(), 4000);
  // Less than the 1 second of the timer: the connection closes when its close frame has gone, and does not wait for the client.
  assert.equal(await Poll.until("the close of the connection", () => server.closedConnections[0], 500), connection);
  assert.equal(connection.open, false);
  assert.deepEqual(server.texts, []);
});

test("after close(), reads the messages of the client until its close frame, and then closes the TCP connection at once", async (t) => {
  const server = await SocketServer.start(t);
  const client = await openRawClient(t, server);
  const connection = await server.connection(0);

  connection.close(1001);
  assert.equal(await client.closeCode(), 1001);
  client.sendText("before the close frame of the client");
  client.sendClose(1001);

  // Less than the 1 second of the timer after close().
  assert.equal(await Poll.until("the close of the connection", () => server.closedConnections[0], 500), connection);
  assert.deepEqual(server.texts, ["before the close frame of the client"]);
});

test("closes the TCP connection at once when the client closes its side with no close frame", async (t) => {
  const server = await SocketServer.start(t);
  const client = await openRawClient(t, server);
  const connection = await server.connection(0);

  client.halfClose();

  assert.equal(await Poll.until("the close of the connection", () => server.closedConnections[0], 500), connection);
  assert.equal(connection.open, false);
});

test("pongDue becomes false at each data of the client after ping(), also a text message", async (t) => {
  const server = await SocketServer.start(t);
  const client = await openRawClient(t, server);
  const connection = await server.connection(0);

  connection.ping();
  client.sendText("a reply that came before the pong");

  await Poll.until("the text message", () => server.received[0]);
  assert.deepEqual([connection.pongDue, connection.answersPings], [false, false]);
});

test("pongDue stays true after a ping() immediately after accept(), when the client sends no data: the empty first data of the connection is not an answer", async (t) => {
  const server = await SocketServer.start(t);
  server.afterAccept = (connection) => connection.ping();
  const client = await openRawClient(t, server);
  const connection = await server.connection(0);

  // The raw client sends no data after the upgrade request. Thus the first data of the connection is empty.
  await Poll.until("the ping on the raw client", () => (client.pings === 1 ? true : undefined));

  assert.deepEqual([connection.answersPings, connection.pongDue], [false, true]);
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

test("ping() sends a ping frame, and the WebSocket client of the runtime answers with a pong", async (t) => {
  const { server, connection } = await openRuntimeClient(t);

  connection.ping();

  // A pong is the last frame of its message with the opcode 0xA. The client masks it, and the payload of the ping was empty (RFC 6455, section 5.5.3).
  assert.deepEqual([...(await server.bytesFromClients(2))], [0x8a, 0x80]);
  assert.deepEqual(server.texts, []);
  assert.equal(connection.open, true);
});

test("pongDue is true after ping() until the pong of the client, and answersPings is true after the first pong", async (t) => {
  const { server, connection } = await openRuntimeClient(t);
  const silentClient = await openRawClient(t, server);
  const silent = await server.connection(1);
  assert.deepEqual([connection.answersPings, connection.pongDue, silent.answersPings, silent.pongDue], [false, false, false, false]);

  connection.ping();
  silent.ping();

  assert.deepEqual([connection.pongDue, silent.pongDue], [true, true]);
  await Poll.until("the pong of the WebSocket client of the runtime", () => (connection.pongDue ? undefined : true));
  assert.equal(connection.answersPings, true);
  connection.ping();
  assert.deepEqual([connection.answersPings, connection.pongDue], [true, true]);
  await Poll.until("the second pong", () => (connection.pongDue ? undefined : true));
  // The raw client got the ping, and does not answer it.
  await Poll.until("the ping on the raw client", () => (silentClient.pings === 1 ? true : undefined));
  assert.deepEqual([silent.answersPings, silent.pongDue], [false, true]);
});

test("gives a message of the limit, and closes with the code 1009 at a longer message, which onText does not get", async (t) => {
  const server = await SocketServer.start(t, 1000);
  const client = await WebSocketClient.open(server.socketUrl);

  client.send("a".repeat(1000));
  client.send("b".repeat(1001));

  assert.equal((await client.closed).code, tooBig);
  assert.deepEqual(server.texts, ["a".repeat(1000)]);
  await Poll.until("the close of the connection", () => server.closedConnections[0]);
});

test("closes with the code 1009 when the header of a frame gives a longer payload than the limit, before the payload comes, and then reads no message", async (t) => {
  const server = await SocketServer.start(t, 1000);
  const client = await openRawClient(t, server);

  client.sendHeader(2 ** 40);

  assert.equal(await client.closeCode(), tooBig);
  await sendAfterClose(client);
  assert.deepEqual(server.texts, []);
});

test("joins the parts of a message, and closes with the code 1009 when the parts become longer than the limit", async (t) => {
  const server = await SocketServer.start(t, 100);
  const client = await openRawClient(t, server);

  client.sendParts(["a".repeat(40), "b".repeat(30), "c".repeat(30)]);
  await Poll.until("the message in parts", () => server.received[0]);
  client.sendParts(["d".repeat(60), "e".repeat(41)]);

  assert.equal(await client.closeCode(), tooBig);
  await sendAfterClose(client);
  assert.deepEqual(server.texts, [`${"a".repeat(40)}${"b".repeat(30)}${"c".repeat(30)}`]);
});

test("closes with the code 1002 at a frame that breaks RFC 6455, before the payload of a long control frame comes, and then reads no message", async (t) => {
  const server = await SocketServer.start(t);
  const brokenFrames: Readonly<Record<string, (client: RawWebSocketClient) => void>> = {
    "a data frame with a reserved opcode": (client) => client.sendFrame(opcode.reservedData, "x"),
    "a control frame with a reserved opcode": (client) => client.sendFrame(opcode.reservedControl, "x"),
    "a ping that is not the last frame": (client) => client.sendFrame(opcode.ping, "x", false),
    "the header of a ping with a payload of 126 bytes": (client) => client.sendHeader(126, opcode.ping),
    "a frame with the opcode 0 when no message is open": (client) => client.sendFrame(opcode.continuation, "x"),
    "a text frame while a message is open": (client) => {
      client.sendFrame(opcode.text, "a", false);
      client.sendFrame(opcode.text, "b");
    },
  };

  for (const [frame, send] of Object.entries(brokenFrames)) {
    const client = await openRawClient(t, server);
    send(client);
    assert.equal(await client.closeCode(), protocolError, `The server did not close with the code 1002 at ${frame}`);
    await sendAfterClose(client);
  }

  assert.deepEqual(server.texts, []);
});

test("gives a message in 1024 frames, and closes with the code 1009 when a message has more frames, also frames with no payload", async (t) => {
  const server = await SocketServer.start(t);
  const client = await openRawClient(t, server);

  client.sendParts(Array.from({ length: 1024 }, () => "p"));
  await Poll.until("the message in 1024 frames", () => server.received[0]);
  // A message in 1025 frames with no payload. No frame is the last frame of the message.
  client.sendFrame(opcode.text, "", false);
  for (let frame = 2; frame <= 1025; frame += 1) client.sendFrame(opcode.continuation, "", false);

  assert.equal(await client.closeCode(), tooBig);
  await sendAfterClose(client);
  assert.deepEqual(server.texts, ["p".repeat(1024)]);
});

test("destroys the connection about 1 second after a close frame of the server when the client sends no close frame and keeps its side open: after a close with the code 1009 or 1002, and after close()", async (t) => {
  const server = await SocketServer.start(t, 1000);
  const tooBigClient = await openRawClient(t, server);
  const brokenClient = await openRawClient(t, server);
  const closedClient = await openRawClient(t, server);
  const failed = [await server.connection(0), await server.connection(1)];
  const closed = await server.connection(2);
  const start = performance.now();

  tooBigClient.sendHeader(1001);
  brokenClient.sendFrame(opcode.reservedControl, "x");
  closed.close(1000);
  const clients = [tooBigClient, brokenClient, closedClient];
  assert.deepEqual(await Promise.all(clients.map((client) => client.closeCode())), [tooBig, protocolError, 1000]);
  await Promise.all(clients.map((client) => client.ended));
  assert.deepEqual(server.closedConnections, [], "The server did not wait for the clients to close");

  await Poll.until("end of the three connections", () => (server.closedConnections.length >= 3 ? true : undefined), 3000);
  assert.ok(performance.now() - start >= 900, "The server did not wait about 1 second");
  assert.deepEqual(new Set(server.closedConnections), new Set([...failed, closed]));
});

test("has a limit of 16 MiB when the server gives none: it gives a message of 3 MiB, and closes with the code 1009 at a longer frame header", async (t) => {
  const server = await SocketServer.start(t);
  const client = await openRawClient(t, server);
  const message = "m".repeat(3 * 1024 * 1024);

  client.sendText(message);
  await Poll.until("the message of 3 MiB", () => server.received[0]);
  client.sendHeader(16 * 1024 * 1024 + 1);

  assert.equal(await client.closeCode(), tooBig);
  assert.equal(server.texts[0]?.length, message.length);
});
