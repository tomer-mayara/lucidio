import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type TestContext, test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { LogAnswer } from "../../src/lucidio-app/audit-log/log-transport.ts";
import { type ExportResult, type LogBatch, OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { FakeLogTransport } from "../fixtures/fake-log-transport.ts";
import { FetchLogTransport } from "../fixtures/fetch-log-transport.ts";
import { OtelReceiver } from "../fixtures/otel-receiver.ts";
import { type OtlpLogs, OtlpLogsJson } from "../fixtures/otlp-logs-json.ts";

// A failed check must show no header value, so the checks of the headers compare names and booleans.

/** A placeholder key. */
const key = `Bearer test-key-${randomUUID()}`;
/** The OTEL settings of a policy. */
const destination = { logsEndpoint: "https://otel.example.com/v1/logs?tenant=finance", headers: { Authorization: key, "X-Scope-OrgID": "finance" } };
/** The run that wrote the lines. */
const run = { id: "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10", appVersion: "0.1.0" };
/** The time of the fake clock of the exporter. */
const now = Date.parse("2026-12-08T10:00:00.000Z");

const base = { formatVersion: 2, time: "2026-12-08T09:31:00.250Z", product: "chatgpt-webapp", source: "browser", user: "alex@example.com" } as const;
const threadId = "11111111-1111-4111-8111-111111111111";
const promptLine: CaptureRecord = { ...base, seq: 1, type: "prompt", threadId, model: "gpt-6-2", text: "Zwölf € — 12 rows.\n😀" };
const responseLine: CaptureRecord = { ...base, seq: 2, time: "2026-12-08T09:31:02.000Z", type: "response", threadId, text: "Here is the summary.", complete: true };
const errorLine: CaptureRecord = { ...base, seq: 3, type: "error", category: "network", endpoint: "POST https://chatgpt.com/backend-api/f/conversation" };
const gapLine: CaptureRecord = { ...base, seq: 4, user: "unknown", type: "gap", reason: "unknown-request", message: "The app does not know the request.", endpoint: "GET https://chatgpt.com/backend-api/x" };

/** The lines of a file of the send buffer, as the event log writes them, with no line end. */
function batchOf(...records: readonly CaptureRecord[]): LogBatch {
  return { run, lines: records.map((record) => JSON.stringify(record)) };
}

/** An exporter with a fake transport and a fake clock. */
function fakeExporter(): { exporter: OtlpLogExporter; transport: FakeLogTransport } {
  const transport = new FakeLogTransport();
  return { exporter: new OtlpLogExporter(transport, "0.2.0", () => now), transport };
}

/** The result of one request that gets this answer. */
async function resultOf(answer: LogAnswer | Error, batch: LogBatch = batchOf(promptLine, responseLine)): Promise<ExportResult> {
  const { exporter, transport } = fakeExporter();
  transport.answerNext(answer);
  return exporter.export(destination, batch, new AbortController().signal);
}

/** The records of the only request of the transport. */
function sentLogs(transport: FakeLogTransport): OtlpLogs {
  const [request, ...others] = transport.requests;
  assert.ok(request !== undefined && others.length === 0, `The transport got ${transport.requests.length} requests, not 1`);
  return OtlpLogsJson.fromGzip(request.body);
}

test("sends one POST of OTLP/HTTP JSON in gzip to the address as it is, with the headers of the policy and the user agent of the app", async () => {
  const { exporter, transport } = fakeExporter();
  const stop = new AbortController();

  await exporter.export(destination, batchOf(promptLine, responseLine), stop.signal);

  const [request] = transport.requests;
  assert.ok(request !== undefined);
  assert.equal(request.url, destination.logsEndpoint);
  assert.equal(request.signal, stop.signal);
  assert.deepEqual(Object.keys(request.headers).sort(), ["Authorization", "Content-Encoding", "Content-Type", "User-Agent", "X-Scope-OrgID"]);
  assert.ok(request.headers["Authorization"] === key, "The request does not have the header value of the policy");
  assert.equal(request.headers["X-Scope-OrgID"], "finance");
  assert.equal(request.headers["Content-Type"], "application/json");
  assert.equal(request.headers["Content-Encoding"], "gzip");
  assert.equal(request.headers["User-Agent"], "Lucidio/0.2.0");
  assert.deepEqual(sentLogs(transport).problems, []);
});

test("gives one record for each line, in the order of the lines: the line as the body, its time in ns, INFO, and the attributes of rule 10", async () => {
  const { exporter, transport } = fakeExporter();
  const batch = batchOf(promptLine, responseLine);

  await exporter.export(destination, batch, new AbortController().signal);

  const records = sentLogs(transport).records;
  assert.deepEqual(
    records.map((record) => record.body),
    batch.lines,
  );
  assert.deepEqual(
    records.map((record) => [record.timeUnixNano, record.severityNumber, record.severityText]),
    [
      ["1796722260250000000", 9, "INFO"],
      ["1796722262000000000", 9, "INFO"],
    ],
  );
  assert.deepEqual(
    records.map((record) => record.attributes),
    [
      { "lucidio.type": "prompt", "user.email": "alex@example.com", "lucidio.product": "chatgpt-webapp" },
      { "lucidio.type": "response", "user.email": "alex@example.com", "lucidio.product": "chatgpt-webapp" },
    ],
  );
});

test("error and gap lines are WARN, and a line of the user unknown has no user.email", async () => {
  const { exporter, transport } = fakeExporter();

  await exporter.export(destination, batchOf(errorLine, gapLine), new AbortController().signal);

  const records = sentLogs(transport).records;
  assert.deepEqual(
    records.map((record) => [record.severityNumber, record.severityText]),
    [
      [13, "WARN"],
      [13, "WARN"],
    ],
  );
  assert.deepEqual(records[1]?.attributes, { "lucidio.type": "gap", "lucidio.product": "chatgpt-webapp" });
});

test("the resource and the scope are those of the run that wrote the lines: its ID and its app version", async () => {
  const { exporter, transport } = fakeExporter();

  await exporter.export(destination, batchOf(promptLine), new AbortController().signal);

  const [record] = sentLogs(transport).records;
  assert.deepEqual(record?.resource, { "service.name": "lucidio-app", "service.version": "0.1.0", "service.instance.id": run.id });
  assert.deepEqual(record?.scope, { name: "lucidio-app", version: "0.1.0" });
});

test("with no app version of the run, the resource has no service.version and the scope has no version", async () => {
  const { exporter, transport } = fakeExporter();

  await exporter.export(destination, { run: { id: run.id, appVersion: undefined }, lines: [JSON.stringify(promptLine)] }, new AbortController().signal);

  const [record] = sentLogs(transport).records;
  assert.deepEqual(record?.resource, { "service.name": "lucidio-app", "service.instance.id": run.id });
  assert.deepEqual(record?.scope, { name: "lucidio-app", version: undefined });
});

test("a line that is not a JSON object of the event log goes as it is, with no time and no attributes", async () => {
  const { exporter, transport } = fakeExporter();

  await exporter.export(destination, { run, lines: ["not JSON", "[1,2]", '{"time":"yesterday","type":7}'] }, new AbortController().signal);

  const logs = sentLogs(transport);
  assert.deepEqual(logs.problems, []);
  assert.deepEqual(
    logs.records.map((record) => [record.body, record.timeUnixNano, record.severityNumber, record.attributes]),
    [
      ["not JSON", undefined, 9, {}],
      ["[1,2]", undefined, 9, {}],
      ['{"time":"yesterday","type":7}', undefined, 9, {}],
    ],
  );
});

// In the JSON form of protobuf, null is the default value of each field: a null partialSuccess is the same as no partialSuccess.
test("200 with an empty body, or a JSON object with no refused records, is a full success", async () => {
  const bodies = [
    "",
    "  \n",
    "{}",
    '{"partialSuccess":{}}',
    '{"partialSuccess":null}',
    '{"partialSuccess":{"rejectedLogRecords":0}}',
    '{"partialSuccess":{"rejectedLogRecords":null}}',
    '{"partialSuccess":{"rejectedLogRecords":"0","errorMessage":""}}',
  ];

  for (const body of bodies) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(200, body)), { kind: "accepted", refusedRecords: 0 }, body);
  }
});

test("200 with refused records gives their count, as a number or a decimal string, but not more than the lines of the request", async () => {
  const answers: [body: string, refused: number][] = [
    ['{"partialSuccess":{"rejectedLogRecords":1,"errorMessage":"one record is too old"}}', 1],
    ['{"partialSuccess":{"rejectedLogRecords":"2"}}', 2],
    ['{"partialSuccess":{"rejectedLogRecords":3}}', 2],
    ['{"partialSuccess":{"rejectedLogRecords":"18446744073709551615"}}', 2],
  ];

  for (const [body, refused] of answers) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(200, body)), { kind: "accepted", refusedRecords: refused }, body);
  }
});

test("200 with another body, for example an HTML page of a proxy, is not an answer of OTLP: try again later", async () => {
  const bodies = [
    "<!doctype html><title>Sign in to the network</title>",
    "[]",
    '"ok"',
    "null",
    '{"partialSuccess":[]}',
    '{"partialSuccess":{"rejectedLogRecords":-1}}',
    '{"partialSuccess":{"rejectedLogRecords":1.5}}',
    '{"partialSuccess":{"rejectedLogRecords":"one"}}',
    '{"partialSuccess":{"rejectedLogRecords":true}}',
  ];

  for (const body of bodies) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(200, body, "5")), { kind: "try-again", retryAfterMs: undefined }, body);
  }
});

test("no answer, a redirect, or a status of success other than 200: try again later, as after a lost connection", async () => {
  const answers = [FakeLogTransport.noConnection(), ...[301, 302, 303, 307, 308, 201, 202, 204].map((status) => FakeLogTransport.answer(status, "{}", "5"))];

  for (const answer of answers) {
    assert.deepEqual(await resultOf(answer), { kind: "try-again", retryAfterMs: undefined }, answer instanceof Error ? answer.message : String(answer.status));
  }
});

test("408, 429, 502, 503 and 504: try again later, after the time of Retry-After when the answer has one", async () => {
  for (const status of [408, 429, 502, 503, 504]) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(status)), { kind: "try-again", retryAfterMs: undefined }, String(status));
    assert.deepEqual(await resultOf(FakeLogTransport.answer(status, "", "7")), { kind: "try-again", retryAfterMs: 7000 }, String(status));
  }
});

test("Retry-After can be a number of seconds or an HTTP date; a date in the past is 0, and another value is no Retry-After", async () => {
  const values: [retryAfter: string, wait: number | undefined][] = [
    ["0", 0],
    [" 120 ", 120_000],
    ["Tue, 08 Dec 2026 10:00:30 GMT", 30_000],
    ["Tue, 08 Dec 2026 09:59:00 GMT", 0],
    ["soon", undefined],
    ["-5", undefined],
    ["", undefined],
  ];

  for (const [retryAfter, wait] of values) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(503, "", retryAfter)), { kind: "try-again", retryAfterMs: wait }, retryAfter);
  }
});

test("401, 403, 404, 405, 415, another 4xx, 500 and another 5xx: stop, with the status", async () => {
  for (const status of [401, 403, 404, 405, 415, 418, 422, 499, 500, 501, 505, 599]) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(status, "{}", "5")), { kind: "stop", status }, String(status));
  }
});

test("400 and 413: OTEL refused the request, which must not go again", async () => {
  for (const status of [400, 413]) {
    assert.deepEqual(await resultOf(FakeLogTransport.answer(status)), { kind: "refused", status }, String(status));
  }
});

test("can reach the address when the transport is online, and always an address on the laptop, because a collector on the laptop needs no network", () => {
  const { exporter, transport } = fakeExporter();
  const laptop = ["http://localhost:4318/v1/logs", "http://127.0.0.1:4318/v1/logs", "http://[::1]:4318/v1/logs"];

  assert.equal(exporter.canReach(destination), true);
  transport.online = false;
  assert.equal(exporter.canReach(destination), false);
  for (const logsEndpoint of laptop) assert.equal(exporter.canReach({ logsEndpoint, headers: {} }), true, logsEndpoint);
});

/** A test receiver, which stops when the test ends, and an exporter that sends to it through the fetch of the runtime. */
async function startReceiver(t: TestContext): Promise<{ receiver: OtelReceiver; exporter: OtlpLogExporter; send: (batch: LogBatch) => Promise<ExportResult> }> {
  const receiver = await OtelReceiver.start();
  t.after(() => receiver.close());
  const exporter = new OtlpLogExporter(new FetchLogTransport(), "0.2.0");
  const send = (batch: LogBatch): Promise<ExportResult> => exporter.export({ logsEndpoint: receiver.logsEndpoint, headers: { Authorization: key } }, batch, new AbortController().signal);
  return { receiver, exporter, send };
}

test("the test receiver accepts the request: it breaks no rule of OTLP, and the receiver gets each line with the headers of the policy", async (t) => {
  const { receiver, send } = await startReceiver(t);
  const batch = batchOf(promptLine, responseLine, errorLine, gapLine);

  const result = await send(batch);

  assert.deepEqual(result, { kind: "accepted", refusedRecords: 0 });
  assert.deepEqual(receiver.problems, []);
  assert.deepEqual(
    receiver.records.map((record) => record.body),
    batch.lines,
  );
  assert.ok(receiver.requests[0]?.headers.authorization === key, "The request does not have the header value of the policy");
});

test("through the network, the exporter reads a partial success, a Retry-After, an HTML page, a body of more than 64 KiB and a redirect, which the transport does not follow", async (t) => {
  const { receiver, send } = await startReceiver(t);
  receiver.answerNext(
    OtelReceiver.json(200, '{"partialSuccess":{"rejectedLogRecords":"1","errorMessage":"too old"}}'),
    { status: 503, headers: { "Retry-After": "3" } },
    { status: 200, headers: { "Content-Type": "text/html" }, body: "<html>Sign in</html>" },
    // A full success if the transport read all of it: the limit makes it an answer that is not OTLP.
    OtelReceiver.json(200, `${" ".repeat(64 * 1024)}{}`),
    { status: 307, headers: { Location: receiver.addressOf("/moved") } },
  );

  const results = [];
  for (let index = 0; index < 5; index += 1) results.push(await send(batchOf(promptLine)));

  assert.deepEqual(results, [
    { kind: "accepted", refusedRecords: 1 },
    { kind: "try-again", retryAfterMs: 3000 },
    { kind: "try-again", retryAfterMs: undefined },
    { kind: "try-again", retryAfterMs: undefined },
    { kind: "try-again", retryAfterMs: undefined },
  ]);
  assert.deepEqual(
    receiver.requests.map((request) => request.target),
    ["/v1/logs", "/v1/logs", "/v1/logs", "/v1/logs", "/v1/logs"],
  );
});
