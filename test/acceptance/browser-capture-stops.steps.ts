import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import type { PageState } from "../fixtures/lucidio-app-driver.ts";
import { Poll } from "../fixtures/poll.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/**
 * The scenarios of a stop of the capture: a crash of the page, and a quit of
 * the app (plan, rule 14). Playwright closes a page when its process
 * crashes, and does not use it again. Thus the steps after a crash use the
 * page through the main process of the app.
 */
class StopScenario {
  /** The prompt that the employee sends after the crash. */
  static readonly prompt = "Write a short poem";
  /** The answer of the AI product to that prompt. */
  static readonly answer = "Roses are red.";

  /** A script that sends a prompt with the chat of the start page, as the employee does. */
  static sendPrompt(prompt: string): string {
    return (
      `document.querySelector('textarea[name="prompt"]').value = ${JSON.stringify(prompt)};` +
      `[...document.querySelectorAll("#composer button")]` +
      `.find((button) => button.textContent === ${JSON.stringify(ChatPage.sendButton)}).click();`
    );
  }
}

When("the page crashes", async function (this: BrowserCaptureWorld) {
  await this.runningApp.crashPage();
});

// A clean quit, as with Cmd+Q. The data folder stays, so that the next steps can read the event log.
When("the employee quits the Lucidio app", async function (this: BrowserCaptureWorld) {
  await this.runningApp.quit();
});

Then("the app shows the AI product again", async function (this: BrowserCaptureWorld) {
  const start = this.runningSite.url.href;
  let last: PageState | undefined;
  const page = await Poll.until("start page of the AI product after the crash", async () => {
    const state = await this.runningApp.pageState();
    last = state ?? last;
    return state?.url === start && state.loaded ? state : undefined;
  }).catch(async (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message} Last page state: ${JSON.stringify(last)}. ${await this.runningApp.crashReport()}`);
  });
  assert.equal(page.title, TestSite.startPageTitle);
  assert.equal(page.heading, TestSite.startPageText);
  assert.equal(await this.runningApp.visibleWindowCount(), 1);
});

Then("a prompt that the employee sends after the crash is recorded", async function (this: BrowserCaptureWorld) {
  await this.runningApp.runInPage(StopScenario.sendPrompt(StopScenario.prompt));
  await this.runningSite.answer(StopScenario.answer);

  this.lines = await this.runningApp.eventLog.waitForLines("prompt line and complete response line after the capture-stopped gap line", [
    (line) => line.type === "gap" && line.reason === "capture-stopped",
    (line) => line.type === "prompt" && line.text === StopScenario.prompt,
    (line) => line.type === "response" && line.text === StopScenario.answer && line.complete === true,
  ]);
});
