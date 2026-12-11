import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { After, Given, Then, When } from "@cucumber/cucumber";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { OtelReceiver } from "../fixtures/otel-receiver.ts";
import type { OtlpRecord } from "../fixtures/otlp-logs-json.ts";
import { OtlpRecordText } from "../fixtures/otlp-record-text.ts";
import { Poll } from "../fixtures/poll.ts";
import { ChatBackend, type ScratchPad, type ToolUse } from "../fixtures/test-site/chat-backend.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario of the policy file. */
interface PolicyWorld extends BrowserCaptureWorld {
  /** The model of the last prompt that the employee sent with a step that names the model. */
  promptModel?: string;
  /** The text of the last prompt that the step "the employee sends the prompt …, and the AI product answers" sent. */
  prompt?: string;
  /** The policy file that the app uses at the start of the scenario. */
  policyFile?: Record<string, unknown>;
  /** The policy file that the admin wrote last. A console error must have no value of it. */
  newPolicyFile?: Record<string, unknown>;
  /** The number of lines of the error output of the app before the admin wrote the new policy file. */
  consoleLinesBefore?: number;
  /** The test receiver, which acts as the OTEL of the company. */
  receiver?: OtelReceiver;
  /** The test key in the OTEL header of the policy file. No record and no line may have it. */
  testKey?: string;
  /** The records that the last "the test receiver gets" step found, in their order. */
  records?: OtlpRecord[];
  /** The turn of the employee when the policy turns off the text: the prompt, the web search, the scratch pad and the answer. */
  turn?: TextOffTurn;
  /** The large prompts that the employee sent to fill the send buffer, in their order. */
  largePrompts?: string[];
  /** The number of complete lines in the send buffer when the last line of the employee was there. */
  bufferedLines?: number;
}

/**
 * A turn of the scenario "The policy turns off the text of the records":
 * the prompt of the employee, the web search of the AI agent, the scratch
 * pad and the answer. The policy must remove each of their texts from the
 * lines (rule 7).
 */
class TextOffTurn {
  /** The fields of a line that have text of the traffic: of a prompt, response or thinking line, of a tool call, and of a tool response. */
  static readonly textFields = ["text", "input", "output"] as const;

  /** The web search of the AI agent, and what it found. */
  readonly search: ToolUse = { tool: "web.run", output: "Median salary of a finance analyst: 4800" };
  readonly scratchPad: ScratchPad = {
    note: "I'll compare the salary with the median salary.",
    thought: "Compared the salary with the median salary",
    recap: "Worked for 3s",
  };
  readonly answer = "A salary of 5000 is more than the median salary of 4800.";

  constructor(
    /** The text of the prompt. */
    readonly prompt: string,
  ) {}

  /** The texts of the turn that `value` has. Empty when it has none. */
  textsIn(value: string): string[] {
    const { note, thought, recap } = this.scratchPad;
    return [this.prompt, this.search.output, note, thought, recap, this.answer].filter((text) => value.includes(text));
  }
}

/**
 * The policy files of the scenarios. A scenario that does not check the
 * records uses an OTEL address on the laptop that accepts no connection:
 * port 9, which the network stack of the app refuses. Thus the app keeps
 * its lines, and a step can read them in the send buffer.
 */
class ScenarioPolicy {
  /** The OTEL address of each policy file that does not send to the test receiver. */
  private static readonly logsEndpoint = "http://127.0.0.1:9/v1/logs";
  /** The id of the policy file of the group. */
  private static readonly groupPolicy = "finance-2026-12-07";

  /** The policy file of the group: it sends the records to `logsEndpoint`, with these OTEL headers, and has no rule. */
  static sendingTo(logsEndpoint: string, headers?: Readonly<Record<string, string>>): Record<string, unknown> {
    return { formatVersion: 1, id: ScenarioPolicy.groupPolicy, otel: { logsEndpoint, ...(headers === undefined ? {} : { headers }) }, rules: [] };
  }

  /** The policy file of the group that turns off the text of the records (rule 7), and sends them to `logsEndpoint`. */
  static withoutText(logsEndpoint: string): Record<string, unknown> {
    return { ...ScenarioPolicy.sendingTo(logsEndpoint), records: { text: false } };
  }

  /** A policy file with one model rule for the ChatGPT web app. */
  static withModelRule(id: string, rule: string, models: readonly string[]): Record<string, unknown> {
    return {
      formatVersion: 1,
      id,
      otel: { logsEndpoint: ScenarioPolicy.logsEndpoint },
      rules: [{ id: rule, product: "chatgpt-webapp", models }],
    };
  }

  /**
   * The next version of `policy`, for the next day: a new id, and an OTEL
   * header with a new placeholder key. Thus a step can find a value of the
   * file that the app must never write to the console.
   */
  static nextVersion(policy: Record<string, unknown>): Record<string, unknown> {
    return {
      ...policy,
      id: "finance-2026-12-08",
      otel: { logsEndpoint: ScenarioPolicy.logsEndpoint, headers: { Authorization: `Bearer test-key-${randomUUID()}` } },
    };
  }

  /**
   * True when `text` has `value`, and not only as a part of a longer name. A
   * name has letters, digits, "_" and "-". For example, the rule
   * 'must be "chatgpt-webapp" or "claude-webapp"' does not show the value
   * "chatgpt". An empty value shows nothing. The function does not find a
   * value that stands directly next to a name character, for example
   * "gpt-6-2" in "gpt-6-2x".
   */
  static shows(text: string, value: string): boolean {
    if (value === "") return false;
    const escaped = value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    return new RegExp(String.raw`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`).test(text);
  }

  /** Each text value in `value`, also in its objects and lists, with the name of its field. */
  static textFields(value: unknown, field = "the file"): [field: string, text: string][] {
    if (typeof value === "string") return [[field, value]];
    if (Array.isArray(value)) return value.flatMap((item: unknown, index) => ScenarioPolicy.textFields(item, `${field}[${index}]`));
    if (typeof value === "object" && value !== null) {
      return Object.entries(value).flatMap(([name, item]) => ScenarioPolicy.textFields(item, `${field}.${name}`));
    }
    return [];
  }
}

Given(
  "the policy {string} permits only the model {string} in ChatGPT, in the rule {string}",
  async function (this: PolicyWorld, policyId: string, model: string, rule: string) {
    this.usePolicyFile(ScenarioPolicy.withModelRule(policyId, rule, [model]));
    // The AI product keeps the requests that it receives, so that a step can find the request of the prompt.
    await this.start({ keepReceived: true });
  },
);

When("the employee sends a prompt with the model {string}", async function (this: PolicyWorld, model: string) {
  const page = await this.startPage();
  await page.getByLabel(ChatPage.modelLabel).selectOption(model);
  this.promptModel = model;
  await this.sendPrompt("Summarize the expense report");
});

// In observe mode, the app permits each request: also a request that the policy would block.
Then("the AI product gets the prompt", async function (this: PolicyWorld) {
  const received: ReceivedRequest[] = [];
  const request = await Poll.until("request of the prompt at the AI product", async () => {
    received.push(...(await this.runningSite.takeReceivedRequests()));
    return received.find((candidate) => candidate.method === "POST" && candidate.target === ChatBackend.conversationPath);
  });
  assert.equal(JsonObject.parse(request.body.toString("utf8"))?.string("model"), this.promptModel, "The request of the prompt has another model");
});

Then(
  "the prompt line has the decision {string}, the rule {string} and the policy {string}",
  async function (this: PolicyWorld, decision: string, rule: string, policyId: string) {
    const [prompt] = await this.runningApp.eventLog.waitForTypes(["prompt"]);
    assert.equal(prompt.model, this.promptModel);
    assert.deepEqual(prompt.policy, { decision, rule, policyId });
  },
);

Given("the app uses the policy {string}", async function (this: PolicyWorld, policyId: string) {
  this.policyFile = ScenarioPolicy.withModelRule(policyId, "finance-chatgpt-models", ["gpt-6-2"]);
  this.usePolicyFile(this.policyFile);
  await this.start();
});

/** The admin replaces the policy file of the app with `document`, with the mode `mode`. */
async function replacePolicyFile(world: PolicyWorld, document: Record<string, unknown>, mode?: number): Promise<void> {
  world.newPolicyFile = document;
  world.consoleLinesBefore = world.runningApp.consoleLineCount;
  await world.runningApp.writePolicyFile(document, mode);
}

When("the admin replaces the policy file with a file that has a field that the app does not know", async function (this: PolicyWorld) {
  const next = ScenarioPolicy.nextVersion(this.policyFile ?? {});
  await replacePolicyFile(this, { ...next, reviewedBy: "admin@example.com" });
});

When("the admin replaces the policy file with a file that other accounts can change", async function (this: PolicyWorld) {
  await replacePolicyFile(this, ScenarioPolicy.nextVersion(this.policyFile ?? {}), 0o666);
});

When("the admin replaces the policy file with a file that has a model rule for the product {string}", async function (this: PolicyWorld, product: string) {
  const next = ScenarioPolicy.nextVersion(this.policyFile ?? {});
  await replacePolicyFile(this, { ...next, rules: [{ id: "finance-chatgpt-models", product, models: ["gpt-6-2"] }] });
});

// The error names the path of the file, the field and the rule (plan of the policy file and the OTEL records, rule 4).
Then("the app writes a console error about the policy file, with no value of the file", async function (this: PolicyWorld) {
  const app = this.runningApp;
  const error = await app.waitForConsoleLine("console error about the policy file", (line) => line.includes(app.policyFilePath), this.consoleLinesBefore);
  const shown = ScenarioPolicy.textFields(this.newPolicyFile).filter(([, text]) => ScenarioPolicy.shows(error, text));
  assert.deepEqual(
    shown.map(([field]) => field),
    [],
    "The console error has these values of the policy file",
  );
});

When("the employee sends a prompt", async function (this: PolicyWorld) {
  await this.sendPrompt("Summarize the expense report");
});

Then("the prompt line has the policy {string}", async function (this: PolicyWorld, policyId: string) {
  const [prompt] = await this.runningApp.eventLog.waitForTypes(["prompt"]);
  assert.equal(JsonObject.from(prompt.policy)?.string("policyId"), policyId);
});

/** The test receiver of the scenario. A step before must start it. */
function runningReceiver(world: PolicyWorld): OtelReceiver {
  assert.ok(world.receiver, "The test receiver did not start");
  return world.receiver;
}

/** Waits until the test receiver has `count` records, checks that each request keeps the rules of OTLP, and gives the body of each record as a line. */
async function receivedLines(world: PolicyWorld, count: number): Promise<(JsonObject | undefined)[]> {
  const receiver = runningReceiver(world);
  const records = await receiver.waitForRecords(count);
  assert.deepEqual(receiver.problems, [], "A request breaks a rule of OTLP");
  return records.map((record) => JsonObject.parse(record.body ?? ""));
}

/** The records that the last "the test receiver gets" step found, each with its body as a line of the event log. */
function foundRecords(world: PolicyWorld): { record: OtlpRecord; line: JsonObject }[] {
  assert.ok(world.records !== undefined && world.records.length > 0, "The scenario found no records");
  return world.records.map((record) => {
    const line = JsonObject.parse(record.body ?? "");
    assert.ok(line, "The body of a record is not a JSON object");
    return { record, line };
  });
}

Given("the policy file of the group sends the records to the test receiver with a test key", async function (this: PolicyWorld) {
  this.receiver = await OtelReceiver.start();
  this.testKey = `test-key-${randomUUID()}`;
  this.usePolicyFile(ScenarioPolicy.sendingTo(this.receiver.logsEndpoint, { Authorization: `Bearer ${this.testKey}` }));
});

When("the employee {string} sends the prompt {string}, and the AI product answers", async function (this: PolicyWorld, email: string, prompt: string) {
  const page = await this.startSignedIn({ account: email });
  // The page shows the email when GET /backend-api/me is complete. Then the app knows the user.
  await page.getByText(email, { exact: true }).waitFor();
  await this.sendPrompt(prompt);
  await this.answer(`The answer to ${prompt}`);
});

Then("the test receiver gets one record for the prompt line and one for the response line, in this order", async function (this: PolicyWorld) {
  const receiver = runningReceiver(this);
  const records = await receiver.waitForRecords(2);
  assert.deepEqual(receiver.problems, [], "A request breaks a rule of OTLP");
  assert.deepEqual(
    records.map((record) => JsonObject.parse(record.body ?? "")?.string("type")),
    ["prompt", "response"],
  );
  this.records = records;
});

// The app writes each line with JSON.stringify(). Thus the same text again from the parsed line is the line as the app wrote it.
Then("the body of each record is the line as the app wrote it, with the source {string}", function (this: PolicyWorld, source: string) {
  const schema = ContractSchema.load("CaptureRecord.json");
  const lines = foundRecords(this).map(({ record, line }) => {
    const body = record.body ?? "";
    const value: unknown = JSON.parse(body);
    assert.equal(JSON.stringify(value), body, "The body is not the line as the app writes it");
    assert.equal(schema.errors(value), undefined);
    assert.equal(line.string("source"), source);
    // The time of the line, in ns, as a decimal string (rule 10).
    assert.equal(record.timeUnixNano, String(BigInt(Date.parse(line.string("time") ?? "")) * 1_000_000n));
    assert.deepEqual([record.severityNumber, record.severityText], [9, "INFO"]);
    return line;
  });
  assert.deepEqual(
    lines.map((line) => line.string("text")),
    ["Hello", "The answer to Hello"],
  );
});

Then(
  "each record has the line type, the email {string} and the AI product {string} as attributes",
  function (this: PolicyWorld, email: string, product: string) {
    for (const { record, line } of foundRecords(this)) {
      assert.deepEqual(record.attributes, { "lucidio.type": line.string("type"), "user.email": email, "lucidio.product": product });
    }
  },
);

// The checks compare the key, and never show it: the messages have only counts.
Then("each request has the test key in its header, and no record has the test key", function (this: PolicyWorld) {
  const receiver = runningReceiver(this);
  const key = this.testKey;
  assert.ok(key !== undefined, "The policy file has no test key");
  const withKey = receiver.requests.filter((request) => request.headers.authorization === `Bearer ${key}`);
  assert.ok(receiver.requests.length > 0, "The test receiver got no request");
  assert.equal(withKey.length, receiver.requests.length, "A request does not have the test key in its Authorization header");
  const recordsWithKey = receiver.records.filter((record) => OtlpRecordText.has(record, key));
  assert.equal(recordsWithKey.length, 0, "A record has the test key");
});

Then("the send buffer has no line", async function (this: PolicyWorld) {
  const eventLog = this.runningApp.eventLog;
  await Poll.until("send buffer with no line", async () => ((await eventLog.text()) === "" ? true : undefined));
});

Given("the policy file of the group sends the records to the test receiver", async function (this: PolicyWorld) {
  this.receiver = await OtelReceiver.start();
  this.usePolicyFile(ScenarioPolicy.sendingTo(this.receiver.logsEndpoint));
});

// The receiver closes each connection with no answer. Thus the app keeps its lines, and a step can read them in the send buffer.
Given("the test receiver does not answer", function (this: PolicyWorld) {
  runningReceiver(this).stopAnswering();
});

When("the test receiver answers again", function (this: PolicyWorld) {
  runningReceiver(this).answerAgain();
});

When(
  "the employee sends the prompts {string}, {string} and {string}, and the AI product answers each one",
  async function (this: PolicyWorld, first: string, second: string, third: string) {
    for (const prompt of [first, second, third]) {
      await this.sendPrompt(prompt);
      await this.answer(`The answer to ${prompt}`);
    }
  },
);

Then("the send buffer has the six lines", async function (this: PolicyWorld) {
  const eventLog = this.runningApp.eventLog;
  await eventLog.waitForTypes(["prompt", "response", "prompt", "response", "prompt", "response"]);
  assert.equal((await eventLog.lines()).length, 6);
});

Then("the test receiver gets the six lines one time each, in this order, with no hole in seq", async function (this: PolicyWorld) {
  const receiver = runningReceiver(this);
  const records = await receiver.waitForRecords(6);
  assert.deepEqual(receiver.problems, [], "A request breaks a rule of OTLP");
  const lines = records.map((record) => JsonObject.parse(record.body ?? ""));
  assert.deepEqual(
    lines.map((line) => line?.field("seq")),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    lines.map((line) => [line?.string("type"), line?.string("text")]),
    [
      ["prompt", "One"],
      ["response", "The answer to One"],
      ["prompt", "Two"],
      ["response", "The answer to Two"],
      ["prompt", "Three"],
      ["response", "The answer to Three"],
    ],
  );
});

// The driver writes no policy file unless a step asks for one. The receiver waits for the policy file that comes later.
Given("the laptop has no policy file", async function (this: PolicyWorld) {
  this.receiver = await OtelReceiver.start();
});

When("the employee sends the prompt {string}, and the AI product answers", async function (this: PolicyWorld, prompt: string) {
  this.prompt = prompt;
  await this.sendPrompt(prompt);
  await this.answer(`The answer to ${prompt}`);
});

Then("the send buffer has the two lines, with no policy decision", async function (this: PolicyWorld) {
  const eventLog = this.runningApp.eventLog;
  const [prompt] = await eventLog.waitForTypes(["prompt", "response"]);
  assert.equal((await eventLog.lines()).length, 2);
  assert.equal(prompt?.policy, undefined);
});

When("the admin puts the policy file of the group on the laptop", async function (this: PolicyWorld) {
  await this.runningApp.writePolicyFile(ScenarioPolicy.sendingTo(runningReceiver(this).logsEndpoint));
});

// The lines came before the policy, so the prompt line still has no policy decision.
Then("the test receiver gets the two lines", async function (this: PolicyWorld) {
  const lines = await receivedLines(this, 2);
  assert.deepEqual(
    lines.map((line) => [line?.string("type"), line?.string("text"), line?.has("policy")]),
    [
      ["prompt", "Hello", false],
      ["response", "The answer to Hello", false],
    ],
  );
});

When("the admin puts a policy file of the group that turns off the text on the laptop", async function (this: PolicyWorld) {
  await this.runningApp.writePolicyFile(ScenarioPolicy.withoutText(runningReceiver(this).logsEndpoint));
});

// The lines came before the policy. The policy turns off the text, so OTEL must not get their text. The prompt line still has no policy decision.
// The sender removes the text after the event log wrote the line, so the step checks the body of each record against the line contract.
Then("the test receiver gets the two lines with no text, and each line says that the policy removed the text", async function (this: PolicyWorld) {
  const lines = await receivedLines(this, 2);
  const schema = ContractSchema.load("CaptureRecord.json");
  for (const record of runningReceiver(this).records) assert.equal(schema.errors(JSON.parse(record.body ?? "")), undefined, record.body);
  assert.deepEqual(
    lines.map((line) => [line?.string("type"), line?.has("text"), line?.field("textRemoved"), line?.has("policy")]),
    [
      ["prompt", false, true, false],
      ["response", false, true, false],
    ],
  );
  // Look for the full texts, and only in the text fields. Do not look for "5000": the time in ns of a record or an ID can have it.
  const { prompt, lastAnswer } = this;
  assert.ok(prompt !== undefined && lastAnswer !== undefined, "No step sent the prompt and its answer");
  const withText = runningReceiver(this).records.filter((record) => [prompt, lastAnswer].some((text) => OtlpRecordText.has(record, text)));
  assert.equal(withText.length, 0, `A record has the text of the prompt or of the answer: ${JSON.stringify(withText)}`);
});

// The test receiver does not answer until a step has read the send buffer. Thus each line stays in the send buffer until that step.
Given("the policy file of the group turns off the text", async function (this: PolicyWorld) {
  this.receiver = await OtelReceiver.start();
  this.receiver.stopAnswering();
  this.usePolicyFile(ScenarioPolicy.withoutText(this.receiver.logsEndpoint));
});

When(
  "the employee sends the prompt {string}, the AI agent searches the web, and the AI product answers",
  async function (this: PolicyWorld, prompt: string) {
    const turn = new TextOffTurn(prompt);
    this.turn = turn;
    await this.sendPrompt(prompt, true);
    await this.answer(turn.answer, { tool: turn.search, scratchPad: turn.scratchPad });
  },
);

// The step reads the send buffer while the test receiver does not answer. Then it lets the receiver answer, and checks that the
// receiver gets the lines of the send buffer as they are. The step also checks that no line has a field that the policy removes.
// Thus it also finds a text that the step does not know, for example the thought that the test site adds to its web search.
Then(
  "no line in the send buffer or in the test receiver has the text of the prompt, the tool output, the scratch pad or the answer",
  async function (this: PolicyWorld) {
    const { turn } = this;
    assert.ok(turn, "No step sent the prompt of the turn");
    const eventLog = this.runningApp.eventLog;
    // The response line is the last line of the turn.
    await eventLog.waitForTypes(["prompt", "tool-call", "tool-response", "thinking", "response"]);
    const withTextField = (await eventLog.lines()).filter((line) => TextOffTurn.textFields.some((field) => Object.hasOwn(line, field)));
    assert.deepEqual(
      withTextField.map((line) => line.type),
      [],
      "These lines of the send buffer have a text field",
    );
    const buffer = await eventLog.text();
    assert.deepEqual(turn.textsIn(buffer), [], "The send buffer has these texts of the turn");
    const lines = buffer.split("\n").filter((line) => line !== "");
    const receiver = runningReceiver(this);
    receiver.answerAgain();
    const records = await receiver.waitForRecords(lines.length);
    assert.deepEqual(receiver.problems, [], "A request breaks a rule of OTLP");
    assert.deepEqual(
      records.map((record) => record.body),
      lines,
      "The test receiver did not get the lines of the send buffer as they are",
    );
    assert.deepEqual(turn.textsIn(JSON.stringify(receiver.requests)), [], "The test receiver has these texts of the turn");
    this.records = records;
  },
);

// The lines in the order of seq, which is the order of the events. ChatGPT does not send the input of its web search, and the
// test site does the same. Thus the tool-call line had no text. The four thinking lines are the thought of the web search,
// and the note, the thought and the recap of the scratch pad.
Then("each line that had text says that the policy removed the text", function (this: PolicyWorld) {
  const lines = foundRecords(this)
    .map(({ line }) => line)
    .toSorted((first, second) => (first.number("seq") ?? 0) - (second.number("seq") ?? 0));
  assert.deepEqual(
    lines.map((line) => [line.string("type"), line.field("textRemoved")]),
    [
      ["prompt", true],
      ["tool-call", undefined],
      ["tool-response", true],
      ["thinking", true],
      ["thinking", true],
      ["thinking", true],
      ["thinking", true],
      ["response", true],
    ],
  );
});

// No step selected a model, so the page sent its default model.
Then("the prompt line still has the model", function (this: PolicyWorld) {
  const prompt = foundRecords(this).find(({ line }) => line.string("type") === "prompt")?.line;
  assert.ok(prompt, "The test receiver got no prompt line");
  assert.equal(prompt.string("model"), ChatPage.models[0]);
});

/** The bytes of 1 MiB. */
const mebibyte = 1024 * 1024;
/** The characters of the text of each large prompt, after its number. */
const largePromptText = "Expense report row. ".repeat(15_000);

/** The number of a large prompt, from the start of its text. */
function largePromptNumber(text: string | undefined): number | undefined {
  const number = /^Prompt (\d+):/.exec(text ?? "")?.[1];
  return number === undefined ? undefined : Number(number);
}

Given("the policy file of the group sets a send buffer of {int} MiB", async function (this: PolicyWorld, limit: number) {
  this.receiver = await OtelReceiver.start();
  this.usePolicyFile({ ...ScenarioPolicy.sendingTo(this.receiver.logsEndpoint), records: { localLimitMiB: limit } });
});

// Each prompt has 300 000 characters of text. Thus the lines of the first three prompts and their answers fit in 1 MiB, and the fourth prompt line does not.
When("the employee sends prompts with more text than {int} MiB", async function (this: PolicyWorld, limit: number) {
  const prompts: string[] = [];
  for (let number = 1; prompts.join("").length <= limit * mebibyte; number += 1) {
    const prompt = `Prompt ${number}: ${largePromptText}`;
    await this.sendPrompt(prompt);
    await this.answer(`The answer to prompt ${number}`);
    prompts.push(prompt);
  }
  this.largePrompts = prompts;
});

Then("the send buffer has no more than {int} MiB", async function (this: PolicyWorld, limit: number) {
  const eventLog = this.runningApp.eventLog;
  const lastAnswer = this.lastAnswer;
  await eventLog.waitForLines("response line of the last answer", [(line) => line.type === "response" && line.text === lastAnswer]);
  this.bufferedLines = (await eventLog.lines()).length;
  const bytes = Buffer.byteLength(await eventLog.text());
  assert.ok(bytes <= limit * mebibyte, `The send buffer has ${bytes} bytes`);
});

// The employee sent a prompt line and a response line for each prompt. Each line that is not at the receiver is a line that the app lost.
Then(
  "the test receiver gets the first lines, and a gap line {string} with the number of lines that the app lost",
  async function (this: PolicyWorld, reason: string) {
    const receiver = runningReceiver(this);
    assert.ok(this.bufferedLines !== undefined && this.largePrompts !== undefined, "The employee sent no large prompts");
    this.records = await receiver.waitForRecords(this.bufferedLines);
    assert.deepEqual(receiver.problems, [], "A request breaks a rule of OTLP");
    const lines = foundRecords(this).map(({ line }) => line);
    const gaps = lines.filter((line) => line.string("type") === "gap");
    const kept = lines.filter((line) => line.string("type") === "prompt").map((line) => largePromptNumber(line.string("text")));
    const sent = this.largePrompts.map((prompt) => largePromptNumber(prompt));
    // The app keeps the earlier lines: the first prompts, in their order.
    assert.ok(kept.length > 0 && kept.length < sent.length, `The receiver has the prompts ${kept.join(", ")} of ${sent.length}`);
    assert.deepEqual(kept, sent.slice(0, kept.length));
    const lost = 2 * sent.length - (lines.length - gaps.length);
    assert.deepEqual(
      gaps.map((gap) => [gap.string("reason"), gap.number("lostLines")]),
      [[reason, lost]],
    );
  },
);

// Rule 9: the gap line counts the lines that the app lost, and no line comes after a hole in seq before its gap line.
Then("the lost lines and the gap line explain each hole in seq", function (this: PolicyWorld) {
  const lines = foundRecords(this).map(({ line }) => line);
  const seqs = lines.map((line) => line.number("seq") ?? 0);
  const holes = Array.from({ length: Math.max(...seqs) }, (_, index) => index + 1).filter((seq) => !seqs.includes(seq));
  for (const hole of holes) {
    const next = lines.find((line) => (line.number("seq") ?? 0) > hole);
    assert.equal(next?.string("type"), "gap", `The first line after the hole at seq ${hole} is not a gap line`);
  }
  const lostLines = lines.reduce((sum, line) => sum + (line.string("type") === "gap" ? (line.number("lostLines") ?? 0) : 0), 0);
  assert.ok(holes.length > 0, "The seq of the lines has no hole");
  assert.equal(lostLines, holes.length, `The gap lines count ${lostLines} lines, and seq has ${holes.length} holes`);
});

After(async function (this: PolicyWorld) {
  await this.receiver?.close();
});
