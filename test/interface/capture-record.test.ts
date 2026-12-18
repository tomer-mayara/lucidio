import assert from "node:assert/strict";
import { test } from "node:test";
import { type CaptureRecord, products } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordText } from "../../src/lucidio-app/audit-log/record-text.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { SpecDocument } from "../fixtures/spec-document.ts";

const schema = ContractSchema.load("CaptureRecord.json");
const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "alex@example.com" } as const;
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

test("each line type, with each field of the contract, matches the JSON Schema as a line of JSON", () => {
  for (const record of records) {
    const line = JSON.stringify(record);
    assert.equal(schema.errors(JSON.parse(line)), undefined, line);
  }
});

// The sender removes the text from a line of the send buffer when the policy turns off the text (decision P12). The line must still match the contract.
test("each line type, after the sender removed its text, matches the JSON Schema as a line of JSON", () => {
  const removed = records.map((record) => RecordText.removedFromLine(JSON.stringify(record)));
  const changedTypes = new Set(records.filter((record, index) => removed[index] !== JSON.stringify(record)).map((record) => record.type));
  assert.deepEqual([...changedTypes].sort(), ["prompt", "response", "thinking", "tool-call", "tool-response"], "A line type with text did not lose its text");
  for (const line of removed) assert.equal(schema.errors(JSON.parse(line)), undefined, line);
});

test("the JSON Schema accepts the products chatgpt-webapp and claude-webapp with format version 2, and refuses the product chatgpt and format version 1", () => {
  const [prompt] = records;

  for (const product of ["chatgpt-webapp", "claude-webapp"]) assert.equal(schema.errors({ ...prompt, product }), undefined, product);
  assert.notEqual(schema.errors({ ...prompt, product: "chatgpt" }), undefined);
  assert.notEqual(schema.errors({ ...prompt, formatVersion: 1 }), undefined);
  // A line of the versions up to 0.2.0.
  assert.notEqual(schema.errors({ ...prompt, formatVersion: 1, product: "chatgpt" }), undefined);
});

test("the list of the AI products in the code is the list of the JSON Schema, in the same order", () => {
  assert.deepEqual(products, ContractSchema.enumValues("Product.json"));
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

/**
 * The JSON example lines of a Markdown text, for example the log structure.
 * Each example must match the JSON Schema, and the examples together must
 * have each line type and each product of the contract (ticket T24).
 */
class ExampleLines {
  /** The line types of the contract, in the order of the alphabet. */
  private static readonly lineTypes = ["attachment", "error", "file-upload", "gap", "prompt", "response", "thinking", "tool-call", "tool-response"];

  private constructor(private readonly lines: readonly string[]) {}

  /** The example lines of the log structure. */
  static ofLogStructure(): ExampleLines {
    return ExampleLines.ofBlocks(SpecDocument.jsonBlocks("log-structure.md"));
  }

  /** The example lines of each JSON block of a Markdown text: each line of a block that is not empty. */
  static of(markdown: string): ExampleLines {
    return ExampleLines.ofBlocks(SpecDocument.jsonBlocksIn(markdown));
  }

  /** A Markdown text with one JSON block, with one line of JSON for each of these lines. */
  static markdown(lines: readonly CaptureRecord[]): string {
    return ["```json", ...lines.map((line) => JSON.stringify(line)), "```", ""].join("\n");
  }

  private static ofBlocks(blocks: readonly string[]): ExampleLines {
    return new ExampleLines(blocks.flatMap((block) => block.split("\n").filter((line) => line.trim() !== "")));
  }

  /**
   * Throws an AssertionError when an example does not match the JSON Schema,
   * or when no example has a line type or a product of the contract. The
   * message of a missing product names it.
   */
  check(): void {
    const types = new Set<unknown>();
    const named = new Set<unknown>();
    for (const example of this.lines) {
      const line: unknown = JSON.parse(example);
      assert.equal(schema.errors(line), undefined, example);
      if (typeof line !== "object" || line === null) continue;
      if ("type" in line) types.add(line.type);
      if ("product" in line) named.add(line.product);
    }
    assert.deepEqual([...types].sort(), ExampleLines.lineTypes, "The examples do not have each line type.");
    const missing = products.filter((product) => !named.has(product));
    assert.deepEqual(missing, [], `No example line has the product ${missing.join(" or ")}.`);
  }
}

// Ticket T24, the scenario "The log structure has an example line of each product".
test("The log structure has an example line of each product: each JSON example matches the JSON Schema, and the examples have each line type and each product", () => {
  ExampleLines.ofLogStructure().check();
});

test("The log structure has an example line of each product: examples with each line type and no line of one product fail for that product", () => {
  for (const missing of products) {
    const other = products.find((product) => product !== missing);
    assert.ok(other !== undefined, "The contract has only one product");
    const lines = records.map((record) => ({ ...record, product: other }));

    assert.throws(
      () => ExampleLines.of(ExampleLines.markdown(lines)).check(),
      (error: unknown) => error instanceof assert.AssertionError && error.message.includes(missing),
      `Examples with no line of ${missing}`,
    );
    // The same examples, with one more line of the missing product, pass: the check failed only for the product.
    const [prompt] = records;
    ExampleLines.of(ExampleLines.markdown([...lines, { ...prompt, product: missing }])).check();
  }
});
