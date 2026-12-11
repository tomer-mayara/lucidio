import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { CollectorFile } from "../fixtures/otel-collector/collector-file.ts";
import { ExpectedRecords } from "../fixtures/otel-collector/expected-records.ts";
import type { OtlpRecord } from "../fixtures/otlp-logs-json.ts";

// What the manual check with the OpenTelemetry Collector reads from the file of the Collector, and how
// it compares each record with rule 10 (plan of the policy file and the OTEL records, item 7). All values
// here are fake.

const run = { id: "9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86", appVersion: "0.1.0" };
const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "alex@example.com" } as const;
const threadId = "11111111-1111-4111-8111-111111111111";
const prompt: CaptureRecord = { ...base, time: "2026-12-01T14:03:07.412Z", seq: 1, type: "prompt", threadId, model: "gpt-6-2", text: "Zwölf € <b>&</b>" };
const gap: CaptureRecord = { ...base, time: "2026-12-01T14:11:02.540Z", seq: 2, user: "unknown", type: "gap", reason: "capture-stopped", message: "The page crashed." };
const lines = [JSON.stringify(prompt), JSON.stringify(gap)];

/** The records of rule 10 for the prompt line and the gap line. */
function ruleTenRecords(): OtlpRecord[] {
  const resource = { "service.name": "lucidio-app", "service.version": "0.1.0", "service.instance.id": run.id };
  const scope = { name: "lucidio-app", version: "0.1.0" };
  return [
    {
      body: lines[0],
      timeUnixNano: "1796133787412000000",
      severityNumber: 9,
      severityText: "INFO",
      attributes: { "lucidio.type": "prompt", "user.email": "alex@example.com", "lucidio.product": "chatgpt-webapp" },
      resource,
      scope,
    },
    { body: lines[1], timeUnixNano: "1796134262540000000", severityNumber: 13, severityText: "WARN", attributes: { "lucidio.type": "gap", "lucidio.product": "chatgpt-webapp" }, resource, scope },
  ];
}

/** The records of rule 10, with a change to the record at this index. */
function withChange(index: number, change: Partial<OtlpRecord>): OtlpRecord[] {
  return ruleTenRecords().map((record, at) => (at === index ? { ...record, ...change } : record));
}

/** One export of the file exporter: an `ExportLogsServiceRequest` in JSON, on one line. */
function exportLine(bodies: readonly string[], recordFields: Record<string, unknown> = {}): string {
  const logRecords = bodies.map((body) => ({ timeUnixNano: "1796133787412000000", severityNumber: 9, severityText: "INFO", body: { stringValue: body }, ...recordFields }));
  const resource = { attributes: [{ key: "service.name", value: { stringValue: "lucidio-app" } }] };
  return JSON.stringify({ resourceLogs: [{ resource, scopeLogs: [{ scope: { name: "lucidio-app", version: "0.1.0" }, logRecords }] }] });
}

test("the file of the Collector has one export on each line: the reader gives the records of each export, in their order", () => {
  const output = CollectorFile.read(`${exportLine(["one", "two"])}\n${exportLine(["three"])}\n`);

  assert.equal(output.exports, 2);
  assert.deepEqual(
    output.records.map((record) => record.body),
    ["one", "two", "three"],
  );
  assert.deepEqual(output.records[2]?.resource, { "service.name": "lucidio-app" });
  assert.deepEqual(output.records[2]?.scope, { name: "lucidio-app", version: "0.1.0" });
  assert.deepEqual(output.problems, []);
  assert.deepEqual(output.recordFields, ["body", "severityNumber", "severityText", "timeUnixNano"]);
});

test("the reader gives each field name of the records, and each problem of an export against the OTLP rules of the test receiver", () => {
  const output = CollectorFile.read(`${exportLine(["one"], { observedTimeUnixNano: 5, flags: 0 })}\nnot JSON\n${JSON.stringify({ resourceLogs: [] })}\n`);

  assert.equal(output.exports, 3);
  assert.deepEqual(output.recordFields, ["body", "flags", "observedTimeUnixNano", "severityNumber", "severityText", "timeUnixNano"]);
  assert.deepEqual(output.problems, [
    "export 1: O2: resourceLogs[0].scopeLogs[0].logRecords[0].observedTimeUnixNano must be a 64-bit integer as a decimal string",
    "export 2 is not JSON",
    "export 3: O9: the request has no log record",
  ]);
});

test("an empty file has no export and no record", () => {
  assert.deepEqual(CollectorFile.read(""), { exports: 0, records: [], problems: [], recordFields: [] });
});

test("records that follow rule 10 for each line of the send buffer have no problem", () => {
  const expected = new ExpectedRecords(lines, run);
  const records = ruleTenRecords();

  for (const problems of [expected.bodies(records), expected.times(records), expected.severities(records), expected.attributes(records), expected.resources(records), expected.scopes(records)]) {
    assert.deepEqual(problems, []);
  }
});

test("the bodies must be the lines of the send buffer, as they are, in their order, one record for each line", () => {
  const expected = new ExpectedRecords(lines, run);
  const [first, second] = ruleTenRecords();
  assert.ok(first !== undefined && second !== undefined);

  assert.deepEqual(expected.bodies([second, first]), ["record 1: the body is not line 1 of the send buffer", "record 2: the body is not line 2 of the send buffer"]);
  assert.deepEqual(expected.bodies([first]), ["the Collector has 1 record for 2 lines"]);
  assert.deepEqual(expected.bodies([first, second, first]), ["the Collector has 3 records for 2 lines"]);
  assert.deepEqual(expected.bodies(withChange(0, { body: `${lines[0]}\n` })), ["record 1: the body is not line 1 of the send buffer"]);
  assert.deepEqual(expected.bodies(withChange(1, { body: undefined })), ["record 2: the body is not line 2 of the send buffer"]);
});

test("timeUnixNano must be the time of the line in ns, as a decimal string", () => {
  const expected = new ExpectedRecords(lines, run);

  assert.deepEqual(expected.times(withChange(0, { timeUnixNano: "1796133787412" })), ["record 1: timeUnixNano is 1796133787412, not 1796133787412000000"]);
  assert.deepEqual(expected.times(withChange(1, { timeUnixNano: undefined })), ["record 2: timeUnixNano is absent, not 1796134262540000000"]);
});

test("the severity must be 13 WARN for error and gap lines, and 9 INFO for the other lines", () => {
  const expected = new ExpectedRecords(lines, run);

  assert.deepEqual(expected.severities(withChange(1, { severityNumber: 9, severityText: "INFO" })), ["record 2: the severity is 9 INFO, not 13 WARN"]);
  assert.deepEqual(expected.severities(withChange(0, { severityText: "Info" })), ["record 1: the severity is 9 Info, not 9 INFO"]);
  assert.deepEqual(expected.severities(withChange(0, { severityNumber: undefined, severityText: undefined })), ["record 1: the severity is absent absent, not 9 INFO"]);
});

test("the attributes must be lucidio.type, user.email and lucidio.product, with no user.email for the user unknown, and no other attribute", () => {
  const expected = new ExpectedRecords(lines, run);
  const gapAttributes = { "lucidio.type": "gap", "lucidio.product": "chatgpt-webapp" };

  assert.deepEqual(expected.attributes(withChange(1, { attributes: { ...gapAttributes, "user.email": "unknown" } })), [
    'record 2: the attributes are {"lucidio.type":"gap","lucidio.product":"chatgpt-webapp","user.email":"unknown"}, not {"lucidio.type":"gap","lucidio.product":"chatgpt-webapp"}',
  ]);
  assert.deepEqual(expected.attributes(withChange(1, { attributes: { ...gapAttributes, "lucidio.other": "x" } })).length, 1);
  assert.deepEqual(expected.attributes(withChange(0, { attributes: { "lucidio.type": "prompt", "lucidio.product": "chatgpt-webapp" } })).length, 1);
  // The order of the attributes is not a rule.
  assert.deepEqual(expected.attributes(withChange(1, { attributes: { "lucidio.product": "chatgpt-webapp", "lucidio.type": "gap" } })), []);
});

test("the resource must have service.name, service.version and service.instance.id of the run, and no other attribute", () => {
  const expected = new ExpectedRecords(lines, run);
  const resource = { "service.name": "lucidio-app", "service.version": "0.1.0", "service.instance.id": run.id };

  assert.deepEqual(expected.resources(withChange(0, { resource: { ...resource, "service.version": "0.0.9" } })).length, 1);
  assert.deepEqual(expected.resources(withChange(0, { resource: { ...resource, "host.name": "laptop" } })).length, 1);
  assert.match(expected.resources(withChange(1, { resource: { "service.name": "lucidio-app" } }))[0] ?? "", /^record 2: the resource is \{"service\.name":"lucidio-app"\}, not /);
});

test("the scope must have the name lucidio-app and the version of the app", () => {
  const expected = new ExpectedRecords(lines, run);

  assert.deepEqual(expected.scopes(withChange(1, { scope: { name: "lucidio-app", version: undefined } })), ["record 2: the scope is lucidio-app absent, not lucidio-app 0.1.0"]);
  assert.deepEqual(expected.scopes(withChange(0, { scope: { name: "otelcol", version: "0.1.0" } })), ["record 1: the scope is otelcol 0.1.0, not lucidio-app 0.1.0"]);
});
