import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveRecord } from "../fixtures/otel-collector/live-record.ts";
import { LiveSummary } from "../fixtures/otel-collector/live-summary.ts";
import type { OtlpRecord } from "../fixtures/otlp-logs-json.ts";

// What the live helper of item 8 writes about each record that the Collector got, and its summary (plan of
// the policy file and the OTEL records, item 8). The records of the live check have the real
// conversations of the owner. Thus the helper writes only the allowed fields of a line, never a text. All
// values here are fake.

/** The fields of a line of the event log. */
type LineFields = Readonly<Record<string, unknown>>;

const runA = "aaaaaaaa-1111-4111-8111-111111111111";
const runB = "bbbbbbbb-2222-4222-8222-222222222222";
const policy = { decision: "permit", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" } as const;

/** Texts that the helper must never write: each is in a field that the helper does not show. */
const secrets = {
  prompt: "Secret prompt: my salary is 5000",
  answer: "Secret answer about the salary",
  scratchPad: "Secret note of the scratch pad",
  input: "Secret input of the tool",
  output: "Secret output of the tool",
  detail: "net::ERR_SECRET_DETAIL",
  message: "Secret message of the gap",
  fileName: "secret-salaries.xlsx",
  attachedName: "secret-attached.csv",
  email: "alex.secret@example.com",
  header: "Bearer secret-header-value",
  endpoint: "POST https://chatgpt.com/backend-api/secret-path",
  thread: "secret-thread-0001",
  subagent: "/root/secret_subagent",
  plainBody: "not a line: a secret plain body",
  longModel: "a model name with a secret text in it",
} as const;

/** The fields of each line, with the time of `seq`. */
function base(seq: number, user = "alex@example.com"): LineFields {
  return { formatVersion: 2, time: `2026-12-08T19:03:${String(seq % 60).padStart(2, "0")}.412Z`, seq, product: "chatgpt-webapp", source: "browser", user };
}

/** The record of a line, or of a body that is not JSON, as the Collector wrote it by rule 10. */
function record(line: LineFields | string, run = runA, attributes: Readonly<Record<string, string>> = {}): OtlpRecord {
  const fields: LineFields = typeof line === "string" ? {} : line;
  const warn = fields["type"] === "error" || fields["type"] === "gap";
  return {
    body: typeof line === "string" ? line : JSON.stringify(line),
    timeUnixNano: "1796756587412000000",
    severityNumber: warn ? 13 : 9,
    severityText: warn ? "WARN" : "INFO",
    attributes,
    resource: { "service.name": "lucidio-app", "service.version": "0.1.0", "service.instance.id": run },
    scope: { name: "lucidio-app", version: "0.1.0" },
  };
}

/** The line that the helper writes for the record of `line`. */
function shown(line: LineFields | string, run = runA): string {
  return LiveRecord.of(record(line, run)).line();
}

/** A record with a secret in each field that the helper does not show, and in the attributes. */
function secretRecords(): OtlpRecord[] {
  const user = secrets.email;
  const lines: LineFields[] = [
    { ...base(1, user), type: "prompt", threadId: secrets.thread, messageId: "m1", model: "gpt-6-2", text: secrets.prompt, policy },
    { ...base(2, user), type: "thinking", threadId: secrets.thread, kind: "note", text: secrets.scratchPad },
    { ...base(3, user), type: "tool-call", threadId: secrets.thread, tool: "web.run", input: secrets.input },
    { ...base(4, user), type: "tool-response", threadId: secrets.thread, tool: "web.run", output: secrets.output },
    { ...base(5, user), type: "response", threadId: secrets.thread, text: secrets.answer, complete: true },
    { ...base(6, user), type: "file-upload", fileId: "file-1", name: secrets.fileName, sizeBytes: 2048, mediaType: "text/csv" },
    { ...base(7, user), type: "attachment", threadId: secrets.thread, messageId: "m1", files: [{ name: secrets.attachedName, fileId: "file-1" }] },
    { ...base(8, user), type: "error", threadId: secrets.thread, category: "network", endpoint: secrets.endpoint, detail: secrets.detail },
    { ...base(9, user), type: "gap", reason: "log-full", message: secrets.message, lostLines: 3 },
    { ...base(10, user), type: "tool-call", threadId: secrets.thread, tool: "subagent", subagent: secrets.subagent, subagentThreadId: secrets.thread },
    { ...base(11, user), type: "prompt", threadId: secrets.thread, model: secrets.longModel, text: secrets.prompt },
  ];
  const headers = { "user.email": secrets.email, "http.request.header.authorization": secrets.header };
  return [...lines.map((line) => record(line, runA, headers)), record(secrets.plainBody, runA, headers)];
}

/** The result of find lost lines of each run of the summary, in the order of the runs. */
function findLostLines(summary: LiveSummary): string[] {
  return summary.lines().filter((line) => line.startsWith("  Find lost lines: "));
}

/** Checks that no text of `secrets` is in the text. */
function assertNoSecret(text: string): void {
  for (const [name, secret] of Object.entries(secrets)) assert.equal(text.includes(secret), false, `The output has the secret ${name}: ${text}`);
}

test("the line of a record has the time of the line, the run, seq, the type and the severity, and then only the allowed fields", () => {
  assert.equal(
    shown({ ...base(12), type: "prompt", threadId: "t1", messageId: "m1", model: "gpt-6-2", text: "Hello", policy }),
    "2026-12-08T19:03:12.412Z  run aaaaaaaa  seq 12  prompt  INFO  model: gpt-6-2  decision: permit  rule: finance-chatgpt-models  policyId: finance-2026-12-07  user: known",
  );
  assert.equal(
    shown({ ...base(13, "unknown"), type: "gap", reason: "log-full", message: "The send buffer on the laptop was full.", lostLines: 3 }, runB),
    "2026-12-08T19:03:13.412Z  run bbbbbbbb  seq 13  gap  WARN  reason: log-full  lostLines: 3  user: unknown",
  );
  assert.equal(
    shown({ ...base(14), type: "error", threadId: "t1", category: "auth", endpoint: "POST https://chatgpt.com/backend-api/f/conversation", httpStatus: 401 }),
    "2026-12-08T19:03:14.412Z  run aaaaaaaa  seq 14  error  WARN  category: auth  httpStatus: 401  user: known",
  );
  assert.equal(shown({ ...base(15), type: "tool-call", threadId: "t1", tool: "web.run" }), "2026-12-08T19:03:15.412Z  run aaaaaaaa  seq 15  tool-call  INFO  tool: web.run  user: known");
  assert.equal(
    shown({ ...base(16), type: "response", threadId: "t1", complete: true, textRemoved: true }),
    "2026-12-08T19:03:16.412Z  run aaaaaaaa  seq 16  response  INFO  textRemoved: true  user: known",
  );
  assert.equal(
    shown({ ...base(17), type: "prompt", threadId: "t1", model: "gpt-6-pro", policy: { decision: "would-block", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" }, textRemoved: true }),
    "2026-12-08T19:03:17.412Z  run aaaaaaaa  seq 17  prompt  INFO  model: gpt-6-pro  decision: would-block  rule: finance-chatgpt-models  policyId: finance-2026-12-07  textRemoved: true  user: known",
  );
});

test("a prompt with no policy, a decision with no rule, and a gap with no lostLines show only the fields that the line has", () => {
  assert.equal(shown({ ...base(1), type: "prompt", threadId: "t1", text: "Hello" }), "2026-12-08T19:03:01.412Z  run aaaaaaaa  seq 1  prompt  INFO  user: known");
  assert.equal(
    shown({ ...base(2), type: "prompt", threadId: "t1", model: "auto", policy: { decision: "permit", policyId: "finance-2026-12-07" } }),
    "2026-12-08T19:03:02.412Z  run aaaaaaaa  seq 2  prompt  INFO  model: auto  decision: permit  policyId: finance-2026-12-07  user: known",
  );
  assert.equal(
    shown({ ...base(3), type: "gap", reason: "not-available", message: "ChatGPT does not give the task." }),
    "2026-12-08T19:03:03.412Z  run aaaaaaaa  seq 3  gap  WARN  reason: not-available  user: known",
  );
});

test("the helper never writes a text, an input, an output, a detail, a message, a file name, an email, a header value or a body", () => {
  const records = secretRecords();
  const lines = records.map((item) => LiveRecord.of(item).line());
  const summary = new LiveSummary();
  for (const item of records) summary.add(LiveRecord.of(item));

  assert.equal(lines.length, 12);
  for (const text of [...lines, ...summary.lines()]) assertNoSecret(text);
  assert.match(lines[10] ?? "", /  model: \[not shown\]  /);
  assert.match(lines[11] ?? "", /  the body is not a line of the app$/);
});

test("a value that is not a short name is not shown: a long text, spaces, control characters, an email or a time that is not a time", () => {
  const line = shown({
    ...base(5),
    time: "yesterday at noon",
    type: "tool-call",
    threadId: "t1",
    tool: "web.run\u001b[2J",
    category: "x".repeat(65),
    reason: "alex@example.com",
  });

  assert.equal(line, "?  run aaaaaaaa  seq 5  tool-call  INFO  reason: [not shown]  category: [not shown]  tool: [not shown]  user: known");
  assert.equal(line.includes("\u001b"), false);
});

test("a record with no run, no seq and no type shows a question mark in their place", () => {
  const item: OtlpRecord = { ...record({ formatVersion: 2 }), resource: {}, severityText: undefined, severityNumber: undefined, timeUnixNano: undefined };

  assert.equal(LiveRecord.of(item).line(), "?  run ?  seq ?  ?  ?");
});

test("the summary counts the records of each run by type, the prompts by model and decision, the lines with textRemoved and the gap lines by reason", () => {
  const summary = new LiveSummary();
  const lines: LineFields[] = [
    { ...base(1), type: "prompt", threadId: "t1", model: "gpt-6-2", text: "One", policy },
    { ...base(2), type: "response", threadId: "t1", text: "Two", complete: true },
    { ...base(3), type: "prompt", threadId: "t1", model: "gpt-6-pro", policy: { ...policy, decision: "would-block" }, textRemoved: true },
    { ...base(4), type: "response", threadId: "t1", complete: true, textRemoved: true },
    { ...base(5), type: "prompt", threadId: "t1", model: "gpt-6-2", text: "Three", policy },
    { ...base(6), type: "prompt", threadId: "t1", text: "Four" },
    { ...base(7, "unknown"), type: "gap", reason: "not-available", message: "No task." },
    { ...base(8, "unknown"), type: "gap", reason: "not-available", message: "No task." },
    { ...base(9), type: "gap", reason: "refused-by-otel", message: "OTEL refused the lines.", lostLines: 2 },
  ];
  for (const line of lines) summary.add(LiveRecord.of(record(line)));
  summary.add(LiveRecord.of(record({ ...base(1), type: "error", category: "network", endpoint: "POST https://chatgpt.com/x" }, runB)));

  assert.deepEqual(summary.lines(), [
    "Summary: 10 records of 2 runs. A run is the start of its service.instance.id.",
    "Run aaaaaaaa, version 0.1.0: 9 records.",
    "  Records by type: prompt 4, response 2, gap 3.",
    "  Prompt lines by model and decision: gpt-6-2/permit 2, gpt-6-pro/would-block 1, (no model)/(no policy) 1.",
    "  Lines with textRemoved: 2.",
    "  Gap lines by reason: not-available 2, refused-by-otel 1 with lostLines 2.",
    "  Find lost lines: seq 1 to 9, no hole. Holes with no gap line: 0. Lines that came two times or more: 0.",
    "Run bbbbbbbb, version 0.1.0: 1 record.",
    "  Records by type: error 1.",
    "  Prompt lines by model and decision: none.",
    "  Lines with textRemoved: 0.",
    "  Gap lines by reason: none.",
    "  Find lost lines: seq 1 to 1, no hole. Holes with no gap line: 0. Lines that came two times or more: 0.",
  ]);
});

test("find lost lines: the lostLines of the gap lines explain the holes in seq, also a refused-by-otel gap line of a later run", () => {
  const summary = new LiveSummary();
  const add = (line: LineFields, run: string): void => summary.add(LiveRecord.of(record(line, run)));
  const prompt = (seq: number): LineFields => ({ ...base(seq), type: "prompt", threadId: "t1", text: "Hello" });
  // Run A: 4 to 6 did not fit in the send buffer, and OTEL refused 11 and 12. 15 has no gap line.
  for (const seq of [1, 2, 3, 8, 9, 10, 13, 14, 16]) add(prompt(seq), runA);
  add({ ...base(7), type: "gap", reason: "log-full", message: "Full.", lostLines: 3 }, runA);
  // Run B: its gap line counts the 2 lines of run A that OTEL refused.
  add({ ...base(1), type: "gap", reason: "refused-by-otel", message: "Refused.", lostLines: 2 }, runB);
  add(prompt(2), runB);

  assert.deepEqual(findLostLines(summary), [
    "  Find lost lines: seq 1 to 16, 6 holes: 4 to 6, 11 to 12, 15. The lostLines of the gap lines of this run explain 3, and of a later run 2. Holes with no gap line: 1. Lines that came two times or more: 0.",
    "  Find lost lines: seq 1 to 2, no hole. Holes with no gap line: 0. Lines that came two times or more: 0.",
  ]);
});

test("find lost lines: a line that came two times, with the same run and seq, and lines that came before the first record of the helper", () => {
  const summary = new LiveSummary();
  const add = (seq: number): void => summary.add(LiveRecord.of(record({ ...base(seq), type: "thinking", threadId: "t1", kind: "note", text: "Note" })));
  for (const seq of [3, 4, 5, 4, 5, 5, 6]) add(seq);

  assert.deepEqual(findLostLines(summary), ["  Find lost lines: seq 1 to 6, 2 holes: 1 to 2. Holes with no gap line: 2. Lines that came two times or more: 2 (seq 4, 5)."]);
});

test("find lost lines: a very large seq gives one range of holes, from the sorted seqs, with no list of each hole", () => {
  const summary = new LiveSummary();
  const add = (seq: number): void => summary.add(LiveRecord.of(record({ ...base(seq), type: "prompt", threadId: "t1", text: "Hello" })));
  for (const seq of [Number.MAX_SAFE_INTEGER, 3, 1]) add(seq);

  assert.deepEqual(findLostLines(summary), [
    "  Find lost lines: seq 1 to 9007199254740991, 9007199254740988 holes: 2, 4 to 9007199254740990. Holes with no gap line: 9007199254740988. Lines that came two times or more: 0.",
  ]);
});

test("a seq of 0 is not a seq of the log, which starts at 1: the record has no seq", () => {
  const line = { ...base(0), type: "prompt", threadId: "t1", text: "Hello" };
  const summary = new LiveSummary();
  summary.add(LiveRecord.of(record(line)));

  assert.match(shown(line), /  seq \?  /);
  assert.equal(summary.lines()[0], "Summary: 1 record of 1 run. A run is the start of its service.instance.id. 1 record has no run or no seq, so find lost lines cannot use them.");
});

test("a summary with no record says so", () => {
  assert.deepEqual(new LiveSummary().lines(), ["Summary: the Collector got no record."]);
});

test("the summary counts the records that have no run or no seq, because the check cannot use them", () => {
  const summary = new LiveSummary();
  summary.add(LiveRecord.of(record("not a line")));
  summary.add(LiveRecord.of({ ...record({ ...base(1), type: "prompt", threadId: "t1" }), resource: {} }));

  assert.deepEqual(summary.lines().slice(0, 1), ["Summary: 2 records of 1 run. A run is the start of its service.instance.id. 2 records have no run or no seq, so find lost lines cannot use them."]);
});
