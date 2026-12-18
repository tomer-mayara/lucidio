import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import type { Page } from "playwright";
import type { LogLine } from "../fixtures/event-log-file.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { GapScenario } from "./browser-capture-gaps.steps.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/**
 * The scenarios of an answer whose stream breaks (ticket T34). The test site
 * breaks the conversation stream after the first part of the answer. The
 * page then asks for the rest of the answer at the resume address, as
 * ChatGPT does: see `ChatBackend.breakAnswer()` and `ChatPage`.
 */
class ResumeScenario {
  /**
   * Breaks the stream of the answer that the AI product sends now, with the
   * rest of the answer at the resume address, or with no rest when `rest` is
   * undefined. Resolves with the page of the AI product when the stream has
   * broken.
   */
  static async breakAnswer(world: BrowserCaptureWorld, rest?: string): Promise<Page> {
    const { answering } = world;
    assert.ok(answering, "The AI product did not start to answer");
    world.runningSite.breakAnswer(rest);
    await answering;
    return world.runningApp.startPage();
  }

  /** The lines of the event log of these types, when the log has not changed for a short time: see `GapScenario.waitForQuietLog()`. */
  static async linesOf(world: BrowserCaptureWorld, types: readonly string[]): Promise<LogLine[]> {
    const { eventLog } = world.runningApp;
    await GapScenario.waitForQuietLog(eventLog);
    return (await eventLog.lines()).filter((line) => types.includes(line.type));
  }
}

When(
  "the stream of the answer breaks, and the page gets the rest {string} at the resume address",
  async function (this: BrowserCaptureWorld, rest: string) {
    const page = await this.runningApp.startPage();
    const firstPart = await page.locator(`#${ChatPage.answerId}`).textContent();
    await ResumeScenario.breakAnswer(this, rest);
    await this.waitForAnswer(`${firstPart ?? ""}${rest}`);
  },
);

// The page tries the resume a few times. The step ends when the page shows that each try failed.
When("the stream of the answer breaks, and each try of the resume fails", async function (this: BrowserCaptureWorld) {
  const page = await ResumeScenario.breakAnswer(this);
  await page.getByText(ChatPage.resumeFailedMessage, { exact: true }).waitFor();
});

Then("the event log has no error line and no gap line", async function (this: BrowserCaptureWorld) {
  assert.deepEqual(await ResumeScenario.linesOf(this, ["error", "gap"]), []);
});

Then("the event log has only one error line and no gap line", async function (this: BrowserCaptureWorld) {
  const lines = await ResumeScenario.linesOf(this, ["error", "gap"]);
  assert.deepEqual(
    lines.map((line) => line.type),
    ["error"],
  );
});
