import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Policy } from "../../src/lucidio-app/policy/policy.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { SpecDocument } from "../fixtures/spec-document.ts";

// The JSON Schema of the contract and `Policy`, which reads the file in the
// app, must agree (plan of the policy file and the OTEL records, "Tests and
// CI"). `Policy` also refuses a file that breaks a rule that the schema
// cannot check: see the folder `refused-by-the-app`.

const schema = ContractSchema.load("PolicyFile.json");
/** A model rule of ChatGPT. */
const rule = { id: "finance-chatgpt-models", product: "chatgpt-webapp", models: ["gpt-6-2"] };
/** A policy file with each field of the contract. */
const policy = {
  formatVersion: 1,
  id: "finance-2026-12-07",
  records: { text: false, localLimitMiB: 100 },
  otel: { logsEndpoint: "https://otel.example.com/v1/logs", headers: { Authorization: "Bearer <a key that can only add records>" } },
  rules: [rule],
};
/** The policy files of the tests, with one folder for each result. */
const fixtures = RepositoryFolder.path("test", "fixtures", "policy");

/** Asserts that the JSON Schema and `Policy` both accept `file`. */
function assertUsable(file: unknown, name = JSON.stringify(file)): void {
  assert.equal(schema.errors(file), undefined, `The JSON Schema refuses ${name}`);
  assert.ok("policy" in Policy.read(file), `Policy refuses ${name}`);
}

/** Asserts that the JSON Schema and `Policy` both refuse `file`. */
function assertRefused(file: unknown, name = JSON.stringify(file)): void {
  assert.notEqual(schema.errors(file), undefined, `The JSON Schema accepts ${name}`);
  assert.ok("errors" in Policy.read(file), `Policy accepts ${name}`);
}

/** The policy files in one folder of the fixtures, by file name. */
function fixtureFiles(folder: string): [name: string, file: unknown][] {
  const names = readdirSync(join(fixtures, folder))
    .filter((name) => name.endsWith(".json"))
    .sort();
  assert.ok(names.length > 0, `The folder ${folder} has no policy file`);
  return names.map((name) => [name, JSON.parse(readFileSync(join(fixtures, folder, name), "utf8"))]);
}

test("each JSON example of the policy file document matches the JSON Schema, and the app can use it", () => {
  // Each block is one policy file, on more than one line.
  const examples = SpecDocument.jsonBlocks("policy-file.md");

  assert.ok(examples.length > 0, "The document has no JSON example");
  for (const example of examples) assertUsable(JSON.parse(example), example);
});

test("the policy template of the team release matches the JSON Schema, the app can use it, and the team guide shows the same file", () => {
  // The internal pre-MVP release: work item 4 and "The files in release/".
  const template: unknown = JSON.parse(readFileSync(RepositoryFolder.path("release", "policy-template.json"), "utf8"));
  const guideBlocks = SpecDocument.jsonBlocksIn(readFileSync(RepositoryFolder.path("release", "README.md"), "utf8"));

  assertUsable(template, "release/policy-template.json");
  assert.equal(guideBlocks.length, 1, "release/README.md must have exactly one JSON block: the policy template");
  assert.deepEqual(JSON.parse(guideBlocks[0] ?? ""), template, "The JSON block of release/README.md is not release/policy-template.json");
});

test("the JSON Schema and the app accept a policy file with each field, and one with only the fields that are always present", () => {
  assertUsable(policy);
  assertUsable({ formatVersion: 1, id: "p", otel: { logsEndpoint: "http://127.0.0.1:4318/v1/logs" }, rules: [] });
});

test("the JSON Schema and the app refuse a field that the contract does not have, another format version, and a file with no otel or no rules", () => {
  const { otel, rules, ...noOtelNoRules } = policy;

  for (const changed of [{ ...policy, workspaces: [] }, { ...policy, formatVersion: 2 }, { ...noOtelNoRules, rules }, { ...noOtelNoRules, otel }]) {
    assertRefused(changed);
  }
  assertRefused({ ...policy, records: { ...policy.records, keep: true } });
  assertRefused({ ...policy, otel: { ...otel, protocol: "grpc" } });
  assertRefused({ ...policy, rules: [{ ...rule, action: "block" }] });
});

test("the JSON Schema and the app refuse a policy or rule id that is not 1 to 64 letters, digits, '.', '_' or '-'", () => {
  for (const id of ["", "a".repeat(65), "finance 2026", "finance/2026", "finance\n"]) {
    assertRefused({ ...policy, id }, `policy ${JSON.stringify(id)}`);
    assertRefused({ ...policy, rules: [{ ...rule, id }] }, `rule ${JSON.stringify(id)}`);
  }
  assertUsable({ ...policy, id: "a".repeat(64) });
});

test("the JSON Schema and the app refuse a text setting that is not a boolean, and a size limit that is not a whole number from 1 to 1024", () => {
  assertRefused({ ...policy, records: { text: "false" } });
  for (const localLimitMiB of [0, 1025, 1.5, "100"]) assertRefused({ ...policy, records: { localLimitMiB } }, `localLimitMiB ${localLimitMiB}`);
  for (const localLimitMiB of [1, 1024]) assertUsable({ ...policy, records: { localLimitMiB } }, `localLimitMiB ${localLimitMiB}`);
});

test("the JSON Schema and the app refuse a logs endpoint that is not an http or https address, and a header value that is not a text", () => {
  for (const logsEndpoint of ["otel.example.com/v1/logs", "ftp://otel.example.com/v1/logs", "", "https otel.example.com"]) {
    assertRefused({ ...policy, otel: { logsEndpoint } }, logsEndpoint);
  }
  assertRefused({ ...policy, otel: { ...policy.otel, headers: { Authorization: 1 } } });
});

test("the JSON Schema and the app refuse a header value with a character that is not a tab, a space or a visible ASCII character", () => {
  for (const value of ["Bearer a\r\nX-Other: b", "Bearer a\u0000b", "Bearer a\u007fb", "Bearer a b", "Bearer kéy", "Bearer a\u{1f511}b"]) {
    assertRefused({ ...policy, otel: { ...policy.otel, headers: { Authorization: value } } }, JSON.stringify(value));
  }
  assertUsable({ ...policy, otel: { ...policy.otel, headers: { Authorization: "Bearer\t<a key> ~!", "X-Empty": "" } } });
});

test("the JSON Schema and the app accept a model rule for each AI product of the line contract: chatgpt-webapp and claude-webapp, also both in one file", () => {
  for (const product of ["chatgpt-webapp", "claude-webapp"]) assertUsable({ ...policy, rules: [{ ...rule, product }] }, product);
  assertUsable({ ...policy, rules: [rule, { ...rule, id: "finance-claude-models", product: "claude-webapp" }] }, "a model rule for each AI product");
});

// The versions up to 0.2.0 know only the product "chatgpt". This version of the app refuses it, as it refuses a product that it does not know.
test("the JSON Schema and the app refuse a model rule with no models, an empty model, another AI product, or the product chatgpt", () => {
  for (const changed of [{ ...rule, models: [] }, { ...rule, models: [""] }, { ...rule, product: "claude" }, { ...rule, product: "chatgpt" }]) {
    assertRefused({ ...policy, rules: [changed] }, JSON.stringify(changed));
  }
});

test("the JSON Schema and the app accept each policy file in the folder usable", () => {
  for (const [name, file] of fixtureFiles("usable")) assertUsable(file, name);
});

test("the JSON Schema and the app refuse each policy file in the folder refused", () => {
  for (const [name, file] of fixtureFiles("refused")) assertRefused(file, name);
});

/** The error of `Policy` for each file that only the app refuses: each breaks one rule that the JSON Schema cannot check. */
const appErrors: Readonly<Record<string, string>> = {
  "address-with-a-user-name-and-password.json": "otel.logsEndpoint must have no user name or password",
  "address-with-no-host.json": "otel.logsEndpoint must have a host",
  "header-name-that-is-not-valid.json": "otel.headers has a name that is not a valid HTTP header name",
  "header-that-the-app-sets.json": "otel.headers has a name that the app sets itself: Content-Type, Content-Encoding, Content-Length, Host or User-Agent",
  "http-to-another-host.json": "otel.logsEndpoint must be https, except for an address on the laptop: localhost, 127.0.0.1 or [::1]",
  "same-rule-id-for-two-products.json": "rules must have a unique id for each rule",
  "two-header-names-that-differ-only-in-case.json": "otel.headers has two names that differ only in case",
  "two-model-rules-for-chatgpt.json": "rules must have at most one model rule for each AI product",
};

test("the app refuses each policy file in the folder refused-by-the-app, which the JSON Schema accepts, with the rule that the schema cannot check", () => {
  const files = fixtureFiles("refused-by-the-app");

  assert.deepEqual(
    files.map(([name]) => name),
    Object.keys(appErrors).sort(),
  );
  for (const [name, file] of files) {
    assert.equal(schema.errors(file), undefined, `The JSON Schema refuses ${name}`);
    assert.deepEqual(Policy.read(file), { errors: [appErrors[name]] }, name);
  }
});
