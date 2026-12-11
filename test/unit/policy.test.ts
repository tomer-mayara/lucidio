import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { Policy } from "../../src/lucidio-app/policy/policy.ts";

/** A placeholder key. No test writes it to a file. */
const key = "Bearer test-key-0f6d2b8e7a10";
/** The model rule of ChatGPT. */
const rule = { id: "finance-chatgpt-models", product: "chatgpt-webapp", models: ["gpt-6-2", "gpt-6-mini"] };
/** A policy file with each field of the contract. */
const file = {
  formatVersion: 1,
  id: "finance-2026-12-07",
  records: { text: true, localLimitMiB: 100 },
  otel: { logsEndpoint: "https://otel.example.com/v1/logs", headers: { Authorization: key } },
  rules: [rule],
};

/** The policy of a file that has no error. */
function policyOf(document: unknown): Policy {
  const reading = Policy.read(document);
  assert.ok("policy" in reading, `The file has errors: ${"errors" in reading ? reading.errors.join("; ") : ""}`);
  return reading.policy;
}

/** The errors of a file that the app cannot use. */
function errorsOf(document: unknown): readonly string[] {
  const reading = Policy.read(document);
  assert.ok("errors" in reading, `The app can use the file ${JSON.stringify(document)}`);
  assert.ok(reading.errors.length > 0);
  return reading.errors;
}

/** Checks that the app cannot use each file, and that the errors of each file are `errors`. */
function assertErrors(documents: readonly unknown[], errors: readonly string[]): void {
  for (const document of documents) assert.deepEqual(errorsOf(document), errors, JSON.stringify(document));
}

/** The policy file with these OTEL settings. */
function withOtel(otel: unknown): unknown {
  return { ...file, otel };
}

/** The policy file with these headers. */
function withHeaders(headers: unknown): unknown {
  return withOtel({ ...file.otel, headers });
}

/** The policy file with these rules. */
function withRules(...rules: unknown[]): unknown {
  return { ...file, rules };
}

test("check 2: the decision is permit, with the rule, when the model rule of the product lists the model", () => {
  const policy = policyOf(file);

  for (const model of ["gpt-6-2", "gpt-6-mini"]) {
    assert.deepEqual(policy.checkModel("chatgpt-webapp", model), { decision: "permit", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" });
  }
});

test("check 2: the decision is would-block, with the rule, when the model rule does not list the model; the comparison is exact, with the same case", () => {
  const policy = policyOf(file);

  for (const model of ["gpt-6-pro", "GPT-6-2", "gpt-6-2 ", "gpt-6", "auto"]) {
    assert.deepEqual(policy.checkModel("chatgpt-webapp", model), { decision: "would-block", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" }, model);
  }
});

test("check 2: the decision is permit, with no rule field, when the line has no model or the policy has no model rule for the product, also when another product has one", () => {
  const noModel = policyOf(file).checkModel("chatgpt-webapp", undefined);
  const noRule = policyOf(withRules()).checkModel("chatgpt-webapp", "gpt-6-pro");
  const ruleOfAnotherProduct = policyOf(file).checkModel("claude-webapp", "claude-opus-5");

  for (const result of [noModel, noRule, ruleOfAnotherProduct]) {
    assert.deepEqual(result, { decision: "permit", policyId: "finance-2026-12-07" });
    assert.equal(Object.hasOwn(result, "rule"), false);
  }
});

test("check 2: when each AI product has a model rule, the app uses the file, and it checks the model of each product only with the rule of that product", () => {
  const claudeRule = { id: "finance-claude-models", product: "claude-webapp", models: ["claude-opus-5"] };
  const policy = policyOf(withRules(rule, claudeRule));
  const checks = [
    ["chatgpt-webapp", "gpt-6-2", "permit", rule.id],
    ["chatgpt-webapp", "claude-opus-5", "would-block", rule.id],
    ["claude-webapp", "claude-opus-5", "permit", claudeRule.id],
    ["claude-webapp", "gpt-6-2", "would-block", claudeRule.id],
  ] as const;

  for (const [product, model, decision, ruleId] of checks) {
    assert.deepEqual(policy.checkModel(product, model), { decision, rule: ruleId, policyId: "finance-2026-12-07" }, `${product} ${model}`);
  }
});

test("gives the OTEL address and the headers of the file as plain values, for the sender", () => {
  const otel = policyOf(file).otel;

  assert.deepEqual(otel, { logsEndpoint: "https://otel.example.com/v1/logs", headers: { Authorization: key } });
  assert.equal(Object.getPrototypeOf(otel.headers), Object.prototype);
});

test("gives no headers when the file has none, and keeps the case of each header name", () => {
  const noHeaders = policyOf(withOtel({ logsEndpoint: "http://127.0.0.1:4318/v1/logs" })).otel;
  const headers = policyOf(withHeaders({ "X-Scope-OrgID": "finance", authorization: key })).otel.headers;

  assert.deepEqual(noHeaders, { logsEndpoint: "http://127.0.0.1:4318/v1/logs", headers: {} });
  assert.deepEqual(headers, { "X-Scope-OrgID": "finance", authorization: key });
});

test("gives the record settings of the file, for the event log and for the text check", () => {
  const records = policyOf({ ...file, records: { text: false, localLimitMiB: 7 } }).records;

  assert.deepEqual(records, { text: false, localLimitMiB: 7 });
});

test("gives the default record settings when the file has no records, or a records object with no field: text on and 100 MiB", () => {
  const { records: _records, ...noRecords } = file;

  for (const document of [noRecords, { ...file, records: {} }]) {
    assert.deepEqual(policyOf(document).records, { text: true, localLimitMiB: 100 }, JSON.stringify(document));
  }
  assert.deepEqual(policyOf({ ...file, records: { text: false } }).records, { text: false, localLimitMiB: 100 });
  assert.deepEqual(policyOf({ ...file, records: { localLimitMiB: 1024 } }).records, { text: true, localLimitMiB: 1024 });
});

test("the OTEL values do not change when the document changes after the read", () => {
  const headers: Record<string, string> = { Authorization: key };
  const document = withHeaders(headers);
  const policy = policyOf(document);

  headers["Authorization"] = "Bearer test-key-changed";

  assert.deepEqual(policy.otel.headers, { Authorization: key });
});

test("an inspection of the policy, for example in a console message, does not show the OTEL headers", () => {
  const shown = inspect(policyOf(file), { depth: 10, showHidden: true });

  assert.equal(shown.includes("test-key"), false, "The inspection shows the key");
});

test("the app can use a file with only the fields that are always present, and a file with each optional field at its limits", () => {
  policyOf({ formatVersion: 1, id: "p", otel: { logsEndpoint: "https://otel.example.com/v1/logs" }, rules: [] });
  for (const records of [{}, { text: false }, { localLimitMiB: 1 }, { localLimitMiB: 1024 }]) policyOf({ ...file, records });
  policyOf({ ...file, id: "a".repeat(64) });
  policyOf(withHeaders({}));
});

test("the file must be a JSON object, with no field that the app does not know, and with each field that is always present", () => {
  assertErrors([null, [], "policy", 1, true], ["the file must be a JSON object"]);
  // JSON.parse() makes "__proto__" a field of the object, as a computed name does.
  assertErrors([{ ...file, workspaces: ["ws-1"] }, { ...file, ["__proto__"]: {} }], ["the file has a field that the app does not know"]);
  assertErrors([{ records: file.records }], ["formatVersion is missing", "id is missing", "otel is missing", "rules is missing"]);
});

test("the format version must be 1", () => {
  assertErrors([2, 0, "1", true, null].map((formatVersion) => ({ ...file, formatVersion })), ["formatVersion must be 1"]);
});

test("a policy id and a rule id must be 1 to 64 letters, digits, '.', '_' or '-'", () => {
  const ids = ["", "a".repeat(65), "finance 2026", "finance/2026", "finance\n", "finance-ü", 7];
  assertErrors(
    ids.map((id) => ({ ...file, id })),
    ["id must be 1 to 64 letters, digits, '.', '_' or '-'"],
  );
  assertErrors(
    ids.map((id) => withRules({ ...rule, id })),
    ["rules[0].id must be 1 to 64 letters, digits, '.', '_' or '-'"],
  );
});

test("records must be an object with a text setting of true or false, and a size limit that is a whole number from 1 to 1024", () => {
  assertErrors([[], "text", null].map((records) => ({ ...file, records })), ["records must be a JSON object"]);
  assertErrors([{ ...file, records: { keep: true } }], ["records has a field that the app does not know"]);
  assertErrors([{ ...file, records: { text: "false" } }, { ...file, records: { text: 0 } }], ["records.text must be true or false"]);
  assertErrors(
    [0, 1025, 1.5, -1, "100", null].map((localLimitMiB) => ({ ...file, records: { localLimitMiB } })),
    ["records.localLimitMiB must be a whole number from 1 to 1024"],
  );
});

test("otel must be an object with a logs endpoint, and with no field that the app does not know", () => {
  assertErrors([[], "https://otel.example.com/v1/logs", null].map(withOtel), ["otel must be a JSON object"]);
  assertErrors([withOtel({ ...file.otel, protocol: "grpc" })], ["otel has a field that the app does not know"]);
  assertErrors([withOtel({ headers: { Authorization: key } })], ["otel.logsEndpoint is missing"]);
});

test("the logs endpoint must be an http or https address in the form of the uri format", () => {
  const addresses = [
    "otel.example.com/v1/logs",
    "ftp://otel.example.com/v1/logs",
    "HTTPS://otel.example.com/v1/logs",
    "",
    "https otel.example.com",
    "https://otel.example.com/v1/logs with space",
    "https://otel example.com/v1/logs",
    "https://otel.example.com/v1/<logs>",
    "https://otel.example.com/v1/logs#a#b",
    "https://otel.example.com:4318x/v1/logs",
    "https://otel.example.com/%zz",
    "https://[::1/v1/logs",
    "https://[:::1]/v1/logs",
    "https://otel.example.com:99999/v1/logs",
    "https://otel.exämple.com/v1/logs",
    "https://otel.example.com/v1/logs\n",
    7,
  ];
  assertErrors(
    addresses.map((logsEndpoint) => withOtel({ logsEndpoint })),
    ["otel.logsEndpoint must be an http or https address"],
  );
});

test("the logs endpoint must have a host: the uri format accepts an address with no host", () => {
  const addresses = ["https://", "https:///v1/logs", "https://:4318/v1/logs", "https://user@/v1/logs", "https://?query", "http://"];
  assertErrors(
    addresses.map((logsEndpoint) => withOtel({ logsEndpoint })),
    ["otel.logsEndpoint must have a host"],
  );
});

test("the logs endpoint must have no user name or password, because they put a secret in the address", () => {
  const addresses = [
    "https://records:placeholder-password@otel.example.com/v1/logs",
    "https://records@otel.example.com/v1/logs",
    "https://:placeholder-password@otel.example.com/v1/logs",
    "https://@otel.example.com/v1/logs",
    "https://records%40example.com:placeholder%3Apassword@otel.example.com/v1/logs",
    "http://records:placeholder-password@127.0.0.1:4318/v1/logs",
  ];
  assertErrors(
    addresses.map((logsEndpoint) => withOtel({ logsEndpoint })),
    ["otel.logsEndpoint must have no user name or password"],
  );
  // An "@" after the host is not a user name.
  for (const logsEndpoint of ["https://otel.example.com/v1/logs/@records", "https://otel.example.com/v1/logs?owner=records@example.com"]) {
    policyOf(withOtel({ logsEndpoint }));
  }
});

test("the logs endpoint must be https, except for an address on the laptop: localhost, 127.0.0.1 or [::1]", () => {
  const remote = ["http://otel.example.com/v1/logs", "http://10.0.0.1:4318/v1/logs", "http://localhost.example.com/v1/logs", "http://127.0.0.1.example.com/", "http://[::2]/v1/logs"];
  assertErrors(
    remote.map((logsEndpoint) => withOtel({ logsEndpoint })),
    ["otel.logsEndpoint must be https, except for an address on the laptop: localhost, 127.0.0.1 or [::1]"],
  );
  const local = ["http://localhost:4318/v1/logs", "http://LOCALHOST/v1/logs", "http://127.0.0.1:4318/v1/logs", "http://[::1]:4318/v1/logs", "http://[0:0:0:0:0:0:0:1]/v1/logs"];
  for (const logsEndpoint of [...local, "https://otel.example.com", "https://10.0.0.1:4318/v1/logs?tenant=a#b", "https://[2001:db8::7]/v1/logs"]) {
    policyOf(withOtel({ logsEndpoint }));
  }
});

test("the headers must be an object of texts", () => {
  assertErrors([[], key, null].map(withHeaders), ["otel.headers must be a JSON object"]);
  assertErrors([{ Authorization: 1 }, { Authorization: null }, { Authorization: [key] }].map(withHeaders), ["otel.headers must have a text value for each name"]);
});

test("the app refuses each header name that it sets itself, in each case of the letters", () => {
  const names = ["Content-Type", "Content-Encoding", "Content-Length", "Host", "User-Agent"];
  const cases = names.flatMap((name) => [name, name.toLowerCase(), name.toUpperCase(), [...name].map((letter, index) => (index % 2 === 0 ? letter.toLowerCase() : letter.toUpperCase())).join("")]);
  assert.equal(new Set(cases).size, 20);
  assertErrors(
    cases.map((name) => withHeaders({ Authorization: key, [name]: "value" })),
    ["otel.headers has a name that the app sets itself: Content-Type, Content-Encoding, Content-Length, Host or User-Agent"],
  );
});

test("the app refuses two header names that differ only in case", () => {
  assertErrors(
    [withHeaders({ Authorization: key, authorization: key }), withHeaders({ "X-Api-Key": "a", "x-api-key": "b" })],
    ["otel.headers has two names that differ only in case"],
  );
});

test("the app refuses a header name that is not a valid HTTP header name", () => {
  const names = ["", "X Key", "X:Key", "X-Kéy", "(X)", "X\nKey", "X\u0000Key", "X/Key", "X@Key", "[X]"];
  assertErrors(
    names.map((name) => withHeaders({ [name]: "value" })),
    ["otel.headers has a name that is not a valid HTTP header name"],
  );
  policyOf(withHeaders({ "X-Api_Key.1!#$%&'*+^`|~": "value" }));
});

test("the app refuses a header value with a character that is not a tab, a space or a visible ASCII character, and accepts an empty value", () => {
  // Control characters, DEL, the first character after ASCII, a no-break space, a letter with an accent, a line separator and a character outside the BMP.
  const values = ["Bearer a\rb", "Bearer a\nb", "Bearer a\r\nX-Other: b", "Bearer a\u0000b", "Bearer a\u000bb", "Bearer a\u007fb", "Bearer a\u0080b", "Bearer a b", "Bearer kéy", "Bearer a b", "Bearer a\u{1f511}b"];
  assertErrors(
    values.map((value) => withHeaders({ Authorization: value })),
    ["otel.headers has a value with a character that is not a tab, a space or a visible ASCII character"],
  );
  // The tab, the space, and each visible ASCII character: U+0009 and U+0020 to U+007E.
  const visible = String.fromCodePoint(...Array.from({ length: 0x7e - 0x20 + 1 }, (_, index) => 0x20 + index));
  policyOf(withHeaders({ Authorization: `Bearer\t${visible}`, "X-Empty": "" }));
});

test("the rules must be a list of model rules, each with an id, the AI product and one model or more", () => {
  assertErrors([{}, "rule", null].map((rules) => ({ ...file, rules })), ["rules must be a list"]);
  assertErrors([withRules([rule]), withRules("rule")], ["rules[0] must be a JSON object"]);
  assertErrors([withRules({ ...rule, action: "block" })], ["rules[0] has a field that the app does not know"]);
  assertErrors([withRules({})], ["rules[0].id is missing", "rules[0].product is missing", "rules[0].models is missing"]);
  assertErrors(["chatgpt", "claude", "ChatGPT", 1].map((product) => withRules({ ...rule, product })), ['rules[0].product must be "chatgpt-webapp" or "claude-webapp"']);
  assertErrors([[], "gpt-6-2", null].map((models) => withRules({ ...rule, models })), ["rules[0].models must be a list with one model or more"]);
  assertErrors([withRules({ ...rule, models: [""] })], ["rules[0].models[0] must be a text with one character or more"]);
  assertErrors([withRules({ ...rule, models: ["gpt-6-2", 7] })], ["rules[0].models[1] must be a text with one character or more"]);
});

test("the app refuses two model rules for one AI product, and two rules with the same id, also when the rules are for two AI products", () => {
  const other = { ...rule, id: "other-chatgpt-models" };
  assertErrors([withRules(rule, other)], ["rules must have at most one model rule for each AI product"]);
  assertErrors([withRules(rule, rule)], ["rules must have at most one model rule for each AI product", "rules must have a unique id for each rule"]);
  assertErrors([withRules(rule, { ...rule, product: "claude-webapp" })], ["rules must have a unique id for each rule"]);
});

test("the errors name the field and the rule, never a value of the file", () => {
  const values = ["secret-policy id", "secret-unknown", "secret-text", "https://secret.example.com/ v1", "Bearer secret\nkey", "secret-rule id", "secret-product", "", "secret-name"];
  const [policyId, unknown, text, logsEndpoint, value, ruleId, product, model, name] = values;
  const document = {
    formatVersion: 1,
    id: policyId,
    records: { text, [`${unknown}`]: unknown },
    otel: { logsEndpoint, headers: { Authorization: value, [`${name} x`]: "secret-header value", "user-agent": "secret-agent" } },
    rules: [{ id: ruleId, product, models: [model] }],
  };

  const errors = errorsOf(document);
  assert.ok(errors.length >= 8, errors.join("; "));
  for (const error of errors) {
    for (const secret of ["secret", "Bearer"]) assert.ok(!error.includes(secret), `The error "${error}" has a value of the file`);
  }
});
