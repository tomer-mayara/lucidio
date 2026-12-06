import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import type { EventLogFile, LogLine } from "../fixtures/event-log-file.ts";
import { SubagentBackend, type StartedSubagent } from "../fixtures/test-site/subagent-backend.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The state of a scenario with a subagent: the subagent that the AI product starts in its next answer. */
interface SubagentWorld extends BrowserCaptureWorld {
  /** The name of the subagent that the AI product starts. */
  subagentPath?: string;
}

/**
 * The one subagent that the AI product started in the scenario, and the lines
 * of the event log in its thread. The thread of the turn that started the
 * subagent is the conversation of the prompt.
 */
class SubagentThread {
  private constructor(
    /** The subagent, with the IDs that the AI product gave it. */
    readonly subagent: StartedSubagent,
    private readonly eventLog: EventLogFile,
  ) {}

  /** The thread of the one subagent that the AI product started in the scenario. */
  static of(world: BrowserCaptureWorld): SubagentThread {
    const [subagent, ...others] = world.runningSite.startedSubagents;
    assert.ok(subagent !== undefined && others.length === 0, "The AI product did not start one subagent");
    return new SubagentThread(subagent, world.runningApp.eventLog);
  }

  /** The thread of the turn that started the subagent. */
  get turnThreadId(): string {
    return this.subagent.conversationId;
  }

  /** Waits until the thread of the subagent has a line of this type. Resolves with the first one. */
  async waitForLine(type: string): Promise<LogLine> {
    const [line] = await this.eventLog.waitForLines(`${type} line in the thread of the subagent`, [
      (found) => found.type === type && this.has(found),
    ]);
    assert.ok(line !== undefined);
    return line;
  }

  /** The lines in the thread of the subagent, sorted by time and then by seq. */
  async lines(): Promise<LogLine[]> {
    return (await this.eventLog.lines()).filter((line) => this.has(line));
  }

  private has(line: LogLine): boolean {
    return line.threadId === this.subagent.threadId;
  }
}

// A step before or after this one can start the AI product.
Given("the AI product refuses each request for the work of a subagent", function (this: SubagentWorld) {
  this.refuseSubagentRequests();
});

// The AI product sends the markers of the subagent and the answer in one answer stream, in the step that answers.
When("the AI product starts the subagent {string}", function (this: SubagentWorld, path: string) {
  this.subagentPath = path;
});

When("the subagent ends with the final response {string}", function (this: SubagentWorld, finalResponse: string) {
  const { subagentPath: path } = this;
  assert.ok(path !== undefined, "No step before started a subagent");
  this.runningSite.startSubagentInNextAnswer({ path, finalResponse });
});

// The response line in the thread of the subagent has the time of the end of the subagent, so it comes before the
// response line of the turn. Thus the step finds the response line of the turn by its thread.
Then(
  "the event log has a tool-call line for the start of the subagent and a tool-response line for its end, before the response line of the turn",
  async function (this: SubagentWorld) {
    const { turnThreadId } = SubagentThread.of(this);
    this.lines = await this.runningApp.eventLog.waitForLines("tool-call, tool-response and response lines of the turn, in this order", [
      (line) => line.type === "tool-call",
      (line) => line.type === "tool-response",
      (line) => line.type === "response" && line.threadId === turnThreadId,
    ]);
  },
);

Then("both lines name the subagent {string}, its thread and the thread of the turn", function (this: SubagentWorld, path: string) {
  const { subagent, turnThreadId } = SubagentThread.of(this);
  for (const type of ["tool-call", "tool-response"]) {
    const { tool, subagent: name, subagentThreadId, threadId } = this.foundLine(type);
    assert.deepEqual(
      { tool, subagent: name, subagentThreadId, threadId },
      { tool: "subagent", subagent: path, subagentThreadId: subagent.threadId, threadId: turnThreadId },
      `The ${type} line does not name the subagent, its thread and the thread of the turn`,
    );
  }
});

Then("the thread of the subagent has a gap line with the reason {string}", async function (this: SubagentWorld, reason: string) {
  const gap = await SubagentThread.of(this).waitForLine("gap");
  assert.equal(gap.reason, reason);
});

// The app requests the final response when the answer of the turn ends, so the line comes after the end of the answer.
// The turn of the subagent has the status "completed", so the final response is complete.
Then("the thread of the subagent has a response line with the text {string}", async function (this: SubagentWorld, text: string) {
  const response = await SubagentThread.of(this).waitForLine("response");
  assert.equal(response.text, text);
  assert.equal(response.complete, true, "The final response of the subagent is not complete");
});

// All lines in the thread of the subagent, so that another line in the thread fails the step.
Then("both lines in the thread of the subagent are linked to the thread of the turn", async function (this: SubagentWorld) {
  const thread = SubagentThread.of(this);
  const lines = await thread.lines();
  assert.deepEqual(
    lines.map((line) => line.type),
    ["gap", "response"],
  );
  for (const line of lines) {
    assert.equal(line.parentThreadId, thread.turnThreadId, `The ${line.type} line in the thread of the subagent is not linked to the thread of the turn`);
  }
});

// The app used the token for its own request: the AI product got the token. A JWT starts with "eyJ".
Then("no line has the sign-in token of the page", async function (this: SubagentWorld) {
  const { accessToken, subagentRequests } = this.runningSite;
  assert.ok(
    subagentRequests.some((request) => request.signedIn),
    "The AI product got no request for the work of a subagent with the sign-in token of the page",
  );
  const log = await this.runningApp.eventLog.text();
  assert.ok(!log.includes(accessToken), "The event log has the sign-in token of the page");
  assert.doesNotMatch(log, /eyJ/, "The event log has a token in the form of a JWT");
  assert.doesNotMatch(log, /bearer/i, "The event log has a Bearer token");
});

// The endpoint is the method, the origin and the path of the app's own request. It has no query, because the query has the IDs of the threads.
Then(
  "the thread of the subagent has an error line with the category {string}, linked to the thread of the turn",
  async function (this: SubagentWorld, category: string) {
    const thread = SubagentThread.of(this);
    const { category: found, httpStatus, parentThreadId, endpoint } = await thread.waitForLine("error");
    assert.deepEqual(
      { category: found, httpStatus, parentThreadId, endpoint },
      {
        category,
        httpStatus: SubagentBackend.refusedStatus,
        parentThreadId: thread.turnThreadId,
        endpoint: `GET ${this.runningSite.page(SubagentBackend.path).href}`,
      },
    );
  },
);

Then("the thread of the subagent has no {word} line", async function (this: SubagentWorld, type: string) {
  const lines = await SubagentThread.of(this).lines();
  assert.deepEqual(
    lines.filter((line) => line.type === type),
    [],
  );
});
