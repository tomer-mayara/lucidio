import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest, type ClientRequest, type IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import { test, type TestContext } from "node:test";
import { LinkKey } from "../../src/test-relay/link/link-key.ts";
import { LinkMessages } from "../../src/test-relay/link/link-messages.ts";
import { TestRelay, type RelayOptions } from "../../src/test-relay/relay/test-relay.ts";
import { Poll } from "../fixtures/poll.ts";
import { RawWebSocketClient, type RawClientOptions } from "../fixtures/raw-web-socket-client.ts";
import { EarlyTimerClock } from "../fixtures/test-relay/early-timer-clock.ts";
import { FakeLaptop } from "../fixtures/test-relay/fake-laptop.ts";
import { RecordingConsole } from "../fixtures/test-relay/recording-console.ts";
import { WebSocketClient } from "../fixtures/web-socket-client.ts";

// The relay with a local HTTP client and a link (plan of Phase 0 task 6, rules 1 to 4, and item 4). All values here are fake.

const linkKey = "test-link-key-for-the-relay-0123456789";
/** A time in UTC with milliseconds. */
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const toolsList = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
/** The body of the answer HTTP 503 (plan, rule 3). */
const notConnected = { jsonrpc: "2.0", id: null, error: { code: -32000, message: "The laptop is not connected." } };
/** The largest message from a laptop part, in bytes: 4 MiB (plan, item 4). */
const linkMessageBytes = 4 * 1024 * 1024;

/** The limits of a relay in a test, and the console that keeps its lines. Each limit that the test does not give has its default. */
type TestRelayOptions = Partial<Pick<RelayOptions, "keyLimitMs" | "replyLimitMs" | "bodyLimitBytes" | "pingIntervalMs" | "console" | "clock">>;

/** Starts a relay on 127.0.0.1, on a free port. It stops when the test ends. */
async function startRelay(t: TestContext, options: TestRelayOptions = {}): Promise<TestRelay> {
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey: LinkKey.from(linkKey), console: new RecordingConsole(), ...options });
  t.after(() => relay.close());
  return relay;
}

/** The JSON-RPC error of the relay with this message, in the form of the answer HTTP 503 (plan, rule 3). */
function relayError(message: string): object {
  return { jsonrpc: "2.0", id: null, error: { code: -32000, message } };
}

/** A request line of the console of the relay (plan, rule 4). */
interface RequestLine {
  readonly time: string;
  readonly number: number;
  readonly method: string;
  readonly path: string;
  readonly status: string;
  readonly ms: number;
}

/** The form of a request line: `<time> request <number> <method> <path> <status> <ms> ms`. */
const requestLineForm = /^(\S+) request (\d+) (\S+) (\S+) (\S+) (\d+\.\d{3}) ms$/;

/** The request lines of the console. Waits until it has `count` request lines. Fails when a line that names a request does not have the form. */
function requestLines(relayConsole: RecordingConsole, count: number): Promise<readonly RequestLine[]> {
  return Poll.until(`${count} request lines in the console of the relay`, () => {
    const lines = relayConsole.lines.filter((line) => line.includes(" request "));
    if (lines.length < count) return undefined;
    return lines.map((line) => {
      const [, time = "", number = "", method = "", path = "", status = "", ms = ""] = requestLineForm.exec(line) ?? [];
      assert.match(time, utcTime, `The console line "${line}" does not have the form of a request line`);
      return { time, number: Number(number), method, path, status, ms: Number(ms) };
    });
  });
}

/** The number and the event of each link line of the console, for example `[1, "accepted"]`. */
function linkEvents(relayConsole: RecordingConsole): (string | number)[][] {
  return relayConsole.lines.flatMap((line) => {
    const [, time = "", number = "", event = ""] = /^(\S+) link (\d+) (\w+)$/.exec(line) ?? [];
    return utcTime.test(time) ? [[Number(number), event]] : [];
  });
}

/** Waits until the console has these link events, in this order, and no other link event. `timeout` is in ms: see `Poll.until()`. */
function waitForLinkEvents(relayConsole: RecordingConsole, expected: (string | number)[][], timeout?: number): Promise<true> {
  return Poll.until(
    `the link events ${JSON.stringify(expected)} in the console of the relay`,
    () => (JSON.stringify(linkEvents(relayConsole)) === JSON.stringify(expected) ? true : undefined),
    timeout,
  );
}

/** Waits until the relay closes link 1, its only link, in `timeout` ms. Then checks that a new request gets HTTP 503 (plan, rule 3). */
async function expectLinkClosed(relay: TestRelay, relayConsole: RecordingConsole, timeout?: number): Promise<void> {
  await waitForLinkEvents(
    relayConsole,
    [
      [1, "accepted"],
      [1, "closed"],
    ],
    timeout,
  );
  const response = await post(relay);
  assert.deepEqual([response.status, await response.json()], [503, notConnected]);
}

/** Sends a POST to `/mcp` with node:http. The client can write the body in parts, and the relay can answer before the body is complete. */
function startPost(t: TestContext, relay: TestRelay, headers: Readonly<Record<string, string>> = {}): ClientRequest {
  const sending = httpRequest(new URL("/mcp", relay.address), { method: "POST", headers: { "content-type": "application/json", ...headers } });
  // The relay can close the connection before the request is complete. Then the client can give an error. The tests do not examine that error.
  sending.on("error", () => undefined);
  t.after(() => sending.destroy());
  return sending;
}

/** The status and the JSON body of the answer to a request of node:http. Waits for no more than 2 seconds. */
async function answerOf(sending: ClientRequest): Promise<{ readonly status: number | undefined; readonly headers: IncomingMessage["headers"]; readonly body: unknown }> {
  const [response] = (await once(sending, "response", { signal: AbortSignal.timeout(2000) })) as [IncomingMessage];
  return { status: response.statusCode, headers: response.headers, body: JSON.parse(await text(response)) };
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

/** A relay with a linked fake laptop part, and a POST that waits for the reply of the laptop. */
interface WaitingPost {
  readonly relay: TestRelay;
  readonly laptop: FakeLaptop;
  /** The answer that the HTTP client gets. */
  readonly responding: Promise<Response>;
  /** The number that the relay gave to the request. */
  readonly id: number;
}

/** Starts a relay, links a fake laptop part, and sends a POST to `/mcp`. Resolves when the laptop has the request. */
async function startWaitingPost(t: TestContext, options: TestRelayOptions = {}): Promise<WaitingPost> {
  const relay = await startRelay(t, options);
  const laptop = await linkLaptop(t, relay);
  const responding = post(relay);
  const { id } = await laptop.request(0);
  return { relay, laptop, responding, id };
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

test("answers HTTP 503 and a JSON-RPC error when no laptop is linked, and writes the status 503 to the console", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { console: relayConsole });

  const response = await post(relay);

  assert.equal(response.status, 503);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.deepEqual(await response.json(), notConnected);
  const [line] = await requestLines(relayConsole, 1);
  assert.deepEqual([line?.number, line?.method, line?.path, line?.status], [1, "POST", "/mcp", "503"]);
});

test("answers HTTP 503 at once when no laptop is linked, before the whole body has come, and closes the connection", async (t) => {
  const relay = await startRelay(t);
  const sending = startPost(t, relay, { "content-length": "1000" });

  // The body is shorter than its content-length, and the request does not end.
  sending.write(toolsList);
  const { status, headers, body } = await answerOf(sending);

  assert.equal(status, 503);
  assert.equal(headers.connection, "close");
  assert.deepEqual(body, notConnected);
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
  const relay = await startRelay(t, { keyLimitMs: 50 });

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
  const relay = await startRelay(t, { keyLimitMs: 50 });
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
  const relay = await startRelay(t, { keyLimitMs: 50 });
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
  const { laptop, responding, id } = await startWaitingPost(t);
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

test("answers a request to /link with no upgrade with HTTP 426, and refuses a WebSocket to another path, with a console line for each", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { console: relayConsole });
  const laptop = await linkLaptop(t, relay);

  assert.equal((await fetch(new URL("/link", relay.address))).status, 426);
  const other = new URL("/mcp", relay.address);
  other.protocol = "ws:";
  await assert.rejects(WebSocketClient.open(other));
  assert.deepEqual(laptop.messages, [{ type: "linked" }]);
  const lines = await requestLines(relayConsole, 2);
  assert.deepEqual(
    lines.map(({ number, method, path, status }) => [number, method, path, status]),
    [
      [1, "GET", "/link", "426"],
      [2, "GET", "/mcp", "404"],
    ],
  );
});

test("ignores a reply to a request that it did not send, and a second reply to a request", async (t) => {
  const { laptop, responding, id } = await startWaitingPost(t);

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
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey: LinkKey.from(linkKey), console: new RecordingConsole() });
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

test("writes a console line for each request, with its number, method, class of the path, status and duration, and with no value of the client", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { console: relayConsole });
  const laptop = await linkLaptop(t, relay);
  const body = JSON.stringify({ jsonrpc: "2.0", id: "test-rpc-id-value", method: "tools/call", params: { name: "lookup_record", arguments: { recordId: "test-body-value" } } });
  const sent = [
    ["/mcp?session=test-query-value", "POST", body, 200],
    ["/other/test-path-value", "PUT", "", 404],
  ] as const;

  for (const [index, [path, method, sentBody, status]] of sent.entries()) {
    const responding = fetch(new URL(path, relay.address), { method, headers: { "x-test-header": "test-header-value" }, body: sentBody });
    const { id } = await laptop.request(index);
    laptop.send({ type: "reply", id, status, contentType: "application/json", body: sentBody });
    await (await responding).text();
  }

  const lines = await requestLines(relayConsole, 2);
  assert.deepEqual(
    lines.map(({ number, method, path, status }) => [number, method, path, status]),
    [
      [1, "POST", "/mcp", "200"],
      [2, "PUT", "other", "404"],
    ],
  );
  for (const { ms } of lines) assert.ok(ms >= 0);
  const privateValues = {
    "the body": "test-body-value",
    "the JSON-RPC ID": "test-rpc-id-value",
    "the header value": "test-header-value",
    "the query": "test-query-value",
    "the path": "test-path-value",
    "the address of the client": "127.0.0.1",
    "the link key": linkKey,
  };
  for (const [what, value] of Object.entries(privateValues)) assert.ok(!relayConsole.lines.join("\n").includes(value), `The console has ${what}`);
});

test("writes a console line at each event of a link: accepted, replaced, refused and closed", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { console: relayConsole });
  const first = await linkLaptop(t, relay);

  const second = await linkLaptop(t, relay);
  await waitForLinkEvents(relayConsole, [
    [1, "accepted"],
    [2, "accepted"],
    [1, "replaced"],
    [1, "closed"],
  ]);
  const refused = await FakeLaptop.open(relay.address);
  refused.send(LinkMessagesFor.hello(`${linkKey}0`));
  await refused.closed;
  second.close();

  await waitForLinkEvents(relayConsole, [
    [1, "accepted"],
    [2, "accepted"],
    [1, "replaced"],
    [1, "closed"],
    [3, "refused"],
    [2, "closed"],
  ]);
  assert.equal((await first.closed).code, 1000);
});

test("writes only the line closed for a link that closes before its first message, also for a link that closes with the code 1009, after the time limit of the key", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { keyLimitMs: 500, console: relayConsole });
  const quiet = await FakeLaptop.open(relay.address);
  quiet.close();
  await quiet.closed;
  const tooBig = await openRawLink(t, relay);
  tooBig.sendHeader(linkMessageBytes + 1);
  assert.equal(await tooBig.closeCode(), 1009);
  await waitForLinkEvents(relayConsole, [
    [1, "closed"],
    [2, "closed"],
  ]);

  // The time limit of this link ends after the time limits of the first two links.
  const waiting = await openRawLink(t, relay);
  assert.equal(await waiting.closeCode(), 1008);

  assert.deepEqual(linkEvents(relayConsole), [
    [1, "closed"],
    [2, "closed"],
    [3, "refused"],
  ]);
});

test("answers HTTP 504 with a JSON-RPC error when the laptop gives no reply in the limit, and drops a late reply", async (t) => {
  const relayConsole = new RecordingConsole();
  const { relay, laptop, responding, id } = await startWaitingPost(t, { replyLimitMs: 100, console: relayConsole });

  const response = await responding;

  assert.equal(response.status, 504);
  assert.deepEqual(await response.json(), relayError("The laptop did not answer in 0.1 seconds."));
  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body: '"late"' });
  const next = post(relay);
  const { id: nextId } = await laptop.request(1);
  laptop.send({ type: "reply", id: nextId, status: 200, contentType: "application/json", body: '"in time"' });
  assert.equal(await (await next).text(), '"in time"');
  // The relay sends the times of a request after its reply, in the order of the replies. Thus a timing of the late reply comes before this one.
  await laptop.timing(nextId);
  assert.deepEqual(
    laptop.messages.flatMap((message) => (message?.type === "timing" ? [message.id] : [])),
    [nextId],
  );
  const lines = await requestLines(relayConsole, 2);
  assert.deepEqual(
    lines.map(({ status }) => status),
    ["504", "200"],
  );
  // A timer of Node can fire early on the clock of the relay, on Linux by about 2 ms or more (see `SystemClock` in `test-relay.ts`). The relay then waits for the rest of the limit. The console measures from when the request came, before the timer started.
  assert.ok((lines[0]?.ms ?? 0) >= 100, "The console gives a shorter duration than the limit");
});

test("waits for the whole limit of the reply when its timer fires early: a reply before the limit gets to the client, and HTTP 504 comes at the limit", async (t) => {
  const relayConsole = new RecordingConsole();
  // Each timer fires 2 ms early, as a timer of Node on Linux can (see `SystemClock` in `test-relay.ts`).
  const clock = new EarlyTimerClock(2);
  const { relay, laptop, responding, id } = await startWaitingPost(t, { replyLimitMs: 100, console: relayConsole, clock });

  // The timer of the limit fires at 98 ms. The limit has not passed, thus the relay starts a timer for the rest, and the reply at 98 ms gets to the client.
  await clock.advance(98);
  assert.deepEqual(clock.waits, [1], "The relay did not start a timer for the rest of the limit");
  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body: '"in time"' });
  const inTime = await responding;
  assert.deepEqual([inTime.status, await inTime.text()], [200, '"in time"']);
  assert.deepEqual(clock.waits, [], "The relay did not stop the timer of a request that has its answer");
  await requestLines(relayConsole, 1);

  // This request comes at 98 ms. The timer of its limit fires at 196 ms, and the next timer also fires early, at 197 ms. Each time the relay waits for the rest of the limit.
  const late = post(relay);
  await laptop.request(1);
  await clock.advance(99);
  assert.deepEqual(clock.waits, [1], "The relay did not wait for the rest of the limit after the second early timer");
  // The limit passes at 198 ms.
  await clock.advance(1);
  assert.equal((await late).status, 504);
  assert.deepEqual(clock.waits, []);
  const lines = await requestLines(relayConsole, 2);
  assert.deepEqual(
    lines.map(({ status, ms }) => [status, ms]),
    [
      ["200", 98],
      ["504", 100],
    ],
  );
});

test("answers HTTP 413 with a JSON-RPC error to a body over the limit, and does not send it to the laptop", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { bodyLimitBytes: 100, console: relayConsole });
  const laptop = await linkLaptop(t, relay);
  const tooLarge = relayError("The body of the request is larger than 100 bytes.");

  // The header Content-Length gives the length of this body.
  const declared = await post(relay, "x".repeat(101));
  assert.deepEqual([declared.status, declared.headers.get("connection"), await declared.json()], [413, "close", tooLarge]);
  // This body has no length in a header. The client sends it in parts, and the relay stops when it has read more bytes than the limit.
  const sending = startPost(t, relay);
  sending.write("y".repeat(60));
  sending.end("y".repeat(60));
  const inParts = await answerOf(sending);
  assert.deepEqual([inParts.status, inParts.headers.connection, inParts.body], [413, "close", tooLarge]);

  const atTheLimit = "z".repeat(100);
  const responding = post(relay, atTheLimit);
  const request = await laptop.request(0);
  laptop.send({ type: "reply", id: request.id, status: 200, contentType: "application/json", body: "{}" });
  assert.equal((await responding).status, 200);
  assert.equal(request.body, atTheLimit);
  assert.equal(laptop.messages.filter((message) => message?.type === "request").length, 1, "The relay sent a body over the limit to the laptop");
  const lines = await requestLines(relayConsole, 3);
  assert.deepEqual(
    lines.map(({ status }) => status),
    ["413", "413", "200"],
  );
});

test("sends a ping on the link of the laptop at each interval, keeps the link of a laptop that never answered a ping, and sends no ping on a link that has not given its key", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { pingIntervalMs: 20, console: relayConsole });
  const waiting = await openRawLink(t, relay);
  const laptop = await openRawLink(t, relay, { firstTexts: [LinkMessagesFor.hello(linkKey)] });
  await laptop.text(0);

  await Poll.until("three pings on the link of the laptop", () => (laptop.pings >= 3 ? true : undefined));

  assert.equal(waiting.pings, 0);
  // A proxy can drop the pongs. Thus the relay does not close a link that never answered a ping.
  assert.deepEqual(linkEvents(relayConsole), [[2, "accepted"]]);
});

test("keeps the link of a laptop that answers each ping", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { pingIntervalMs: 250, console: relayConsole });
  // The WebSocket client of the runtime answers each ping.
  const laptop = await linkLaptop(t, relay);

  await new Promise((resolve) => setTimeout(resolve, 1100));

  assert.equal(await answeredStatus(relay, laptop), 200);
  assert.deepEqual(linkEvents(relayConsole), [[1, "accepted"]]);
});

test("destroys the link of a laptop that answered the pings, and then does not answer a ping before the next ping, and answers HTTP 503 to the next request", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { pingIntervalMs: 50, console: relayConsole });
  const laptop = await openRawLink(t, relay, { firstTexts: [LinkMessagesFor.hello(linkKey)], answerPings: true });
  await laptop.text(0);
  await Poll.until("two pings on the link of the laptop", () => (laptop.pings >= 2 ? true : undefined));

  // The link breaks with no close frame, for example when the laptop sleeps.
  laptop.stopPongs();

  await expectLinkClosed(relay, relayConsole);
});

// A request of 1 MiB can give a reply of a little more than 2 MiB on the link: a JSON-RPC ID of
// quotes is escaped in the reply, and again in the link message.
test("accepts a reply of 3 MiB from the laptop, more than the reply to a request of 1 MiB can need on the link", async (t) => {
  const { laptop, responding, id } = await startWaitingPost(t);
  const body = "r".repeat(3 * 1024 * 1024);

  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body });

  const reply = await responding;
  assert.equal(reply.status, 200);
  assert.equal((await reply.text()).length, body.length);
});

test("closes the link with the code 1009 when the laptop sends a message over 4 MiB, and answers HTTP 503 to its open request", async (t) => {
  const { laptop, responding, id } = await startWaitingPost(t);

  laptop.send({ type: "reply", id, status: 200, contentType: "application/json", body: "r".repeat(4 * 1024 * 1024) });

  assert.equal((await laptop.closed).code, 1009);
  assert.equal((await responding).status, 503);
});

test("answers HTTP 503 soon after the link of the laptop closes with the code 1009, also when the laptop keeps its side of the TCP connection open", async (t) => {
  const relay = await startRelay(t, { replyLimitMs: 3000 });
  const laptop = await openRawLink(t, relay, { firstTexts: [LinkMessagesFor.hello(linkKey)], allowHalfOpen: true });
  await laptop.text(0);

  laptop.sendHeader(linkMessageBytes + 1);
  assert.equal(await laptop.closeCode(), 1009);
  await laptop.ended;

  // When the relay keeps the link, the request gets HTTP 504 at the limit of the reply.
  const response = await post(relay);
  assert.deepEqual([response.status, await response.json()], [503, notConnected]);
});

test("answers HTTP 503 at once to a request after the close frame of the laptop, also when the laptop keeps its side of the TCP connection open", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { replyLimitMs: 5000, console: relayConsole });
  const laptop = await openRawLink(t, relay, { firstTexts: [LinkMessagesFor.hello(linkKey)], allowHalfOpen: true });
  await laptop.text(0);

  laptop.sendClose(1000);
  assert.equal(await laptop.closeCode(), 1000);
  const start = performance.now();
  const response = await post(relay);

  // When the relay keeps the link until the laptop closes its side, the request gets HTTP 504 at the limit of the reply.
  assert.deepEqual([response.status, await response.json()], [503, notConnected]);
  assert.ok(performance.now() - start < 500, "The request waited for the close of the link");
  await waitForLinkEvents(relayConsole, [
    [1, "accepted"],
    [1, "closed"],
  ]);
});

test("forgets the link at once when the laptop closes its side of the TCP connection with no close frame, and answers HTTP 503 to the next request", async (t) => {
  const relayConsole = new RecordingConsole();
  const relay = await startRelay(t, { console: relayConsole });
  const laptop = await openRawLink(t, relay, { firstTexts: [LinkMessagesFor.hello(linkKey)], allowHalfOpen: true });
  await laptop.text(0);

  // For example, the laptop part stopped, and the proxy keeps its side open.
  laptop.halfClose();

  // Less than the 1 second of a timer of `WebSocketConnection`.
  await expectLinkClosed(relay, relayConsole, 500);
});

/** The texts of first messages of a laptop part. */
class LinkMessagesFor {
  static hello(key: string): string {
    return JSON.stringify({ type: "hello", key });
  }
}
