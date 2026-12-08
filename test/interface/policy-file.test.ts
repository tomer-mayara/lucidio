import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

const schema = ContractSchema.load("PolicyFile.json");
/** A model rule of ChatGPT. */
const rule = { id: "finance-chatgpt-models", product: "chatgpt", models: ["gpt-6-2"] };
/** A policy file with each field of the contract. */
const policy = {
  formatVersion: 1,
  id: "finance-2026-12-07",
  records: { text: false, localLimitMiB: 100 },
  otel: { logsEndpoint: "https://otel.example.com/v1/logs", headers: { Authorization: "Bearer <a key that can only add records>" } },
  rules: [rule],
};

test("each JSON example of the policy file document matches the JSON Schema", () => {
  const document = readFileSync(RepositoryFolder.path("docs", "spec", "policy-file.md"), "utf8");
  // Each block is one policy file, on more than one line.
  const examples = [...document.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");

  assert.ok(examples.length > 0, "The document has no JSON example");
  for (const example of examples) {
    const file: unknown = JSON.parse(example);
    assert.equal(schema.errors(file), undefined, example);
  }
});

test("the JSON Schema accepts a policy file with each field, and one with only the fields that are always present", () => {
  assert.equal(schema.errors(policy), undefined);
  assert.equal(schema.errors({ formatVersion: 1, id: "p", otel: { logsEndpoint: "http://127.0.0.1:4318/v1/logs" }, rules: [] }), undefined);
});

test("the JSON Schema refuses a field that the contract does not have, another format version, and a file with no otel or no rules", () => {
  const { otel, rules, ...noOtelNoRules } = policy;

  for (const changed of [{ ...policy, workspaces: [] }, { ...policy, formatVersion: 2 }, { ...noOtelNoRules, rules }, { ...noOtelNoRules, otel }]) {
    assert.notEqual(schema.errors(changed), undefined, JSON.stringify(changed));
  }
  assert.notEqual(schema.errors({ ...policy, records: { ...policy.records, keep: true } }), undefined);
  assert.notEqual(schema.errors({ ...policy, otel: { ...otel, protocol: "grpc" } }), undefined);
  assert.notEqual(schema.errors({ ...policy, rules: [{ ...rule, action: "block" }] }), undefined);
});

test("the JSON Schema refuses a policy or rule id that is not 1 to 64 letters, digits, '.', '_' or '-'", () => {
  for (const id of ["", "a".repeat(65), "finance 2026", "finance/2026", "finance\n"]) {
    assert.notEqual(schema.errors({ ...policy, id }), undefined, `policy ${JSON.stringify(id)}`);
    assert.notEqual(schema.errors({ ...policy, rules: [{ ...rule, id }] }), undefined, `rule ${JSON.stringify(id)}`);
  }
  assert.equal(schema.errors({ ...policy, id: "a".repeat(64) }), undefined);
});

test("the JSON Schema refuses a text setting that is not a boolean, and a size limit that is not a whole number from 1 to 1024", () => {
  assert.notEqual(schema.errors({ ...policy, records: { text: "false" } }), undefined);
  for (const localLimitMiB of [0, 1025, 1.5, "100"]) {
    assert.notEqual(schema.errors({ ...policy, records: { localLimitMiB } }), undefined, `localLimitMiB ${localLimitMiB}`);
  }
  for (const localLimitMiB of [1, 1024]) assert.equal(schema.errors({ ...policy, records: { localLimitMiB } }), undefined, `localLimitMiB ${localLimitMiB}`);
});

test("the JSON Schema refuses a logs endpoint that is not an http or https address, and a header value that is not a text", () => {
  for (const logsEndpoint of ["otel.example.com/v1/logs", "ftp://otel.example.com/v1/logs", "", "https otel.example.com"]) {
    assert.notEqual(schema.errors({ ...policy, otel: { logsEndpoint } }), undefined, logsEndpoint);
  }
  assert.notEqual(schema.errors({ ...policy, otel: { ...policy.otel, headers: { Authorization: 1 } } }), undefined);
});

test("the JSON Schema refuses a model rule with no models, an empty model, or another AI product", () => {
  for (const changed of [{ ...rule, models: [] }, { ...rule, models: [""] }, { ...rule, product: "claude" }]) {
    assert.notEqual(schema.errors({ ...policy, rules: [changed] }), undefined, JSON.stringify(changed));
  }
});
