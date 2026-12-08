import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Given, Then, When } from "@cucumber/cucumber";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { Poll } from "../fixtures/poll.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario of the policy file. */
interface PolicyWorld extends BrowserCaptureWorld {
  /** The model of the last prompt that the employee sent with a step that names the model. */
  promptModel?: string;
  /** The policy file that the app uses at the start of the scenario. */
  policyFile?: Record<string, unknown>;
  /** The policy file that the admin wrote last. A console error must have no value of it. */
  newPolicyFile?: Record<string, unknown>;
  /** The number of lines of the error output of the app before the admin wrote the new policy file. */
  consoleLinesBefore?: number;
}

/**
 * The policy files of the scenarios. The app sends no records yet, so the
 * OTEL address is an address on the laptop that no test reads.
 */
class ScenarioPolicy {
  /** The OTEL address of each policy file. */
  private static readonly logsEndpoint = "http://127.0.0.1:9/v1/logs";

  /** A policy file with one model rule for ChatGPT. */
  static withModelRule(id: string, rule: string, models: readonly string[]): Record<string, unknown> {
    return {
      formatVersion: 1,
      id,
      otel: { logsEndpoint: ScenarioPolicy.logsEndpoint },
      rules: [{ id: rule, product: "chatgpt", models }],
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

// The error names the path of the file, the field and the rule (plan of the policy file and the OTEL records, rule 4).
Then("the app writes a console error about the policy file, with no value of the file", async function (this: PolicyWorld) {
  const app = this.runningApp;
  const error = await app.waitForConsoleLine("console error about the policy file", (line) => line.includes(app.policyFilePath), this.consoleLinesBefore);
  const shown = ScenarioPolicy.textFields(this.newPolicyFile).filter(([, text]) => error.includes(text));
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
