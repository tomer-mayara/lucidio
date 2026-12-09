import assert from "node:assert/strict";
import { test } from "node:test";
import type { OtlpRecord } from "../fixtures/otlp-logs-json.ts";
import { OtlpRecordText } from "../fixtures/otlp-record-text.ts";

// A step of policy-and-otel.feature looks for the text of a prompt in the records of the test receiver. It must not
// find the text in a number of the record. The exporter writes timeUnixNano as the time in ms and six zeros (rule 10).
// Thus each record with a time in ms that ends in 5 has "5000" in timeUnixNano.

/** A prompt line after the sender removed its text (P12). */
const body = JSON.stringify({
  formatVersion: 1,
  time: "2026-12-09T03:37:42.125Z",
  product: "chatgpt",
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
  attributes: { "lucidio.type": "prompt", "user.email": "alex@example.com", "lucidio.product": "chatgpt" },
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
