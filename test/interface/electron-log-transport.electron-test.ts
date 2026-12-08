import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import { gzipSync } from "node:zlib";
import { session } from "electron";
import type { LogRequest } from "../../src/lucidio-app/audit-log/log-transport.ts";
import { ElectronLogTransport } from "../../src/lucidio-app/shell/electron-log-transport.ts";
import { OtelReceiver } from "../fixtures/otel-receiver.ts";

// A failed check must show no header value or cookie, so the checks compare them as booleans.

/** A placeholder key. */
const key = `Bearer test-key-${randomUUID()}`;
/** A body of OTLP JSON in gzip with one record. */
const body = new Uint8Array(gzipSync('{"resourceLogs":[{"scopeLogs":[{"logRecords":[{"body":{"stringValue":"{\\"seq\\":1}"}}]}]}]}'));

/** A receiver that stops when the test ends. */
async function startReceiver(t: TestContext): Promise<OtelReceiver> {
  const receiver = await OtelReceiver.start();
  t.after(() => receiver.close());
  return receiver;
}

/** The request of the exporter to the receiver, with the key of the policy. */
function requestTo(receiver: OtelReceiver, signal = new AbortController().signal): LogRequest {
  return {
    url: receiver.logsEndpoint,
    headers: { Authorization: key, "Content-Type": "application/json", "Content-Encoding": "gzip", "User-Agent": "Lucidio/0.1.0" },
    body,
    signal,
  };
}

test("sends the request with its headers and its body, and gives the status, the Retry-After and the body of a 200", async (t) => {
  const receiver = await startReceiver(t);
  receiver.answerNext(OtelReceiver.json(200, '{"partialSuccess":{}}', { "Retry-After": "7" }));

  const answer = await ElectronLogTransport.create().send(requestTo(receiver));

  assert.deepEqual(answer, { status: 200, retryAfter: "7", body: '{"partialSuccess":{}}' });
  const [request] = receiver.requests;
  assert.equal(receiver.requests.length, 1);
  assert.deepEqual(request?.problems, []);
  assert.equal(request?.records.length, 1);
  assert.ok(request.headers.authorization === key, "The request does not have the header value of the policy");
  assert.equal(request.headers["user-agent"], "Lucidio/0.1.0");
});

test("gives an answer with no Retry-After, and an empty body", async (t) => {
  const receiver = await startReceiver(t);
  receiver.answerNext({ status: 200 });

  assert.deepEqual(await ElectronLogTransport.create().send(requestTo(receiver)), { status: 200, retryAfter: undefined, body: "" });
});

test("does not read the body of an answer that is not 200, and rejects a 200 with a body of more than 64 KiB", async (t) => {
  const receiver = await startReceiver(t);
  receiver.answerNext(OtelReceiver.json(429, '{"partialSuccess":{}}', { "Retry-After": "7" }), OtelReceiver.json(200, `${" ".repeat(64 * 1024)}{}`));
  const transport = ElectronLogTransport.create();

  assert.deepEqual(await transport.send(requestTo(receiver)), { status: 429, retryAfter: "7", body: "" });
  await assert.rejects(transport.send(requestTo(receiver)), /65536 bytes/);
});

test("sends no cookie: not a cookie of the default session, not a cookie of its own session, and not a cookie that an answer sets", async (t) => {
  const receiver = await startReceiver(t);
  const url = receiver.logsEndpoint;
  await session.defaultSession.cookies.set({ url, name: "page", value: randomUUID() });
  await session.fromPartition(ElectronLogTransport.partition).cookies.set({ url, name: "own", value: randomUUID() });
  receiver.answerNext(OtelReceiver.json(200, "{}", { "Set-Cookie": `answer=${randomUUID()}; Path=/` }));
  const transport = ElectronLogTransport.create();

  await transport.send(requestTo(receiver));
  await transport.send(requestTo(receiver));

  assert.deepEqual(
    receiver.requests.map((request) => request.headers.cookie === undefined),
    [true, true],
    "A request has a cookie",
  );
});

test("the session of the transport is only in memory, not on the disk", () => {
  assert.equal(session.fromPartition(ElectronLogTransport.partition).isPersistent(), false);
});

test("does not follow a redirect: the send rejects, and the target of the redirect gets no request", async (t) => {
  const receiver = await startReceiver(t);
  const target = await startReceiver(t);
  const transport = ElectronLogTransport.create();

  for (const status of [301, 302, 303, 307, 308]) {
    receiver.answerNext({ status, headers: { Location: target.logsEndpoint } });
    await assert.rejects(transport.send(requestTo(receiver)), Error, String(status));
  }

  assert.equal(receiver.requests.length, 5);
  assert.equal(target.requests.length, 0);
});

test("rejects when no answer comes, and when the signal stops the request", async (t) => {
  const receiver = await startReceiver(t);
  const transport = ElectronLogTransport.create();
  receiver.stopAnswering();

  await assert.rejects(transport.send(requestTo(receiver)));
  receiver.answerAgain();
  await assert.rejects(transport.send(requestTo(receiver, AbortSignal.abort())));

  assert.equal(receiver.requests.length, 0);
});

test("tells that the laptop is offline when the network of Electron says so", () => {
  const ownSession = session.fromPartition(ElectronLogTransport.partition);

  assert.equal(new ElectronLogTransport(ownSession, { isOnline: () => false }).isOnline(), false);
  assert.equal(new ElectronLogTransport(ownSession, { isOnline: () => true }).isOnline(), true);
});
