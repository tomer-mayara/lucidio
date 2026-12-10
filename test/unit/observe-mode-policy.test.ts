import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord, PolicyResult, Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ObserveModePolicy, type ObservedPolicy } from "../../src/lucidio-app/policy/observe-mode-policy.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

const stamp = { formatVersion: 2, time: "2026-12-07T10:15:00.000Z", product: "chatgpt-webapp", source: "browser", user: "alex@example.com" } as const;
const threadId = "11111111-1111-4111-8111-111111111111";
const subagentThreadId = "66666666-6666-4666-8666-666666666601";
const prompt = { ...stamp, seq: 1, type: "prompt", threadId, messageId: "22222222-2222-4222-8222-222222222201", model: "gpt-6-pro", text: "Hello" } satisfies CaptureRecord;

/** One line of each type that is not a prompt. */
const otherLines: readonly CaptureRecord[] = [
  { ...stamp, seq: 2, type: "attachment", threadId, messageId: "22222222-2222-4222-8222-222222222201", files: [{ name: "notes.txt" }] },
  { ...stamp, seq: 3, type: "response", threadId, text: "Hi", complete: true },
  { ...stamp, seq: 4, type: "tool-call", threadId, tool: "web.run", input: "weather" },
  { ...stamp, seq: 5, type: "tool-response", threadId, tool: "web.run", output: "cloudy" },
  { ...stamp, seq: 6, type: "thinking", threadId, kind: "note", text: "Thinking" },
  { ...stamp, seq: 7, type: "file-upload", name: "notes.txt", sizeBytes: 12 },
  { ...stamp, seq: 8, type: "error", category: "network", endpoint: "POST https://chatgpt.com/backend-api/f/conversation" },
  { ...stamp, seq: 9, type: "gap", reason: "capture-stopped", message: "The capture stopped." },
];

/** A fake policy: its check 2 gives `result`, and it keeps the product and the model of each call. */
class FakePolicy implements ObservedPolicy {
  readonly calls: [product: string, model: string | undefined][] = [];

  constructor(
    private readonly result: PolicyResult,
    /** The settings of the records. The default keeps the text, as a policy file with no `records` does. */
    readonly records: ObservedPolicy["records"] = { text: true },
  ) {}

  checkModel(product: Product, model: string | undefined): PolicyResult {
    this.calls.push([product, model]);
    return this.result;
  }
}

const wouldBlock: PolicyResult = { decision: "would-block", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" };

/** A new `ObserveModePolicy` with a policy that turns off the text (rule 7), and its event log. */
function textOff(): { policy: ObserveModePolicy; log: RecordingRecordSink } {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  policy.use(new FakePolicy(wouldBlock, { text: false }));
  return { policy, log };
}

test("with no policy, each line goes to the event log as it is: with its text, and with no policy field", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);

  for (const line of [prompt, ...otherLines]) policy.write(line);

  assert.deepEqual(log.records, [prompt, ...otherLines]);
  for (const [index, line] of log.records.entries()) assert.equal(line, [prompt, ...otherLines][index]);
});

test("with a policy, a prompt line gets the result of check 2 for its product and model, and keeps its other fields", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  const checks = new FakePolicy(wouldBlock);
  policy.use(checks);

  policy.write(prompt);

  assert.deepEqual(log.records, [{ ...prompt, policy: wouldBlock }]);
  assert.deepEqual(checks.calls, [["chatgpt-webapp", "gpt-6-pro"]]);
  assert.equal(Object.hasOwn(prompt, "policy"), false, "The line of the reader changed");
});

test("a prompt line with no model goes to check 2 with no model", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  const permit: PolicyResult = { decision: "permit", policyId: "finance-2026-12-07" };
  const checks = new FakePolicy(permit);
  policy.use(checks);
  const { model, ...noModel } = prompt;
  assert.equal(model, "gpt-6-pro");

  policy.write(noModel);

  assert.deepEqual(log.records, [{ ...noModel, policy: permit }]);
  assert.deepEqual(checks.calls, [["chatgpt-webapp", undefined]]);
});

test("with a policy that keeps the text, only prompt lines get the policy field: the other lines go to the event log as they are", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  const checks = new FakePolicy(wouldBlock);
  policy.use(checks);

  for (const line of otherLines) policy.write(line);

  assert.deepEqual(log.records, otherLines);
  assert.deepEqual(checks.calls, []);
});

test("when the policy turns off the text, a prompt line loses its text, says that the policy removed it, and keeps the model and the policy decision", () => {
  const { policy, log } = textOff();
  const { text, ...noText } = prompt;
  assert.equal(text, "Hello");

  policy.write(prompt);

  assert.deepEqual(log.records, [{ ...noText, policy: wouldBlock, textRemoved: true }]);
});

test("when the policy turns off the text, response, thinking, tool-call and tool-response lines lose their text, and say that the policy removed it", () => {
  const { policy, log } = textOff();
  const lines: readonly CaptureRecord[] = [
    { ...stamp, seq: 2, type: "thinking", threadId, kind: "thought", text: "Compared the salary with the median" },
    { ...stamp, seq: 3, type: "tool-call", threadId, tool: "python", input: "print(5000 / 4800)" },
    { ...stamp, seq: 4, type: "tool-response", threadId, tool: "python", output: "1.0416666666666667" },
    { ...stamp, seq: 5, type: "response", threadId: subagentThreadId, parentThreadId: threadId, text: "The story is clear.", complete: true },
  ];

  for (const line of lines) policy.write(line);

  assert.deepEqual(log.records, [
    { ...stamp, seq: 2, type: "thinking", threadId, kind: "thought", textRemoved: true },
    { ...stamp, seq: 3, type: "tool-call", threadId, tool: "python", textRemoved: true },
    { ...stamp, seq: 4, type: "tool-response", threadId, tool: "python", textRemoved: true },
    { ...stamp, seq: 5, type: "response", threadId: subagentThreadId, parentThreadId: threadId, complete: true, textRemoved: true },
  ]);
});

test("when the policy turns off the text, attachment, file-upload, error and gap lines do not change: file names, sizes and media types stay", () => {
  const { policy, log } = textOff();
  const lines: readonly CaptureRecord[] = [
    { ...stamp, seq: 2, type: "attachment", threadId, messageId: "22222222-2222-4222-8222-222222222201", files: [{ name: "salaries.csv", fileId: "file-AbC123" }] },
    { ...stamp, seq: 3, type: "file-upload", fileId: "file-AbC123", name: "salaries.csv", sizeBytes: 2048, mediaType: "text/csv" },
    { ...stamp, seq: 4, type: "error", threadId, category: "network", endpoint: "POST https://chatgpt.com/backend-api/f/conversation", detail: "net::ERR_CONNECTION_RESET" },
    { ...stamp, seq: 5, type: "gap", reason: "unreadable-response", message: "The answer stream has no message.", threadId },
  ];

  for (const line of lines) policy.write(line);

  assert.deepEqual(log.records, lines);
});

test("when the policy turns off the text, a line with no text does not say that the policy removed the text", () => {
  const { policy, log } = textOff();
  const { text, ...newAnswer } = prompt;
  assert.equal(text, "Hello");
  const lines: readonly CaptureRecord[] = [
    // The prompt line of a new answer to the same prompt has no text.
    { ...newAnswer, seq: 2 },
    // ChatGPT does not send the input of its web search.
    { ...stamp, seq: 3, type: "tool-call", threadId, tool: "web.run" },
    // The end of a subagent has no output.
    { ...stamp, seq: 4, type: "tool-response", threadId, tool: "subagent", subagent: "/root/story_review", subagentThreadId },
  ];

  for (const line of lines) policy.write(line);

  assert.deepEqual(log.records, [{ ...newAnswer, seq: 2, policy: wouldBlock }, ...lines.slice(1)]);
});

test("when the policy turns off the text, an empty text also goes, and the line says that the policy removed it", () => {
  const { policy, log } = textOff();
  const { text, ...noText } = prompt;
  assert.equal(text, "Hello");

  policy.write({ ...prompt, text: "" });
  policy.write({ ...stamp, seq: 2, type: "response", threadId, text: "", complete: false });

  assert.deepEqual(log.records, [
    { ...noText, policy: wouldBlock, textRemoved: true },
    { ...stamp, seq: 2, type: "response", threadId, complete: false, textRemoved: true },
  ]);
});

test("when the policy turns off the text, the line of the reader does not change", () => {
  const { policy } = textOff();
  const output = { ...stamp, seq: 2, type: "tool-response", threadId, tool: "web.run", output: "cloudy" } satisfies CaptureRecord;

  policy.write(prompt);
  policy.write(output);

  assert.deepEqual([prompt.text, output.output], ["Hello", "cloudy"]);
  assert.equal(Object.hasOwn(prompt, "textRemoved") || Object.hasOwn(output, "textRemoved"), false, "The line of the reader changed");
});

test("a new text setting applies from the next line, and does not change the lines before it", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  const answer = { ...stamp, seq: 1, type: "response", threadId, text: "Hi", complete: true } satisfies CaptureRecord;
  const { text, ...noText } = answer;
  assert.equal(text, "Hi");

  policy.write(answer);
  policy.use(new FakePolicy(wouldBlock, { text: false }));
  policy.write({ ...answer, seq: 2 });
  policy.use(new FakePolicy(wouldBlock, { text: true }));
  policy.write({ ...answer, seq: 3 });

  assert.deepEqual(log.records, [answer, { ...noText, seq: 2, textRemoved: true }, { ...answer, seq: 3 }]);
});

test("a new policy applies from the next line", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  const next: PolicyResult = { decision: "permit", rule: "finance-chatgpt-models", policyId: "finance-2026-12-08" };

  policy.write(prompt);
  policy.use(new FakePolicy(wouldBlock));
  policy.write({ ...prompt, seq: 2 });
  policy.use(new FakePolicy(next));
  policy.write({ ...prompt, seq: 3 });

  assert.deepEqual(log.records, [prompt, { ...prompt, seq: 2, policy: wouldBlock }, { ...prompt, seq: 3, policy: next }]);
});

test("an error of the event log goes to the writer of the line", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  policy.use(new FakePolicy(wouldBlock));
  log.failWith(new Error("The event log is closed."));

  assert.throws(() => policy.write(prompt), /The event log is closed/);
});
