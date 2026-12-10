import assert from "node:assert/strict";
import { test } from "node:test";
import type { OtlpRecord } from "../fixtures/otlp-logs-json.ts";
import { OtlpRecordText } from "../fixtures/otlp-record-text.ts";

// A step of policy-and-otel.feature looks for the text of a prompt in the records of the test receiver. It must not
// find the text in a number of the record. The exporter writes timeUnixNano as the time in ms and six zeros (rule 10).
// Thus each record with a time in ms that ends in 5 has "5000" in timeUnixNano.

/** A prompt line after the sender removed its text (P12). */
const body = JSON.stringify({
  formatVersion: 2,
  time: "2026-12-09T03:37:42.125Z",
  product: "chatgpt-webapp",
  source: "browser",
  seq: 1,
  type: "prompt",
  threadId: "33333333-3333-4333-8333-333333333333",
  textRemoved: true,
});

/** A record of the test receiver, with the time of the line in ns as the exporter writes it. */
const record: OtlpRecord = {
  body,
  timeUnixNano: String(BigInt(Date.parse("2026-12-09T03:37:42.125Z")) * 1_000_000n),
  severityNumber: 9,
  severityText: "INFO",
  attributes: { "lucidio.type": "prompt", "user.email": "alex@example.com", "lucidio.product": "chatgpt-webapp" },
  resource: { "service.name": "lucidio" },
  scope: { name: "lucidio", version: "0.1.0" },
};

test("a time in ms that ends in 5 puts 5000 in timeUnixNano, and has() does not find 5000 there", () => {
  assert.equal(record.timeUnixNano, "1796787462125000000");
  assert.equal(OtlpRecordText.has(record, "5000"), false);
});

test("has() does not find a text in severityNumber", () => {
  assert.equal(OtlpRecordText.has({ ...record, severityNumber: 5000 }, "5000"), false);
});

test("has() finds a text in the body", () => {
  const withText = { ...record, body: JSON.stringify({ type: "prompt", text: "My salary is 5000" }) };
  assert.equal(OtlpRecordText.has(withText, "My salary is 5000"), true);
});

// JSON.stringify() writes a quote, a backslash and a line end with a backslash before them. The search must find the text as the line has it.
test("has() finds a text with a quote, a backslash or a line end in the body", () => {
  const texts = ['My "salary" is 5000', "C:\\Salaries\\2026.xlsx", "My salary\nis 5000", "Tab\tand \u0001 control"];
  assert.deepEqual(
    texts.map((text) => OtlpRecordText.has({ ...record, body: JSON.stringify({ type: "prompt", text }) }, text)),
    texts.map(() => true),
  );
});

test("has() finds a text in each key and each string of the body, at each depth and in a list", () => {
  const text = "My salary is 5000";
  const bodies = [{ [text]: 1 }, { tool: { input: text } }, { items: ["a", { note: text }] }, [text], text];
  assert.deepEqual(
    bodies.map((value) => OtlpRecordText.has({ ...record, body: JSON.stringify(value) }, text)),
    bodies.map(() => true),
  );
});

test("has() does not find a text in a number of the body, but finds it in a string of the body", () => {
  assert.equal(OtlpRecordText.has({ ...record, body: JSON.stringify({ seq: 5000, size: 1.5e3 }) }, "5000"), false);
  assert.equal(OtlpRecordText.has({ ...record, body: JSON.stringify({ seq: 1, fileId: "file-5000" }) }, "5000"), true);
});

test("has() reads a body that is not JSON, or that is a JSON number, true, false or null, as it is", () => {
  const bodies = ["My salary is 5000", '{"text":"My salary is 5000"', "5000", "true", "null"];
  assert.deepEqual(
    bodies.map((body) => OtlpRecordText.has({ ...record, body }, body.replace('{"text":"', ""))),
    bodies.map(() => true),
  );
});

test("has() finds a text in the severity text, in a key or a value of an attribute or of a resource attribute, and in the scope", () => {
  const text = "My salary is 5000";
  const places: readonly OtlpRecord[] = [
    { ...record, severityText: text },
    { ...record, attributes: { ...record.attributes, [text]: "prompt" } },
    { ...record, attributes: { ...record.attributes, "lucidio.note": text } },
    { ...record, resource: { [text]: "lucidio" } },
    { ...record, resource: { "service.name": text } },
    { ...record, scope: { name: text, version: "0.1.0" } },
    { ...record, scope: { name: "lucidio", version: text } },
  ];
  assert.deepEqual(
    places.map((place) => OtlpRecordText.has(place, text)),
    places.map(() => true),
  );
});

test("has() does not find a text that the record does not have", () => {
  assert.equal(OtlpRecordText.has(record, "My salary is 5000"), false);
});
