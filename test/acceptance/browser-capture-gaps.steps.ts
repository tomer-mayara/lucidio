import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ClaudeChatPage } from "../fixtures/claude-test-site/claude-chat-page.ts";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import type { EventLogFile, LogLine } from "../fixtures/event-log-file.ts";
import { Poll } from "../fixtures/poll.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/**
 * The scenarios of gap lines. The AI product changes the form of its chat
 * (see `ChatForm`), so that the app cannot read the request or the answer.
 * The page still operates as usual. The steps of Claude also use
 * `waitForQuietLog()` (ticket T17).
 */
export class GapScenario {
  /** The answer of the AI product to the prompt of each scenario. */
  static readonly answer = "Hi! How can I help you today?";
  /** The time in ms in which the event log must not change: see `waitForQuietLog()`. */
  private static readonly quietTime = 500;

  /** A test for a gap line with this reason. */
  static isGap(reason: string): (line: LogLine) => boolean {
    return (line) => line.type === "gap" && line.reason === reason;
  }

  /**
   * Waits until the event log has lines of these types, and then a gap line
   * with this reason, in this order. Other lines can come between them.
   * Keeps the lines for the next steps.
   */
  static async waitForLinesAndGap(world: BrowserCaptureWorld, types: readonly string[], reason: string): Promise<void> {
    const wanted = [...types.map((type) => `${type} line`), `gap line with the reason ${reason}`].join(", ");
    world.lines = await world.runningApp.eventLog.waitForLines(`${wanted}, in this order`, [
      ...types.map((type) => (line: LogLine) => line.type === type),
      GapScenario.isGap(reason),
    ]);
  }

  /** The message of the gap line that the last "the event log has" step found. Fails when the line has no message. */
  static messageOf(world: BrowserCaptureWorld): string {
    const { message } = world.foundLine("gap");
    assert.ok(typeof message === "string", "The gap line has no message");
    return message;
  }

  /**
   * Waits until the event log has not changed for `quietTime` ms. The page
   * can show the answer before the app has read the end of the answer. After
   * this wait, a step that checks that the log has no line of a type does
   * not pass only because the app has not written the line yet.
   */
  static async waitForQuietLog(eventLog: EventLogFile): Promise<void> {
    let text: string | undefined;
    let changed = Date.now();
    await Poll.until(`event log with no change for ${GapScenario.quietTime} ms`, async () => {
      const now = await eventLog.text();
      if (now !== text) {
        text = now;
        changed = Date.now();
      }
      return Date.now() - changed >= GapScenario.quietTime ? true : undefined;
    });
  }
}

// The steps that change the chat come before the AI product starts, so that the page loads in the changed form.
Given("the AI product changed the form of its conversation request", function (this: BrowserCaptureWorld) {
  this.changeChat("request-form");
});

Given("the AI product moved its conversation request to a new address", function (this: BrowserCaptureWorld) {
  this.changeChat("request-address");
});

// The test Claude changes the stream of each next prompt, so the step of Claude can also come after the start (ticket T19).
// The test site of Claude starts here if no step before started it.
Given("{product} changed the form of its answer stream", async function (this: BrowserCaptureWorld, product: Product) {
  if (product === "claude-webapp") {
    this.claudeSite ??= await ClaudeTestSite.start();
    this.claudeSite.changeAnswerStream();
    return;
  }
  this.changeChat("answer-form");
});

// Ticket ER28. After the first part of the answer, the AI product sends an event whose lines have 4 MiB and one character.
// The step ends when the site has written it. The page of the test Claude counts it, so the step also waits for that.
When("{product} sends an event of the answer stream that is larger than 4 MiB", async function (this: BrowserCaptureWorld, product: Product) {
  if (product === "claude-webapp") {
    const events = await this.runningClaudeSite.sendTooLargeEvent();
    await ClaudeChatPage.waitForStreamEvents(await this.startPage(product), events);
    return;
  }
  await this.runningSite.sendTooLargeEvent();
});

// The page shows the answer also when the app cannot read the request or the answer. Then the step waits until the app
// has written the lines of the answer, so that a later "the event log has no … line" step is meaningful.
Then("the AI product answers as usual", async function (this: BrowserCaptureWorld) {
  await this.answer(GapScenario.answer);
  await GapScenario.waitForQuietLog(this.runningApp.eventLog);
});

Then("the event log has a gap line with the reason {string}", async function (this: BrowserCaptureWorld, reason: string) {
  this.lines = await this.runningApp.eventLog.waitForLines(`gap line with the reason ${reason}`, [GapScenario.isGap(reason)]);
});

Then("the event log has a gap line with the reason {string} and a message", async function (this: BrowserCaptureWorld, reason: string) {
  this.lines = await this.runningApp.eventLog.waitForLines(`gap line with the reason ${reason}`, [GapScenario.isGap(reason)]);
  assert.notEqual(GapScenario.messageOf(this), "", "The message of the gap line is empty");
});

Then("the event log has a gap line with the reason {string} and the product {string}", async function (this: BrowserCaptureWorld, reason: string, product: string) {
  this.lines = await this.runningApp.eventLog.waitForLines(`gap line with the reason ${reason} and the product ${product}`, [
    (line) => GapScenario.isGap(reason)(line) && line.product === product,
  ]);
});

Then(
  "the event log has a prompt line and a gap line with the reason {string}, in this order",
  async function (this: BrowserCaptureWorld, reason: string) {
    await GapScenario.waitForLinesAndGap(this, ["prompt"], reason);
  },
);

// After a crash, the app writes the lines that it holds, and then the gap line of the stop.
Then(
  "the event log has a prompt line, a response line and a gap line with the reason {string}, in this order",
  async function (this: BrowserCaptureWorld, reason: string) {
    await GapScenario.waitForLinesAndGap(this, ["prompt", "response"], reason);
  },
);

// The step first waits until the event log has not changed for a short time, so that a second gap line would be there.
Then("the event log has only one gap line", async function (this: BrowserCaptureWorld) {
  await GapScenario.waitForQuietLog(this.runningApp.eventLog);
  const lines = await this.runningApp.eventLog.lines();
  assert.equal(lines.filter((line) => line.type === "gap").length, 1);
});

// The message is a fixed text for people. It never has a value from the traffic, for example the prompt.
Then("the message does not contain {string}", function (this: BrowserCaptureWorld, text: string) {
  assert.ok(!GapScenario.messageOf(this).includes(text), `The message of the gap line contains "${text}"`);
});

// The message of a lost body names its cause (ticket ER22).
Then("the gap line has the message {string}", function (this: BrowserCaptureWorld, message: string) {
  assert.equal(GapScenario.messageOf(this), message);
});
