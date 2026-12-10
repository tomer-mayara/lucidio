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
/** The text setting of a policy that keeps the text: `records.text` is true, the default of the policy file. */
const keepsText = true;
/** The text setting of a policy that turns off the text: `records.text` is false (rule 7). */
const turnsOffText = false;

const stamp = { formatVersion: 2, time: "2026-12-08T09:30:00.000Z", product: "chatgpt-webapp", source: "browser", user: "kim@example.com" } as const;
const threadId = "55555555-5555-4555-8555-555555555555";
/** Lines with text from the traffic, as the app writes them with no policy, or with a policy that keeps the text. */
const textLines = [
  { ...stamp, seq: 1, type: "prompt", threadId, model: "gpt-6-2", text: "My bonus is 900" },
  { ...stamp, seq: 2, type: "tool-call", threadId, tool: "python", input: "print(900 * 12)" },
  { ...stamp, seq: 3, type: "tool-response", threadId, tool: "python", output: "10800" },
  { ...stamp, seq: 4, type: "response", threadId, text: "That is 10800 in one year.", complete: true },
].map((line) => JSON.stringify(line));
/** The same lines as the app writes them when the policy turns off the text (rule 7): no text, and `textRemoved` last. */
const textRemovedLines = [
  { ...stamp, seq: 1, type: "prompt", threadId, model: "gpt-6-2", textRemoved: true },
  { ...stamp, seq: 2, type: "tool-call", threadId, tool: "python", textRemoved: true },
  { ...stamp, seq: 3, type: "tool-response", threadId, tool: "python", textRemoved: true },
  { ...stamp, seq: 4, type: "response", threadId, complete: true, textRemoved: true },
].map((line) => JSON.stringify(line));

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
  parts.sender.use(destination, keepsText);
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

  sender.use(destination, keepsText);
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
  sender.use(destination, keepsText);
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
  sender.use(destination, keepsText);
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

  sender.use(destination, keepsText);
  await FakeClock.settle();
  assert.deepEqual(sentLines(transport), [[lines[0]]]);
  await clock.advance(5000);

  assert.deepEqual(sentLines(transport), [[lines[0]], [lines[1]]]);
  assert.deepEqual(buffer.closedNames, []);
});

test("with a policy that turns off the text, each line of a request goes with no text, and says that the policy removed it; the lines of the buffer keep their text", async () => {
  const { buffer, transport, sender } = setUp();
  const asTheyAre = [
    JSON.stringify({ ...stamp, seq: 5, type: "gap", reason: "capture-stopped", message: "The capture stopped." }),
    // ChatGPT does not send the input of its web search.
    JSON.stringify({ ...stamp, seq: 6, type: "tool-call", threadId, tool: "web.run" }),
    // A line that the app wrote with a policy that turned off the text.
    JSON.stringify({ ...stamp, seq: 7, type: "thinking", threadId, kind: "recap", textRemoved: true }),
    "not a line of the app",
  ];
  const fileLines = [...textLines, ...asTheyAre];
  buffer.addClosedFile(fileLines);
  transport.answerNext("hold");

  sender.use(destination, turnsOffText);
  sender.start();
  await FakeClock.settle();
  assert.deepEqual(sentLines(transport), [[...textRemovedLines, ...asTheyAre]]);
  assert.deepEqual(buffer.closedLines, [fileLines], "The sender changed the lines of the buffer");
  transport.release();
  await FakeClock.settle();

  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("with a policy that keeps the text, each line goes as it is, with its text", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile(textLines);

  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  assert.deepEqual(sentLines(transport), [textLines]);
  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("lines that wait for OTEL go with no text when a new policy turns off the text", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile(textLines);
  transport.answerNext(FakeLogTransport.noConnection());
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();
  assert.deepEqual(buffer.closedLines, [textLines], "The lines do not wait in the buffer");

  sender.use(nextDestination, turnsOffText);
  await FakeClock.settle();

  assert.deepEqual(sentLines(transport), [textLines, textRemovedLines]);
  assert.equal(transport.requests[1]?.url, nextDestination.logsEndpoint);
  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("a request keeps the text setting of the policy at its start; when it must go again after a new policy that turns off the text, it goes with no text", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile(textLines);
  transport.answerNext("hold");
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  sender.use(nextDestination, turnsOffText);
  transport.release(FakeLogTransport.answer(503));
  await FakeClock.settle();

  assert.deepEqual(sentLines(transport), [textLines, textRemovedLines]);
  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("with no answer, keeps the file, and tries again after 1, 2, 4 … seconds, up to 5 minutes", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.answerNext(...Array.from({ length: 12 }, () => FakeLogTransport.noConnection()));
  sender.use(destination, keepsText);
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
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [900, 1800, 3600]);
});

test("408, 429, 502, 503, 504, a redirect and a 200 that is not OTLP: keeps the file and tries again later, with no console error", async () => {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  const answers = [408, 429, 502, 503, 504, 307].map((status) => FakeLogTransport.answer(status));
  transport.answerNext(...answers, FakeLogTransport.answer(200, "<html>Sign in</html>"));
  sender.use(destination, keepsText);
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
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [7000, 1000, 300_000]);
});

test("after OTEL accepts a request, the next wait starts again at 1 second", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile([lines[0] ?? ""]);
  buffer.addClosedFile([lines[1] ?? ""]);
  transport.answerNext(FakeLogTransport.noConnection(), FakeLogTransport.noConnection(), FakeLogTransport.accepted, FakeLogTransport.noConnection());
  sender.use(destination, keepsText);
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
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  await assertWaits(clock, transport, [500, 500, 500]);
});

test("does not try while the transport says that the laptop is offline, and tries when it is online again", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.online = false;
  sender.use(destination, keepsText);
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

  sender.use({ logsEndpoint: "http://127.0.0.1:4318/v1/logs", headers: {} }, keepsText);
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
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  buffer.write(lines[0] ?? "");
  buffer.closeFullFile();
  await clock.advance(3_600_000);
  assert.equal(transport.requests.length, 1, `The sender sent again after ${status}`);
  assert.deepEqual(buffer.removed, [], `The sender deleted a file after ${status}`);
  sender.use(nextDestination, keepsText);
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

test("a console error names only the status and the host of the address: no path, no query, no header value and no answer body", async () => {
  const error = await stopError(401);

  for (const hidden of ["/tenant", "query-secret", "test-key", "not allowed"]) assert.equal(error.includes(hidden), false, `The error has a part that it must not have: ${hidden.length} characters`);
});

/** Lines with these seqs. */
function seqLines(...seqs: readonly number[]): string[] {
  return seqs.map((seq) => `{"seq":${seq}}`);
}

/** A gap line refused-by-otel with this seq. */
function refusedGapLine(seq: number): string {
  return `{"seq":${seq},"type":"gap","reason":"refused-by-otel","lostLines":1}`;
}

/** The numbers from `first` to `last`. */
function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

/**
 * A sender after OTEL accepted its first request with the current policy: then a single line that OTEL refuses can go away (rule
 * 11). `text` is the text setting of the policy.
 */
async function setUpAccepted(text = keepsText) {
  const parts = setUp();
  parts.buffer.addClosedFile(seqLines(0));
  parts.sender.use(destination, text);
  parts.sender.start();
  await FakeClock.settle();
  assert.deepEqual(parts.buffer.closedNames, [], "OTEL did not accept the first request");
  return parts;
}

/** Writes these lines to the buffer as a full file, which the sender sends at once, and lets the sender work until it waits. */
async function sendFile(buffer: FakeSendBuffer, fileLines: readonly string[]): Promise<void> {
  buffer.write(...fileLines);
  buffer.closeFullFile();
  await FakeClock.settle();
}

test("a partial success deletes the file, because OTEL must not get the request again, and writes a gap line refused-by-otel with the count and the last line of the request", async () => {
  const { buffer, transport, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  buffer.addClosedFile([lines[0] ?? ""]);
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":"2","errorMessage":"too old"}}'));
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  assert.deepEqual(buffer.removed, ["file-1", "file-2"]);
  assert.deepEqual(buffer.refusedGaps, [{ lostLines: 2, lastLine: lines[2] }]);
  assert.deepEqual(errors, []);
});

test("the count of the gap line is never more than the lines of the request", async () => {
  const { buffer, transport, sender } = setUp();
  buffer.addClosedFile(lines);
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":"18446744073709551615"}}'));
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  assert.deepEqual(buffer.refusedGaps, [{ lostLines: 3, lastLine: lines[2] }]);
});

test("a partial success with a count of 0, as a number or as a string, is a full success: no gap line", async () => {
  const { buffer, transport, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  buffer.addClosedFile(lines);
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":0}}'), FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":"0","errorMessage":"no error"}}'));
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  assert.deepEqual(buffer.removed, ["file-1", "file-2"]);
  assert.deepEqual(buffer.refusedGaps, []);
  assert.deepEqual(errors, []);
});

test("400 and 413: does not send the request again, but cuts the file in two halves, and sends each half as a new request; the file keeps only the lines that OTEL did not accept", async () => {
  for (const status of [400, 413]) {
    const { buffer, transport, errors, sender } = setUp();
    const fileLines = seqLines(1, 2, 3, 4, 5);
    buffer.addClosedFile(fileLines);
    transport.answerNext(FakeLogTransport.answer(status), FakeLogTransport.accepted, "hold");
    sender.use(destination, keepsText);
    sender.start();
    await FakeClock.settle();
    assert.deepEqual(buffer.closedLines, [seqLines(4, 5)], `After ${status}, the file does not have only the second half`);
    transport.release();
    await FakeClock.settle();

    assert.deepEqual(sentLines(transport), [fileLines, seqLines(1, 2, 3), seqLines(4, 5)]);
    assert.deepEqual(buffer.removed, ["file-1"]);
    assert.deepEqual([buffer.refusedGaps, errors], [[], []]);
  }
});

test("cuts each refused half again; a single line that OTEL still refuses goes away with a gap line refused-by-otel, when OTEL accepted a request after the policy came", async () => {
  const { buffer, transport, errors } = await setUpAccepted();
  const fileLines = seqLines(1, 2, 3);
  transport.refuseLines(seqLines(1));

  await sendFile(buffer, fileLines);

  assert.deepEqual(sentLines(transport).slice(1), [fileLines, seqLines(1, 2), seqLines(1), seqLines(2), seqLines(3)]);
  assert.deepEqual(buffer.refusedGaps, [{ lostLines: 1, lastLine: fileLines[0] }]);
  assert.deepEqual(buffer.closedNames, []);
  assert.deepEqual(errors, []);
});

test("with a policy that turns off the text, 400 cuts the lines of the buffer in halves as before, and the gap line refused-by-otel gets the line of the buffer, with its user", async () => {
  const { buffer, transport, errors } = await setUpAccepted(turnsOffText);
  const fileLines = textLines.slice(0, 3);
  const refused = FakeLogTransport.answer(400);
  // OTEL refuses the file of 3 lines, then its first half of 2 lines, and then the prompt line alone.
  transport.answerNext(refused, refused, refused);

  await sendFile(buffer, fileLines);

  const [prompt, toolCall, toolResponse] = textRemovedLines;
  assert.deepEqual(sentLines(transport).slice(1), [[prompt, toolCall, toolResponse], [prompt, toolCall], [prompt], [toolCall], [toolResponse]]);
  // The line of the buffer, with its text. The buffer takes only the user of the gap line from it.
  assert.deepEqual(buffer.refusedGaps, [{ lostLines: 1, lastLine: textLines[0] }]);
  assert.deepEqual([buffer.removed, errors], [["file-1", "file-2"], []]);
});

/** Checks that the sender kept the single line that OTEL refused with `status`, sent it no more, and stopped with one console error that names the status and `host`. */
async function assertKeptAndStopped({ buffer, transport, clock, errors }: ReturnType<typeof setUp>, status: number, host: string): Promise<void> {
  const requests = transport.requests.length;
  await clock.advance(3_600_000);

  assert.equal(transport.requests.length, requests, "The sender sent the line again");
  assert.deepEqual(sentLines(transport).at(-1), seqLines(1));
  assert.deepEqual(buffer.closedLines, [seqLines(1)]);
  assert.deepEqual(buffer.refusedGaps, []);
  assert.equal(errors.length, 1);
  assert.ok(errors[0]?.includes(String(status)) && errors[0].includes(host), `The error does not name the status ${status} and the host`);
}

test("a single line that OTEL refuses before OTEL accepted a request after the start: keeps the line, and stops as after 401", async () => {
  const parts = setUp();
  parts.buffer.addClosedFile(seqLines(1));
  parts.transport.refuseLines(seqLines(1));
  parts.sender.use(destination, keepsText);
  parts.sender.start();
  await FakeClock.settle();

  await assertKeptAndStopped(parts, 400, "otel.example.com:4318");
});

test("after a new policy, OTEL must accept a request again before a single line that it refuses can go away", async () => {
  const parts = await setUpAccepted();
  parts.sender.use(nextDestination, keepsText);
  parts.transport.refuseLines(seqLines(1), 413);

  await sendFile(parts.buffer, seqLines(1));

  await assertKeptAndStopped(parts, 413, "otel-2.example.com");
});

test("an old address that accepts a request after a new policy came does not count: OTEL at the new address must accept a request first", async () => {
  const parts = await setUpHeldRequest();
  parts.sender.use(nextDestination, keepsText);
  parts.transport.release();
  await FakeClock.settle();
  assert.deepEqual(parts.buffer.removed, ["file-1"], "The lines that the old address accepted did not go");
  parts.transport.refuseLines(seqLines(1));

  await sendFile(parts.buffer, seqLines(1));

  await assertKeptAndStopped(parts, 400, "otel-2.example.com");
});

test("at most 10 lines go away since OTEL last accepted a request: the sender keeps the next line that OTEL refuses, and stops", async () => {
  const { buffer, transport, errors } = await setUpAccepted();
  const refused = seqLines(...range(1, 11));
  transport.refuseLines(refused);

  await sendFile(buffer, refused);

  assert.deepEqual(
    buffer.refusedGaps.map((gap) => gap.lastLine),
    refused.slice(0, 10),
  );
  assert.deepEqual(buffer.closedLines, [refused.slice(10)]);
  assert.equal(errors.length, 1);
});

test("a request that OTEL accepts starts the count of the lines that went away again", async () => {
  const { buffer, transport, errors } = await setUpAccepted();
  const refused = seqLines(...range(1, 11));
  transport.refuseLines(refused);

  await sendFile(buffer, [...refused.slice(0, 10), '{"seq":12}', ...refused.slice(10)]);

  assert.equal(buffer.refusedGaps.length, 11);
  assert.deepEqual(buffer.closedNames, []);
  assert.deepEqual(errors, []);
});

test("a 200 that refuses each record of the request is not an accepted request: a single line that OTEL then refuses stays, and the sender stops", async () => {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(seqLines(1, 2));
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":2}}'));
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();
  transport.refuseLines(seqLines(3));

  await sendFile(buffer, seqLines(3));
  await clock.advance(3_600_000);

  assert.deepEqual(sentLines(transport), [seqLines(1, 2), seqLines(3)]);
  assert.deepEqual(buffer.refusedGaps, [{ lostLines: 2, lastLine: '{"seq":2}' }]);
  assert.deepEqual(buffer.closedLines, [seqLines(3)]);
  assert.equal(errors.length, 1);
});

test("a 200 that refuses each record of the request does not start the count of the lines that went away again", async () => {
  const { buffer, transport, errors } = await setUpAccepted();
  const refused = seqLines(...range(1, 10));
  transport.refuseLines(refused);
  await sendFile(buffer, refused);
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":1}}'));
  await sendFile(buffer, seqLines(11));
  transport.refuseLines(seqLines(12));

  await sendFile(buffer, seqLines(12));

  assert.equal(buffer.refusedGaps.length, 11);
  assert.deepEqual(buffer.closedLines, [seqLines(12)]);
  assert.equal(errors.length, 1);
});

test("no gap line for refused gap lines refused-by-otel: they go away with one console error each time, so that they start no loop", async () => {
  const { buffer, transport, errors } = await setUpAccepted();
  transport.refuseLines([refusedGapLine(5)]);
  await sendFile(buffer, [refusedGapLine(5)]);
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":1}}'));
  await sendFile(buffer, [refusedGapLine(6), refusedGapLine(7)]);

  assert.deepEqual(buffer.refusedGaps, []);
  assert.deepEqual(buffer.closedNames, []);
  assert.equal(errors.length, 2);
  for (const error of errors) assert.ok(error.includes("otel.example.com:4318") && !error.includes("/tenant"), "The error does not name only the host");
});

test("a request with a gap line refused-by-otel and another line: a refusal writes a gap line, as for other lines", async () => {
  const { buffer, transport, errors } = await setUpAccepted();
  transport.answerNext(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":1}}'));

  await sendFile(buffer, [refusedGapLine(5), lines[0] ?? ""]);

  assert.deepEqual(buffer.refusedGaps, [{ lostLines: 1, lastLine: lines[0] }]);
  assert.deepEqual(errors, []);
});

test("a half with no answer goes again after the wait, as the same half", async () => {
  const { buffer, transport, clock, sender } = setUp();
  buffer.addClosedFile(seqLines(1, 2, 3, 4));
  transport.answerNext(FakeLogTransport.answer(413), FakeLogTransport.noConnection());
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  await clock.advance(1000);

  assert.deepEqual(sentLines(transport), [seqLines(1, 2, 3, 4), seqLines(1, 2), seqLines(1, 2), seqLines(3, 4)]);
  assert.deepEqual(buffer.closedNames, []);
});

test("a new policy sends the whole file again, also after its halves started", async () => {
  const { buffer, transport, sender } = setUp();
  const fileLines = seqLines(1, 2, 3, 4);
  buffer.addClosedFile(fileLines);
  transport.answerNext(FakeLogTransport.answer(400), "hold");
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  sender.use(nextDestination, keepsText);
  transport.release(FakeLogTransport.answer(400));
  await FakeClock.settle();

  assert.deepEqual(sentLines(transport), [fileLines, seqLines(1, 2), fileLines]);
  assert.deepEqual(
    transport.requests.map((request) => request.url),
    [destination.logsEndpoint, destination.logsEndpoint, nextDestination.logsEndpoint],
  );
  assert.deepEqual(buffer.removed, ["file-1"]);
});

test("quit during the request of a half: deletes nothing and writes no gap line after the quit; the file keeps each line that OTEL did not accept", async () => {
  const { buffer, transport, errors, sender } = await setUpAccepted();
  transport.answerNext(FakeLogTransport.answer(400), FakeLogTransport.accepted, "hold");
  await sendFile(buffer, seqLines(1, 2, 3, 4));
  assert.deepEqual(buffer.closedLines, [seqLines(3, 4)]);

  transport.release(FakeLogTransport.answer(200, '{"partialSuccess":{"rejectedLogRecords":1}}'));
  sender.stop();
  await FakeClock.settle();

  assert.deepEqual(buffer.closedLines, [seqLines(3, 4)]);
  assert.deepEqual(buffer.refusedGaps, []);
  assert.deepEqual(errors, []);
});

test("a new policy during a request: a stop of the old address does not stop the sender, and it sends again at once to the new address", async () => {
  const { buffer, transport, errors, sender } = await setUpHeldRequest();

  sender.use(nextDestination, keepsText);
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
  sender.use(nextDestination, keepsText);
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
  sender.use(destination, keepsText);
  sender.start();
  await FakeClock.settle();

  assert.deepEqual(buffer.removed, ["file-1", "file-2"]);
  assert.deepEqual(sentLines(transport), [lines]);
});

test("an error of the send buffer stops the sending, with one console error with the code of the error; a new policy starts it again", async () => {
  const { buffer, transport, clock, errors, sender } = setUp();
  buffer.addClosedFile(lines);
  buffer.failure = Object.assign(new Error("EACCES: permission denied, open '/Users/alex/event-log/file-1'"), { code: "EACCES" });
  sender.use(destination, keepsText);
  sender.start();
  await clock.advance(60_000);
  assert.equal(transport.requests.length, 0);
  assert.equal(errors.length, 1);
  assert.ok(errors[0]?.includes("EACCES") && !errors[0].includes("/Users/alex"), "The error does not have only the code of the error");

  buffer.failure = undefined;
  sender.use(destination, keepsText);
  await FakeClock.settle();

  assert.equal(transport.requests.length, 1);
});
