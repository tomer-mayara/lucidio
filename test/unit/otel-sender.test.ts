import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { OtelSender, type SenderOptions } from "../../src/lucidio-app/audit-log/otel-sender.ts";
import { OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { FakeClock } from "../fixtures/fake-clock.ts";
import { FakeLogTransport } from "../fixtures/fake-log-transport.ts";
import { FakeSendBuffer } from "../fixtures/fake-send-buffer.ts";
import { OtlpLogsJson } from "../fixtures/otlp-logs-json.ts";

// A failed check must show no header value, so the checks compare messages with the key as booleans.

/** A placeholder key. */
const key = `Bearer test-key-${randomUUID()}`;
/** The OTEL settings of the policy, with a path and a query that no console message may show. */
const destination = { logsEndpoint: "https://otel.example.com:4318/tenant/finance/v1/logs?token=query-secret", headers: { Authorization: key } };
/** The OTEL settings of the next policy. */
const nextDestination = { logsEndpoint: "https://otel-2.example.com/v1/logs", headers: { Authorization: `Bearer test-key-${randomUUID()}` } };
/** The lines of the tests. The exporter sends each line as it is. */
const lines = ['{"seq":1}', '{"seq":2}', '{"seq":3}'];

/** A sender with a fake buffer, a fake transport, a fake clock and the real exporter. Random gives 0, so each wait has no random part. */
function setUp(options: SenderOptions = {}) {
  const buffer = new FakeSendBuffer();
  const transport = new FakeLogTransport();
  const clock = new FakeClock();
  const errors: string[] = [];
  const sender = new OtelSender(buffer, new OtlpLogExporter(transport, "0.2.0"), (message) => errors.push(message), { clock, random: () => 0, ...options });
  return { buffer, transport, clock, errors, sender };
}

/** A sender that started to send `lines` to `destination` in one request, and a transport that holds that request with no answer. */
async function setUpHeldRequest() {
  const parts = setUp();
  parts.buffer.addClosedFile(lines);
  parts.transport.answerNext("hold");
  parts.sender.use(destination);
  parts.sender.start();
  await FakeClock.settle();
  return { ...parts, signal: parts.transport.requests[0]?.signal };
}

/** The lines of each request of the transport, in the order of the requests. */
function sentLines(transport: FakeLogTransport): (string | undefined)[][] {
  return transport.requests.map((request) => OtlpLogsJson.fromGzip(request.body).records.map((record) => record.body));
}

/** Checks that each wait in `waits` comes before the next request: no request 1 ms before, and one request at the time. */
async function assertWaits(clock: FakeClock, transport: FakeLogTransport, waits: readonly number[]): Promise<void> {
  for (const wait of waits) {
    const before = transport.requests.length;
    await clock.advance(wait - 1);
    assert.equal(transport.requests.length, before, `A request came before the wait of ${wait} ms`);
    await clock.advance(1);
    assert.equal(transport.requests.length, before + 1, `No request came after the wait of ${wait} ms`);
  }
}

test("with no policy, sends nothing and closes no file; the lines stay", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(lines);
  buffer.write("open line");

  sender.start();
  await clock.advance(60_000);
  buffer.closeFullFile();
  await clock.advance(60_000);

  assert.equal(transport.requests.length, 0);
  assert.deepEqual(buffer.closedNames, ["file-1", "file-2"]);
});

test("at the start, sends the closed files at once, oldest first, one request at a time, and deletes each file that OTEL accepted", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile([lines[0] ?? ""], { id: "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10", appVersion: "0.1.0" });
  buffer.addClosedFile([lines[1] ?? "", lines[2] ?? ""]);
  transport.answerNext("hold");

  sender.use(destination);
  sender.start();
  await FakeClock.settle();
  assert.equal(transport.requests.length, 1);
  assert.deepEqual(buffer.removed, []);
  transport.release();
  await FakeClock.settle();

  assert.deepEqual(sentLines(transport), [[lines[0]], [lines[1], lines[2]]]);
  assert.deepEqual(buffer.removed, ["file-1", "file-2"]);
  assert.equal(transport.requests[0]?.url, destination.logsEndpoint);
});

test("each 5 seconds, when it has nothing else to send, closes the open file if it has lines, and sends it: a line waits 5 seconds at most", async () => {
  const { buffer, transport, clock, sender } = setUp();
  sender.use(destination);
  sender.start();
  await clock.advance(5000);
  assert.equal(transport.requests.length, 0);

  buffer.write(...lines);
  await clock.advance(4999);
  assert.equal(transport.requests.length, 0);
  await clock.advance(1);

  assert.deepEqual(sentLines(transport), [lines]);
  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("sends at once when the event log closes a full file", async () => {
  const { buffer, transport, clock, sender } = setUp();
  sender.use(destination);
  sender.start();
  await clock.advance(1000);

  buffer.write(...lines);
  buffer.closeFullFile();
  await FakeClock.settle();

  assert.deepEqual(sentLines(transport), [lines]);
});

test("with no policy at the start, keeps the lines, and sends them when a policy comes", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile([lines[0] ?? ""]);
  buffer.write(lines[1] ?? "");
  sender.start();
  await clock.advance(20_000);

  sender.use(destination);
  await FakeClock.settle();
  assert.deepEqual(sentLines(transport), [[lines[0]]]);
  await clock.advance(5000);

  assert.deepEqual(sentLines(transport), [[lines[0]], [lines[1]]]);
  assert.deepEqual(buffer.closedNames, []);
});

test("with no answer, keeps the file, and tries again after 1, 2, 4 … seconds, up to 5 minutes", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.answerNext(...Array.from({ length: 12 }, () => FakeLogTransport.noConnection()));
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [1000, 2000, 4000, 8000, 16_000, 32_000, 64_000, 128_000, 256_000, 300_000, 300_000]);
  await clock.advance(300_000);

  assert.equal(transport.requests.length, 13);
  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("each wait has a random part of up to 20 %: the random part makes the wait shorter", async () => {
  const { buffer, transport, clock, sender } = setUp({ random: () => 0.5 });
  buffer.addClosedFile(lines);
  transport.answerNext(FakeLogTransport.noConnection(), FakeLogTransport.noConnection(), FakeLogTransport.noConnection());
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [900, 1800, 3600]);
});

test("408, 429, 502, 503, 504, a redirect and a 200 that is not OTLP: keeps the file and tries again later, with no console error", async () => {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  const answers = [408, 429, 502, 503, 504, 307].map((status) => FakeLogTransport.answer(status));
  transport.answerNext(...answers, FakeLogTransport.answer(200, "<html>Sign in</html>"));
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [1000, 2000, 4000, 8000, 16_000, 32_000, 64_000]);

  assert.deepEqual(buffer.removed, ["file-1"]);
  assert.deepEqual(errors, []);
});

test("obeys Retry-After, with at least 1 second and at most 5 minutes", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.answerNext(FakeLogTransport.answer(503, "", "7"), FakeLogTransport.answer(429, "", "0"), FakeLogTransport.answer(503, "", "3600"));
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [7000, 1000, 300_000]);
});

test("after OTEL accepts a request, the next wait starts again at 1 second", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile([lines[0] ?? ""]);
  buffer.addClosedFile([lines[1] ?? ""]);
  transport.answerNext(FakeLogTransport.noConnection(), FakeLogTransport.noConnection(), FakeLogTransport.accepted, FakeLogTransport.noConnection());
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [1000]);
  // OTEL accepts the first file after the second wait. Then the sender sends the second file at once.
  await clock.advance(2000);
  assert.equal(transport.requests.length, 4);
  await assertWaits(clock, transport, [1000]);
});

test("the longest wait of the development setting limits each wait", async () => {
  const { buffer, transport, clock, sender } = setUp({ longestWaitMs: 500 });
  buffer.addClosedFile(lines);
  transport.answerNext(FakeLogTransport.noConnection(), FakeLogTransport.noConnection(), FakeLogTransport.answer(503, "", "60"));
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [500, 500, 500]);
});

test("does not try while the transport says that the laptop is offline, and tries when it is online again", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.online = false;
  sender.use(destination);
  sender.start();
  await clock.advance(60_000);
  assert.equal(transport.requests.length, 0);

  transport.online = true;
  await clock.advance(5000);

  assert.equal(transport.requests.length, 1);
});

test("sends to an address on the laptop also when the transport says offline, because a collector on the laptop needs no network", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.online = false;

  sender.use({ logsEndpoint: "http://127.0.0.1:4318/v1/logs", headers: {} });
  sender.start();
  await FakeClock.settle();

  assert.equal(transport.requests.length, 1);
});

test("a request with no answer stops at the time limit of 30 seconds, and the sender tries again after the wait", async () => {
  const { buffer, transport, clock, signal } = await setUpHeldRequest();

  await clock.advance(29_999);
  assert.equal(signal?.aborted, false);
  await clock.advance(1);
  assert.equal(signal?.aborted, true);
  await assertWaits(clock, transport, [1000]);

  assert.deepEqual(buffer.removed, ["file-1"]);
});

/** The console error after the answer `status`, after a check that the sender then stopped. */
async function stopError(status: number): Promise<string> {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.answerNext(FakeLogTransport.answer(status, '{"error":"not allowed"}', "1"));
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  buffer.write(lines[0] ?? "");
  buffer.closeFullFile();
  await clock.advance(3_600_000);
  assert.equal(transport.requests.length, 1, `The sender sent again after ${status}`);
  assert.deepEqual(buffer.removed, [], `The sender deleted a file after ${status}`);
  sender.use(nextDestination);
  await FakeClock.settle();
  assert.equal(transport.requests.length, 3, `A new policy did not start the sending again after ${status}`);
  assert.equal(errors.length, 1, `The sender wrote ${errors.length} console errors after ${status}`);
  return errors[0] ?? "";
}

test("401, 403, 404, 405, 415, another 4xx, 500 and another 5xx: keeps the file, and stops until a new policy, with one console error", async () => {
  for (const status of [401, 403, 404, 405, 415, 422, 500, 501, 505]) {
    const error = await stopError(status);
    assert.ok(error.includes(String(status)) && error.includes("otel.example.com:4318"), `The error does not name the status ${status} and the host`);
  }
});

// Item 6 cuts the request in two halves after 400 and 413, and writes a gap line. Until then, the sender stops as after 401.
test("400 and 413: keeps the file, and stops until a new policy, with one console error", async () => {
  for (const status of [400, 413]) {
    const error = await stopError(status);
    assert.ok(error.includes(String(status)), `The error does not name the status ${status}`);
  }
});

test("a console error names only the status and the host of the address: no path, no query, no header value and no answer body", async () => {
  const error = await stopError(401);

  for (const hidden of ["/tenant", "query-secret", "test-key", "not allowed"]) assert.equal(error.includes(hidden), false, `The error has a part that it must not have: ${hidden.length} characters`);
});

test("a partial success deletes the file, because OTEL must not get the request again, and writes one console error with the count", async () => {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  buffer.addClosedFile([lines[0] ?? ""]);
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":"2","errorMessage":"too old"}}'));
  sender.use(destination);
  sender.start();
  await clock.advance(1000);

  assert.deepEqual(buffer.removed, ["file-1", "file-2"]);
  assert.equal(errors.length, 1);
  assert.ok(errors[0]?.includes("2 of the 3 records"), "The error does not have the count of the refused records");
  assert.equal(errors[0]?.includes("too old"), false, "The error has the message of OTEL");
});

test("a new policy during a request: a stop of the old address does not stop the sender, and it sends again at once to the new address", async () => {
  const { buffer, transport, errors, sender } = await setUpHeldRequest();

  sender.use(nextDestination);
  transport.release(FakeLogTransport.answer(401));
  await FakeClock.settle();

  assert.deepEqual(
    transport.requests.map((request) => request.url),
    [destination.logsEndpoint, nextDestination.logsEndpoint],
  );
  assert.deepEqual(buffer.removed, ["file-1"]);
  assert.deepEqual(errors, []);
});

test("quit: stops the request in progress at once, sends no more, and deletes nothing after", async () => {
  const { buffer, transport, clock, errors, sender, signal } = await setUpHeldRequest();

  sender.stop();
  assert.equal(signal?.aborted, true);
  await FakeClock.settle();
  buffer.write(lines[0] ?? "");
  buffer.closeFullFile();
  sender.use(nextDestination);
  await clock.advance(3_600_000);

  assert.equal(transport.requests.length, 1);
  assert.deepEqual(buffer.removed, []);
  assert.deepEqual(clock.waits, []);
  assert.deepEqual(errors, []);
});

test("quit when the answer comes at the same time: the sender deletes nothing after the quit", async () => {
  const { buffer, transport, sender } = await setUpHeldRequest();

  transport.release();
  sender.stop();
  await FakeClock.settle();

  assert.deepEqual(buffer.removed, []);
});

test("a file with no complete line goes without a request", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile([]);
  buffer.addClosedFile(lines);
  sender.use(destination);
  sender.start();
  await FakeClock.settle();

  assert.deepEqual(buffer.removed, ["file-1", "file-2"]);
  assert.deepEqual(sentLines(transport), [lines]);
});

test("an error of the send buffer stops the sending, with one console error with the code of the error; a new policy starts it again", async () => {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  buffer.failure = Object.assign(new Error("EACCES: permission denied, open '/Users/alex/event-log/file-1'"), { code: "EACCES" });
  sender.use(destination);
  sender.start();
  await clock.advance(60_000);
  assert.equal(transport.requests.length, 0);
  assert.equal(errors.length, 1);
  assert.ok(errors[0]?.includes("EACCES") && !errors[0].includes("/Users/alex"), "The error does not have only the code of the error");

  buffer.failure = undefined;
  sender.use(destination);
  await FakeClock.settle();

  assert.equal(transport.requests.length, 1);
});
