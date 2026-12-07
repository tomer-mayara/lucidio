import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { RelayLink, type LinkReply, type RelayLinkListener } from "../../src/test-relay/laptop/relay-link.ts";
import { LinkKey } from "../../src/test-relay/link/link-key.ts";
import type { RequestMessage, TimingMessage } from "../../src/test-relay/link/link-messages.ts";
import { TestRelay } from "../../src/test-relay/relay/test-relay.ts";
import { Poll } from "../fixtures/poll.ts";
import { RecordingConsole } from "../fixtures/test-relay/recording-console.ts";

// The WebSocket client of the laptop part, with a local relay (plan of Phase 0 task 6, rules 1 and 2, and item 4). All values here are fake.

const linkKey = LinkKey.from("test-link-key-for-the-relay-link-0123");

/** Keeps each event of the link, and answers each request with the reply that the test sets. */
class RecordingListener implements RelayLinkListener {
  readonly events: string[] = [];
  readonly requests: RequestMessage[] = [];
  readonly timings: TimingMessage[] = [];
  /** The reply to each request. */
  answer: LinkReply = { status: 200, contentType: "application/json", body: '{"jsonrpc":"2.0","id":1,"result":{}}' };

  linked(): void {
    this.events.push("linked");
  }

  request(request: RequestMessage, reply: (answer: LinkReply) => void): void {
    this.requests.push(request);
    reply(this.answer);
  }

  timing(timing: TimingMessage): void {
    this.timings.push(timing);
  }

  closed(refused: boolean): void {
    this.events.push(refused ? "refused" : "closed");
  }

  /** Waits until the link has this event. */
  waitFor(event: string): Promise<true> {
    return Poll.until(`the event ${event} of the link`, () => (this.events.includes(event) ? true : undefined));
  }
}

/** Starts a relay on 127.0.0.1, on a free port, with the link key. It stops when the test ends. */
async function startRelay(t: TestContext): Promise<TestRelay> {
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey, console: new RecordingConsole() });
  t.after(() => relay.close());
  return relay;
}

/** The address of the link of the relay. */
function linkAddress(relay: TestRelay): URL {
  const address = new URL("/link", relay.address);
  address.protocol = "ws:";
  return address;
}

/** Opens a link to the relay with this key, and waits until the relay accepts it. The link closes when the test ends. */
async function openLink(t: TestContext, relay: TestRelay, listener: RecordingListener): Promise<RelayLink> {
  const link = RelayLink.open(linkAddress(relay), linkKey, listener);
  t.after(() => link.close());
  await listener.waitFor("linked");
  return link;
}

test("sends the link key in its first message, and tells the listener when the relay accepts the link", async (t) => {
  const relay = await startRelay(t);
  const listener = new RecordingListener();

  await openLink(t, relay, listener);

  assert.deepEqual(listener.events, ["linked"]);
});

test("gives each request of the relay to the listener, sends the reply, and then gives the times of the relay", async (t) => {
  const relay = await startRelay(t);
  const listener = new RecordingListener();
  await openLink(t, relay, listener);
  const body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';

  const response = await fetch(new URL("/mcp", relay.address), { method: "POST", headers: { "content-type": "application/json" }, body });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.equal(await response.text(), listener.answer.body);
  const [request] = listener.requests;
  assert.deepEqual([request?.id, request?.httpMethod, request?.path, request?.body], [1, "POST", "/mcp", body]);
  const timing = await Poll.until("the times of the relay", () => listener.timings[0]);
  assert.equal(timing.id, 1);
  assert.ok(timing.relayMs >= 0);
});

test("sends a reply with no body and no media type", async (t) => {
  const relay = await startRelay(t);
  const listener = new RecordingListener();
  listener.answer = { status: 202, contentType: undefined, body: "" };
  await openLink(t, relay, listener);

  const response = await fetch(new URL("/mcp", relay.address), { method: "POST", body: '{"jsonrpc":"2.0","method":"notifications/initialized"}' });

  assert.deepEqual([response.status, response.headers.get("content-type"), await response.text()], [202, null, ""]);
});

test("gives the listener a request with a body of 1 MiB, the limit of the relay, with many characters that JSON escapes", async (t) => {
  const relay = await startRelay(t);
  const listener = new RecordingListener();
  await openLink(t, relay, listener);
  // 8 bytes, which take 44 bytes in the JSON text of the link: \u0001 to \u0007 take 6 bytes each, and \" takes 2. Thus the request message has about 5.5 MiB.
  const body = '\u0001\u0002\u0003\u0004\u0005\u0006\u0007"'.repeat(128 * 1024);
  assert.equal(Buffer.byteLength(body), 1024 * 1024);

  const response = await fetch(new URL("/mcp", relay.address), { method: "POST", headers: { "content-type": "application/json" }, body });

  assert.equal(response.status, 200);
  assert.equal(listener.requests.length, 1);
  assert.ok(listener.requests[0]?.body === body, "The listener did not get the body that the client sent");
});

test("tells the listener that the relay refused the link when the key is wrong, and the relay sends it no request", async (t) => {
  const relay = await startRelay(t);
  const listener = new RecordingListener();

  RelayLink.open(linkAddress(relay), LinkKey.from("a-wrong-test-link-key-0123456789-abc"), listener);

  await listener.waitFor("refused");
  assert.deepEqual(listener.events, ["refused"]);
  assert.equal((await fetch(new URL("/mcp", relay.address), { method: "POST", body: "{}" })).status, 503);
});

test("close() closes the link: the listener gets the close, and the relay has no laptop", async (t) => {
  const relay = await startRelay(t);
  const listener = new RecordingListener();
  const link = await openLink(t, relay, listener);

  link.close();

  await listener.waitFor("closed");
  assert.deepEqual(listener.events, ["linked", "closed"]);
  assert.equal((await fetch(new URL("/mcp", relay.address), { method: "POST", body: "{}" })).status, 503);
});

test("tells the listener that the link closed when the relay stops, or when no relay listens", async () => {
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey, console: new RecordingConsole() });
  const listener = new RecordingListener();
  RelayLink.open(linkAddress(relay), linkKey, listener);
  await listener.waitFor("linked");

  await relay.close();
  await listener.waitFor("closed");
  const nowhere = new RecordingListener();
  RelayLink.open(linkAddress(relay), linkKey, nowhere);
  await nowhere.waitFor("closed");

  assert.deepEqual(listener.events, ["linked", "closed"]);
  assert.deepEqual(nowhere.events, ["closed"]);
});
