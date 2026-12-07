import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import { test, type TestContext } from "node:test";
import { LinkKey } from "../../src/test-relay/link/link-key.ts";
import { LinkMessages } from "../../src/test-relay/link/link-messages.ts";
import { TestRelay } from "../../src/test-relay/relay/test-relay.ts";
import { Poll } from "../fixtures/poll.ts";
import { RawWebSocketClient, type RawClientOptions } from "../fixtures/raw-web-socket-client.ts";
import { FakeLaptop } from "../fixtures/test-relay/fake-laptop.ts";
import { WebSocketClient } from "../fixtures/web-socket-client.ts";

// The relay with a local HTTP client and a link (plan of Phase 0 task 6, rules 1 and 2). All values here are fake.

const linkKey = "test-link-key-for-the-relay-0123456789";
/** A time in UTC with milliseconds. */
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const toolsList = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
/** The body of the answer HTTP 503 (plan, rule 3). */
const notConnected = { jsonrpc: "2.0", id: null, error: { code: -32000, message: "The laptop is not connected." } };

/** Starts a relay on 127.0.0.1, on a free port. It stops when the test ends. */
async function startRelay(t: TestContext, keyLimitMs?: number): Promise<TestRelay> {
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey: LinkKey.from(linkKey), ...(keyLimitMs === undefined ? {} : { keyLimitMs }) });
  t.after(() => relay.close());
  return relay;
}

/** Links a fake laptop part with the correct key. Its link closes when the test ends. */
async function linkLaptop(t: TestContext, relay: TestRelay): Promise<FakeLaptop> {
  const laptop = await FakeLaptop.link(relay.address, linkKey);
  t.after(() => laptop.close());
  return laptop;
}

/** Opens a raw WebSocket to the link of the relay. It closes when the test ends. */
async function openRawLink(t: TestContext, relay: TestRelay, options?: RawClientOptions): Promise<RawWebSocketClient> {
  const client = await RawWebSocketClient.open(new URL(LinkMessages.path, relay.address), options);
  t.after(() => client.destroy());
  return client;
}

/** Sends a POST of a JSON-RPC message to `/mcp` on the relay. */
function post(relay: TestRelay, body = toolsList, path = "/mcp"): Promise<Response> {
  return fetch(new URL(path, relay.address), { method: "POST", headers: { "content-type": "application/json" }, body });
}

/** Sends a POST that the laptop answers with HTTP 200. Gives the status that the HTTP client gets. */
async function answeredStatus(relay: TestRelay, laptop: FakeLaptop): Promise<number> {
  const responding = post(relay);
  const { id } = await laptop.request(0);
  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body: "{}" });
  return (await responding).status;
}

test("listens on the address of its settings, and gives the address with the port", async (t) => {
  const relay = await startRelay(t);

  assert.equal(relay.address.hostname, "127.0.0.1");
  assert.match(relay.address.port, /^\d+$/);
  assert.equal(relay.address.pathname, "/");
});

test("answers HTTP 503 and a JSON-RPC error when no laptop is linked", async (t) => {
  const relay = await startRelay(t);

  const response = await post(relay);

  assert.equal(response.status, 503);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.deepEqual(await response.json(), notConnected);
});

test("answers HTTP 503 at once when no laptop is linked, before the whole body has come, and closes the connection", async (t) => {
  const relay = await startRelay(t);
  const sending = httpRequest(new URL("/mcp", relay.address), { method: "POST", headers: { "content-type": "application/json", "content-length": "1000" } });
  // The relay closes the connection before the request is complete. Then the client can give an error. This test does not examine that error.
  sending.on("error", () => undefined);
  t.after(() => sending.destroy());

  // The body is shorter than its content-length, and the request does not end.
  sending.write(toolsList);
  const [response] = (await once(sending, "response", { signal: AbortSignal.timeout(1000) })) as [IncomingMessage];

  assert.equal(response.statusCode, 503);
  assert.equal(response.headers.connection, "close");
  assert.deepEqual(JSON.parse(await text(response)), notConnected);
});

test("accepts a link whose first message has the correct key, and tells the laptop", async (t) => {
  const relay = await startRelay(t);

  const laptop = await linkLaptop(t, relay);

  assert.deepEqual(laptop.messages, [{ type: "linked" }]);
});

test("accepts a link whose hello with the correct key is in the TCP write of the upgrade request", async (t) => {
  const relay = await startRelay(t);

  const laptop = await openRawLink(t, relay, { firstTexts: [LinkMessagesFor.hello(linkKey)] });

  assert.equal(await laptop.text(0), LinkMessages.text({ type: "linked" }));
});

test("closes a link with a wrong key, or with another first message, with the code 1008, and sends no request on it", async (t) => {
  const relay = await startRelay(t);
  const firstMessages = [
    LinkMessagesFor.hello(`${linkKey.slice(0, -1)}X`),
    LinkMessagesFor.hello(linkKey.slice(0, -1)),
    LinkMessagesFor.hello(`${linkKey}0`),
    LinkMessagesFor.hello(""),
    '{"type":"reply","id":1,"status":200,"body":""}',
    "not a message",
  ];

  for (const first of firstMessages) {
    const laptop = await FakeLaptop.open(relay.address);
    laptop.send(first);
    assert.equal((await laptop.closed).code, 1008, `The relay did not refuse the first message ${first}`);
    assert.deepEqual(laptop.texts, [], `The relay sent a message on the refused link of ${first}`);
  }
  assert.equal((await post(relay)).status, 503);
});

test("closes a link that gives no key in the time limit with the code 1008", async (t) => {
  const relay = await startRelay(t, 50);

  const laptop = await FakeLaptop.open(relay.address);

  assert.equal((await laptop.closed).code, 1008);
  assert.deepEqual(laptop.texts, []);
});

test("refuses a link whose first message has a wrong key, also when its next message has the correct key, and keeps the laptop linked", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);
  const refused = await FakeLaptop.open(relay.address);

  refused.send(LinkMessagesFor.hello(`${linkKey}0`));
  refused.send(LinkMessagesFor.hello(linkKey));

  assert.equal((await refused.closed).code, 1008);
  assert.deepEqual(refused.texts, []);
  assert.equal(await answeredStatus(relay, laptop), 200);
});

test("ignores a hello with the correct key that comes after the time limit, and keeps the laptop linked", async (t) => {
  const relay = await startRelay(t, 50);
  const laptop = await linkLaptop(t, relay);
  // The WebSocket of the runtime sends nothing after the close frame of the server. This client does.
  const late = await openRawLink(t, relay, { allowHalfOpen: true });
  assert.equal(await late.closeCode(), 1008);

  late.sendText(LinkMessagesFor.hello(linkKey));

  assert.equal(await answeredStatus(relay, laptop), 200);
  assert.deepEqual(late.texts, []);
});

test("destroys a refused link a short time after the close frame, when the client does not close its side", async (t) => {
  const relay = await startRelay(t);
  const refused = await openRawLink(t, relay, { allowHalfOpen: true });
  refused.sendText(LinkMessagesFor.hello(`${linkKey}0`));
  assert.equal(await refused.closeCode(), 1008);
  await refused.ended;

  // The client keeps its side open and sends again. After the relay destroys the link, a write gets a reset.
  await Poll.until("reset of the refused link", () => {
    refused.sendText("{}");
    return refused.connected ? undefined : true;
  });

  assert.deepEqual(refused.texts, []);
});

test("keeps a link that gave the correct key in the time limit, after the limit", async (t) => {
  const relay = await startRelay(t, 50);
  const laptop = await linkLaptop(t, relay);

  await new Promise((resolve) => setTimeout(resolve, 200));

  assert.equal(await answeredStatus(relay, laptop), 200);
});

test("replaces the old link with a new link that gives the correct key: the old link closes, and the new link gets the requests", async (t) => {
  const relay = await startRelay(t);
  const old = await linkLaptop(t, relay);

  const laptop = await linkLaptop(t, relay);

  assert.equal((await old.closed).code, 1000);
  assert.equal(await answeredStatus(relay, laptop), 200);
  assert.deepEqual(old.messages, [{ type: "linked" }]);
});

test("sends each request to the laptop with its number, method, path with no query, header names in lower case and body, and no header value", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);
  const headers = { "Content-Type": "application/json", Authorization: "Bearer test-bearer-token-value", "X-Test-Header": "test-header-value" };

  const responding = fetch(new URL("/mcp?session=test-query-value", relay.address), { method: "POST", headers, body: toolsList });
  const request = await laptop.request(0);
  laptop.send({ type: "reply", id: request.id, status: 202, body: "" });
  assert.equal((await responding).status, 202);

  assert.equal(request.id, 1);
  assert.equal(request.httpMethod, "POST");
  assert.equal(request.path, "/mcp");
  assert.equal(request.body, toolsList);
  for (const name of ["content-type", "authorization", "x-test-header", "host"]) assert.ok(request.headerNames.includes(name), `No header name ${name}`);
  for (const value of ["test-bearer-token-value", "test-header-value", "test-query-value", "Bearer", "127.0.0.1"]) {
    assert.ok(!laptop.texts.join("\n").includes(value), `The link has the value ${value}`);
  }
});

test("returns the status, the media type and the body of the reply of the laptop, and then sends its times to the laptop", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);
  const responding = post(relay);
  const { id } = await laptop.request(0);
  const body = '{"jsonrpc":"2.0","id":1,"result":{"tools":[]},"note":"Zwölf €"}';

  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body });
  const response = await responding;

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.equal(await response.text(), body);
  const timing = await laptop.timing(id);
  assert.match(timing.relayIn, utcTime);
  assert.match(timing.relayOut, utcTime);
  assert.ok(Date.parse(timing.relayIn) <= Date.parse(timing.relayOut));
  assert.ok(timing.relayMs >= 0);
});

test("relays each method and each path, and a reply with no body and no media type", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);
  const sent = [
    ["GET", "/mcp"],
    ["DELETE", "/mcp"],
    ["PUT", "/other/path"],
    ["POST", "/.well-known/oauth-protected-resource"],
  ] as const;

  for (const [index, [method, path]] of sent.entries()) {
    const responding = fetch(new URL(path, relay.address), { method, ...(method === "GET" ? {} : { body: "" }) });
    const request = await laptop.request(index);
    assert.deepEqual([request.id, request.httpMethod, request.path, request.body], [index + 1, method, path, ""]);
    laptop.send({ type: "reply", id: request.id, status: 202, body: "" });
    const response = await responding;
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("content-type"), null);
    assert.equal(await response.text(), "");
  }
});

test("answers a request to /link with no upgrade with HTTP 426, and refuses a WebSocket to another path", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);

  assert.equal((await fetch(new URL("/link", relay.address))).status, 426);
  const other = new URL("/mcp", relay.address);
  other.protocol = "ws:";
  await assert.rejects(WebSocketClient.open(other));
  assert.deepEqual(laptop.messages, [{ type: "linked" }]);
});

test("ignores a reply to a request that it did not send, and a second reply to a request", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);
  const responding = post(relay);
  const { id } = await laptop.request(0);

  laptop.send({ type: "reply", id: id + 1, status: 500, body: "not this one" });
  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body: "{}" });
  laptop.send({ type: "reply", id, status: 500, body: "a second reply" });

  const response = await responding;
  assert.deepEqual([response.status, await response.text()], [200, "{}"]);
});

test("answers HTTP 503 to the open requests of a link that closes, and to each later request", async (t) => {
  const relay = await startRelay(t);
  const laptop = await linkLaptop(t, relay);
  const responding = post(relay);
  await laptop.request(0);

  laptop.close();

  assert.equal((await responding).status, 503);
  assert.equal((await post(relay)).status, 503);
});

test("close() answers HTTP 503 to each request that waits for a reply, closes the links and stops the relay", async () => {
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey: LinkKey.from(linkKey) });
  const laptop = await FakeLaptop.link(relay.address, linkKey);
  const responding = post(relay);
  await laptop.request(0);

  await relay.close();

  const response = await responding;
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), notConnected);
  await laptop.closed;
  await assert.rejects(post(relay));
});

/** The texts of first messages of a laptop part. */
class LinkMessagesFor {
  static hello(key: string): string {
    return JSON.stringify({ type: "hello", key });
  }
}
