import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord, PolicyResult } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ObserveModePolicy } from "../../src/lucidio-app/policy/observe-mode-policy.ts";
import type { Policy } from "../../src/lucidio-app/policy/policy.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

const stamp = { formatVersion: 1, time: "2026-12-07T10:15:00.000Z", product: "chatgpt", source: "browser", user: "alex@example.com" } as const;
const threadId = "11111111-1111-4111-8111-111111111111";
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
class FakePolicy implements Pick<Policy, "checkModel"> {
  readonly calls: [product: string, model: string | undefined][] = [];

  constructor(private readonly result: PolicyResult) {}

  checkModel(product: "chatgpt", model: string | undefined): PolicyResult {
    this.calls.push([product, model]);
    return this.result;
  }
}

const wouldBlock: PolicyResult = { decision: "would-block", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" };

test("with no policy, each line goes to the event log as it is, with no policy field", () => {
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
  assert.deepEqual(checks.calls, [["chatgpt", "gpt-6-pro"]]);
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
  assert.deepEqual(checks.calls, [["chatgpt", undefined]]);
});

test("with a policy, only prompt lines get the policy field: the other lines go to the event log as they are", () => {
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  const checks = new FakePolicy(wouldBlock);
  policy.use(checks);

  for (const line of otherLines) policy.write(line);

  assert.deepEqual(log.records, otherLines);
  assert.deepEqual(checks.calls, []);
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
