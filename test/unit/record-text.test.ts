import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordText } from "../../src/lucidio-app/audit-log/record-text.ts";

// The tests of ObserveModePolicy check the removal from a line before the line goes to the send buffer: RecordText.removedFrom().
// These tests check the removal from a line of the send buffer, before the line goes to OTEL: RecordText.removedFromLine().

const stamp = { formatVersion: 2, time: "2026-12-08T09:00:00.000Z", product: "chatgpt-webapp", source: "browser", user: "alex@example.com" } as const;
const threadId = "33333333-3333-4333-8333-333333333333";
const prompt = { ...stamp, seq: 1, type: "prompt", threadId, messageId: "44444444-4444-4444-8444-444444444401", model: "gpt-6-2", text: "My salary is 5000" } satisfies CaptureRecord;

/** A line of each type that has text from the traffic, as the app writes it with no policy. */
const withText: readonly CaptureRecord[] = [
  prompt,
  { ...stamp, seq: 2, type: "thinking", threadId, kind: "note", text: "I'll compare the salary." },
  { ...stamp, seq: 3, type: "tool-call", threadId, tool: "python", input: "print(5000 - 4800)" },
  { ...stamp, seq: 4, type: "tool-response", threadId, tool: "python", output: "200" },
  { ...stamp, seq: 5, type: "response", threadId, text: "The salary is 200 more than the median.", complete: true },
];

test("a line that is not JSON goes as it is", () => {
  for (const line of ["", "not a line of the app", '{"type":"prompt","text":"My salary is 5000"', "{'type':'prompt','text':'My salary is 5000'}"]) {
    assert.equal(RecordText.removedFromLine(line), line);
  }
});

test("a JSON value that is not an object goes as it is, also a list that has a line with text", () => {
  for (const line of [JSON.stringify([prompt]), '"My salary is 5000"', "5000", "true", "null"]) assert.equal(RecordText.removedFromLine(line), line);
});

test("a prompt line loses its text, and gets textRemoved: true as its last field; the other fields keep their order", () => {
  assert.equal(
    RecordText.removedFromLine(JSON.stringify(prompt)),
    '{"formatVersion":2,"time":"2026-12-08T09:00:00.000Z","product":"chatgpt-webapp","source":"browser","user":"alex@example.com","seq":1,' +
      '"type":"prompt","threadId":"33333333-3333-4333-8333-333333333333","messageId":"44444444-4444-4444-8444-444444444401","model":"gpt-6-2","textRemoved":true}',
  );
});

test("each line with text from the traffic becomes the line that the app writes when the policy turns off the text, byte for byte", () => {
  for (const record of withText) {
    const line = RecordText.removedFromLine(JSON.stringify(record));

    assert.equal(line, JSON.stringify(RecordText.removedFrom(record)), `The ${record.type} line is not the line of the app`);
    assert.equal(/"(text|input|output)":/.test(line), false, `The ${record.type} line still has its text`);
    assert.ok(line.endsWith(',"textRemoved":true}'), `The ${record.type} line does not end with textRemoved`);
  }
});

test("an empty text also goes, and the line says that the policy removed it", () => {
  const { text, ...noText } = prompt;
  assert.equal(text, "My salary is 5000");
  const emptyAnswer = { ...stamp, seq: 2, type: "response", threadId, text: "", complete: false } satisfies CaptureRecord;
  const { text: emptyText, ...answerNoText } = emptyAnswer;
  assert.equal(emptyText, "");

  assert.equal(RecordText.removedFromLine(JSON.stringify({ ...prompt, text: "" })), JSON.stringify({ ...noText, textRemoved: true }));
  assert.equal(RecordText.removedFromLine(JSON.stringify(emptyAnswer)), JSON.stringify({ ...answerNoText, textRemoved: true }));
});

test("a prompt line of a policy that kept the text keeps its policy decision: textRemoved comes after it", () => {
  const decided = { ...prompt, policy: { decision: "would-block", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" } } satisfies CaptureRecord;
  const { text, ...noText } = decided;
  assert.equal(text, "My salary is 5000");

  const line = RecordText.removedFromLine(JSON.stringify(decided));

  assert.equal(line, JSON.stringify({ ...noText, textRemoved: true }));
  assert.equal(line, JSON.stringify(RecordText.removedFrom(decided)));
});

test("a line with no text field for its type goes as it is: a line that already says that the policy removed the text, a gap line, a line with no text", () => {
  const lines = [
    JSON.stringify(RecordText.removedFrom(prompt)),
    JSON.stringify({ ...stamp, seq: 6, type: "gap", reason: "refused-by-otel", message: "OTEL refused the lines. The app does not send them again.", lostLines: 1 }),
    // ChatGPT does not send the input of its web search.
    JSON.stringify({ ...stamp, seq: 7, type: "tool-call", threadId, tool: "web.run" }),
    JSON.stringify({ ...stamp, seq: 8, type: "file-upload", name: "salaries.csv", sizeBytes: 2048, mediaType: "text/csv" }),
    // The line goes as it is, also when it is not in the form that the app writes.
    '{ "seq": 9, "type": "gap", "reason": "capture-stopped" }',
    '{"seq":10}',
  ];

  for (const line of lines) assert.equal(RecordText.removedFromLine(line), line);
});
