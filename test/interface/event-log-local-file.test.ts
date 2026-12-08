import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { LocalFileEventLog } from "../../src/lucidio-app/audit-log/event-log-local-file.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

const schema = ContractSchema.load("CaptureRecord.json");
const base = { formatVersion: 1, product: "chatgpt", source: "browser", user: "alex@example.com" } as const;
const threadId = "11111111-1111-4111-8111-111111111111";
const messageId = "22222222-2222-4222-8222-222222222203";
const endpoint = "POST https://chatgpt.com/backend-api/f/conversation";
/** The thread of a subagent that the turn in `threadId` started. The app got its final response. */
const subagentThreadId = "66666666-6666-4666-8666-666666666601";
/** The thread of a second subagent of the turn. The AI product refused the app's request for its final response. */
const refusedSubagentThreadId = "66666666-6666-4666-8666-666666666602";

/** One line of each type, and the lines of two subagents. Together they have each field of the contract. */
const records: readonly CaptureRecord[] = [
  { ...base, time: "2026-12-01T14:05:12.031Z", seq: 1, type: "prompt", threadId, messageId, model: "gpt-6-2", text: "Compare these files" },
  {
    ...base,
    time: "2026-12-01T14:05:12.031Z",
    seq: 2,
    type: "attachment",
    threadId,
    messageId,
    files: [{ name: "expenses.csv", fileId: "file-AbC123" }, { name: "budget, final.xlsx" }],
  },
  { ...base, time: "2026-12-01T14:05:14.270Z", seq: 3, type: "response", threadId, text: "Zwölf € — 12 rows.\n😀", complete: true },
  { ...base, time: "2026-12-01T14:05:15.000Z", seq: 4, type: "tool-call", threadId, tool: "web.run", input: "weather Paris" },
  { ...base, time: "2026-12-01T14:05:16.000Z", seq: 5, type: "tool-response", threadId, tool: "web.run", output: "Paris: cloudy" },
  { ...base, time: "2026-12-01T14:05:16.512Z", seq: 6, type: "thinking", threadId, kind: "thought", text: "Searched for the weather in Paris" },
  { ...base, time: "2026-12-01T14:04:51.884Z", seq: 7, type: "file-upload", fileId: "file-AbC123", name: "expenses.csv", sizeBytes: 2048, mediaType: "text/csv" },
  { ...base, time: "2026-12-01T14:07:30.016Z", seq: 8, type: "error", threadId, category: "auth", endpoint, httpStatus: 401 },
  { ...base, time: "2026-12-01T14:07:31.016Z", seq: 9, type: "error", category: "network", endpoint, detail: "net::ERR_CONNECTION_RESET" },
  {
    ...base,
    time: "2026-12-01T14:08:02.511Z",
    seq: 10,
    type: "error",
    category: "server",
    endpoint: "PUT https://files.example.com/files/00000000-0000-4000-8000-000000000001/raw",
    httpStatus: 503,
    fileId: "file-AbC123",
  },
  { ...base, time: "2026-12-01T14:09:15.402Z", seq: 11, type: "gap", reason: "unreadable-request", message: "The body has no messages[0].content.parts.", threadId, endpoint },
  {
    ...base,
    time: "2026-12-01T14:09:40.118Z",
    seq: 12,
    type: "gap",
    reason: "unreadable-request",
    message: "The body has no file_name.",
    endpoint: "POST https://chatgpt.com/backend-api/files/upload_reservations/file-AbC123/claim_and_finish",
    fileId: "file-AbC123",
  },
  { ...base, time: "2026-12-01T14:10:05.118Z", seq: 13, type: "tool-call", threadId, tool: "subagent", subagent: "/root/story_review", subagentThreadId },
  {
    ...base,
    time: "2026-12-01T14:10:05.118Z",
    seq: 14,
    type: "gap",
    reason: "not-available",
    message: "ChatGPT does not give the task and the steps of a subagent to the browser.",
    threadId: subagentThreadId,
    parentThreadId: threadId,
  },
  { ...base, time: "2026-12-01T14:10:31.904Z", seq: 15, type: "tool-response", threadId, tool: "subagent", subagent: "/root/story_review", subagentThreadId },
  { ...base, time: "2026-12-01T14:10:31.904Z", seq: 16, type: "response", threadId: subagentThreadId, parentThreadId: threadId, text: "The story is clear and complete.", complete: true },
  {
    ...base,
    time: "2026-12-01T14:10:34.617Z",
    seq: 17,
    type: "error",
    threadId: refusedSubagentThreadId,
    parentThreadId: threadId,
    category: "auth",
    endpoint: "GET https://chatgpt.com/backend-api/flora/subagent/thread/turns",
    httpStatus: 401,
  },
  // The lines of a policy that permits only gpt-6-2 and turns off the text.
  {
    ...base,
    time: "2026-12-01T14:12:20.004Z",
    seq: 18,
    type: "prompt",
    threadId,
    messageId: "22222222-2222-4222-8222-222222222209",
    model: "gpt-6-pro",
    policy: { decision: "would-block", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" },
    textRemoved: true,
  },
  { ...base, time: "2026-12-01T14:12:21.115Z", seq: 19, type: "thinking", threadId, kind: "note", textRemoved: true },
  { ...base, time: "2026-12-01T14:12:22.230Z", seq: 20, type: "tool-call", threadId, tool: "python", textRemoved: true },
  { ...base, time: "2026-12-01T14:12:23.345Z", seq: 21, type: "tool-response", threadId, tool: "python", textRemoved: true },
  { ...base, time: "2026-12-01T14:12:24.460Z", seq: 22, type: "response", threadId, complete: true, textRemoved: true },
  // A policy with no model rule permits each prompt, with no rule.
  { ...base, time: "2026-12-01T14:13:01.006Z", seq: 23, type: "prompt", threadId, model: "gpt-6-2", text: "Hello", policy: { decision: "permit", policyId: "marketing-2026-12-07" } },
  { ...base, time: "2026-12-01T14:20:00.000Z", seq: 41, type: "gap", reason: "log-full", message: "The send buffer was full. The app did not keep some lines.", lostLines: 17 },
  { ...base, time: "2026-12-01T14:21:00.000Z", seq: 42, type: "gap", reason: "refused-by-otel", message: "OTEL refused some lines.", lostLines: 1 },
];

test("writes each record as one line of JSON that matches the JSON Schema of the contract", (t) => {
  const path = join(TemporaryFolder.create(t), "event-log.jsonl");
  const log = LocalFileEventLog.open(path);
  t.after(() => log.close());

  for (const record of records) log.write(record);

  const text = readFileSync(path, "utf8");
  assert.ok(text.endsWith("\n"), "The last line has no line end");
  const lines = text.slice(0, -1).split("\n");
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    records,
  );
  for (const line of lines) assert.equal(schema.errors(JSON.parse(line)), undefined, line);
});

test("makes the file with mode 0600, and the folders that are missing", (t) => {
  const path = join(TemporaryFolder.create(t), "Lucidio", "event-log.jsonl");

  const log = LocalFileEventLog.open(path);
  t.after(() => log.close());

  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("adds the lines at the end of the file", (t) => {
  const path = join(TemporaryFolder.create(t), "event-log.jsonl");
  const earlier = `${JSON.stringify(records[0])}\n`;
  writeFileSync(path, earlier);
  const log = LocalFileEventLog.open(path);
  t.after(() => log.close());

  log.write(records[1]);

  assert.equal(readFileSync(path, "utf8"), `${earlier}${JSON.stringify(records[1])}\n`);
});

test("writes nothing after it is closed", async (t) => {
  const path = join(TemporaryFolder.create(t), "event-log.jsonl");
  const log = LocalFileEventLog.open(path);
  await log.close();

  assert.throws(() => log.write(records[0]), /closed/);
  await log.close();
  assert.equal(readFileSync(path, "utf8"), "");
});

test("the JSON Schema refuses a null value, a field that the contract does not have, and a time with no milliseconds", () => {
  const [prompt] = records;

  assert.notEqual(schema.errors({ ...prompt, text: null }), undefined);
  assert.notEqual(schema.errors({ ...prompt, token: "FAKE.RESUME.TOKEN" }), undefined);
  assert.notEqual(schema.errors({ ...prompt, time: "2026-12-01T14:05:12Z" }), undefined);
});

test("the JSON Schema refuses a thinking line with an empty text or with another kind", () => {
  const thinking = records.find((record) => record.type === "thinking");
  assert.ok(thinking, "The test has no thinking line");

  assert.notEqual(schema.errors({ ...thinking, text: "" }), undefined);
  assert.notEqual(schema.errors({ ...thinking, kind: "reasoning" }), undefined);
});

test("the JSON Schema refuses a line of a subagent with an empty subagent, subagentThreadId or parentThreadId", () => {
  const startAndEnd = records.filter((record) => "subagentThreadId" in record);
  const inSubagentThread = records.filter((record) => "parentThreadId" in record);
  assert.deepEqual(
    startAndEnd.map((record) => record.type),
    ["tool-call", "tool-response"],
  );
  assert.deepEqual(
    inSubagentThread.map((record) => record.type),
    ["gap", "response", "error"],
  );

  for (const line of startAndEnd) {
    assert.notEqual(schema.errors({ ...line, subagent: "" }), undefined, `A ${line.type} line with an empty subagent`);
    assert.notEqual(schema.errors({ ...line, subagentThreadId: "" }), undefined, `A ${line.type} line with an empty subagentThreadId`);
  }
  for (const line of inSubagentThread) {
    assert.notEqual(schema.errors({ ...line, parentThreadId: "" }), undefined, `A ${line.type} line with an empty parentThreadId`);
  }
});

test("the JSON Schema refuses an error line with an empty fileId, or with an httpStatus that is not a whole number from 400 to 599", () => {
  const error = records.find((record) => record.type === "error" && record.fileId !== undefined && record.httpStatus !== undefined);
  assert.ok(error, "The test has no error line with a fileId and an httpStatus");

  assert.notEqual(schema.errors({ ...error, fileId: "" }), undefined);
  for (const httpStatus of [399, 600, 401.5]) assert.notEqual(schema.errors({ ...error, httpStatus }), undefined, `httpStatus ${httpStatus}`);
});

test("the JSON Schema refuses a line with no source, or with a source other than browser", () => {
  const [prompt] = records;
  const noSource = Object.fromEntries(Object.entries(prompt).filter(([name]) => name !== "source"));

  assert.equal(schema.errors(prompt), undefined);
  assert.notEqual(schema.errors(noSource), undefined);
  for (const source of ["mcp-proxy", "Browser", ""]) assert.notEqual(schema.errors({ ...prompt, source }), undefined, `source ${source}`);
});

test("the JSON Schema refuses a policy result with another decision, with no policyId, with an empty rule, or with a field that the contract does not have", () => {
  const prompt = records.find((record) => record.type === "prompt" && record.policy?.rule !== undefined);
  assert.ok(prompt?.type === "prompt" && prompt.policy !== undefined, "The test has no prompt line with a policy and a rule");
  const { policy } = prompt;
  const { policyId, ...noPolicyId } = policy;
  assert.equal(policyId, "finance-2026-12-07");

  for (const changed of [{ ...policy, decision: "block" }, noPolicyId, { ...policy, rule: "" }, { ...policy, policyId: "" }, { ...policy, reason: "model" }]) {
    assert.notEqual(schema.errors({ ...prompt, policy: changed }), undefined, JSON.stringify(changed));
  }
});

test("the JSON Schema refuses a textRemoved that is not true, and a lostLines that is not a whole number from 1", () => {
  const removed = records.filter((record) => "textRemoved" in record);
  const lost = records.filter((record) => "lostLines" in record);
  assert.deepEqual(
    removed.map((record) => record.type),
    ["prompt", "thinking", "tool-call", "tool-response", "response"],
  );
  assert.deepEqual(
    lost.map((record) => record.type === "gap" && record.reason),
    ["log-full", "refused-by-otel"],
  );

  for (const line of removed) assert.notEqual(schema.errors({ ...line, textRemoved: false }), undefined, `A ${line.type} line with textRemoved false`);
  for (const line of lost) {
    for (const lostLines of [0, -1, 1.5]) assert.notEqual(schema.errors({ ...line, lostLines }), undefined, `lostLines ${lostLines}`);
  }
});

test("each JSON example of the log structure matches the JSON Schema", () => {
  const document = readFileSync(RepositoryFolder.path("docs", "spec", "log-structure.md"), "utf8");
  const blocks = [...document.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
  const examples = blocks.flatMap((block) => block.split("\n").filter((line) => line.trim() !== ""));

  const types = new Set<unknown>();
  for (const example of examples) {
    const line: unknown = JSON.parse(example);
    assert.equal(schema.errors(line), undefined, example);
    if (typeof line === "object" && line !== null && "type" in line) types.add(line.type);
  }
  assert.deepEqual(
    [...types].sort(),
    ["attachment", "error", "file-upload", "gap", "prompt", "response", "thinking", "tool-call", "tool-response"],
  );
});
