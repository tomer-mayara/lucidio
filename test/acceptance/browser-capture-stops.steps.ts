import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import type { PageState } from "../fixtures/lucidio-app-driver.ts";
import { Poll } from "../fixtures/poll.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/**
 * The scenarios of a stop of the capture: a crash of the page, a detach of
 * its debugger, and a quit of the app (plan, rule 14). Playwright closes a
 * page when its process crashes, and does not use it again. Thus the steps
 * after a crash or a detach use the page through the main process of the app.
 */
class StopScenario {
  /** The prompt that the employee sends after the crash or the detach. */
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

/**
 * The site sees the WebSocket before the app can have the debugger events of
 * the WebSocket: they come to the app on another path. When the debugger
 * detaches before the tap has these events, the tap does not know the
 * WebSocket, and ignores its frames. Thus the step also waits for the
 * capture: the event of the probe request comes after the events of the
 * WebSocket on the same debugger, so the tap then has them.
 */
Given("the page of the AI product opened its WebSocket", async function (this: BrowserCaptureWorld) {
  await this.startPage();
  await this.runningSite.waitForSocket();
  await this.runningApp.waitForCapture(TestSite.otherPath);
});

When("the page crashes", async function (this: BrowserCaptureWorld) {
  await this.runningApp.crashPage();
});

When("the debugger of the page detaches", async function (this: BrowserCaptureWorld) {
  await this.runningApp.detachDebugger();
});

Then("the capture starts again", async function (this: BrowserCaptureWorld) {
  await this.runningApp.waitForCapture(TestSite.otherPath);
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

Then("a prompt that the employee sends after the crash/detach is recorded", async function (this: BrowserCaptureWorld) {
  await this.runningApp.runInPage(StopScenario.sendPrompt(StopScenario.prompt));
  await this.runningSite.answer(StopScenario.answer);

  this.lines = await this.runningApp.eventLog.waitForLines("prompt line and complete response line after the capture-stopped gap line", [
    (line) => line.type === "gap" && line.reason === "capture-stopped",
    (line) => line.type === "prompt" && line.text === StopScenario.prompt,
    (line) => line.type === "response" && line.text === StopScenario.answer && line.complete === true,
  ]);
});

Then("the AI product sent that answer on the WebSocket that the page opened before the detach", function (this: BrowserCaptureWorld) {
  // The page opens its WebSocket when it loads, and the detach does not load the page again.
  assert.equal(this.runningSite.openedSockets, 1);
  // This answer is the only answer of the scenario, and the site sends its stream items on the WebSocket.
  assert.ok(
    this.runningSite.framesToPage.some((frame) => frame.includes('"stream-item"')),
    "No frame to the page has a stream item of the answer",
  );
});
