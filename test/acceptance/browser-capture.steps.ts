import assert from "node:assert/strict";
import { After, Given, Then, When, World, setDefaultTimeout, setWorldConstructor } from "@cucumber/cucumber";
import type { Page } from "playwright";
import type { LogLine } from "../fixtures/event-log-file.ts";
import { LucidioAppDriver } from "../fixtures/lucidio-app-driver.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { TestSite, type TestSiteOptions } from "../fixtures/test-site/test-site.ts";

// Electron needs some seconds to start, and more on a CI runner.
setDefaultTimeout(60_000);

/** The state of one scenario: the AI product, the app, and the log lines that a step found. */
class BrowserCaptureWorld extends World {
  site?: TestSite;
  app?: LucidioAppDriver;
  /** The lines that the last "the event log has" step found, in their order. */
  lines?: LogLine[];

  /** The app, which a step before must start. */
  get runningApp(): LucidioAppDriver {
    assert.ok(this.app, "The app did not start");
    return this.app;
  }

  /** The AI product, which a step before must start. */
  get runningSite(): TestSite {
    assert.ok(this.site, "The AI product did not start");
    return this.site;
  }

  /** Starts the AI product and the app. */
  async start(options?: TestSiteOptions): Promise<void> {
    this.site = await TestSite.start(options);
    this.app = await LucidioAppDriver.start(this.site.url);
  }

  /** Starts the AI product and the app, and signs the employee in. Resolves with the start page. */
  async startSignedIn(options?: TestSiteOptions): Promise<Page> {
    await this.start(options);
    const page = await this.runningApp.startPage();
    await page.getByRole("button", { name: TestSite.signInButton }).click();
    await page.getByText(TestSite.signedInText, { exact: true }).waitFor();
    return page;
  }

  /** The line of this type among the lines that the last "the event log has" step found. */
  foundLine(type: string): LogLine {
    const line = this.lines?.find((found) => found.type === type);
    assert.ok(line, `The scenario found no ${type} line`);
    return line;
  }

  /** The two lines that the last "the event log has" step found, in their order. */
  foundPair(): [LogLine, LogLine] {
    const [first, second, ...others] = this.lines ?? [];
    assert.ok(first && second && others.length === 0, "The scenario found no two lines");
    return [first, second];
  }
}

setWorldConstructor(BrowserCaptureWorld);

When("the employee starts the Lucidio app", async function (this: BrowserCaptureWorld) {
  await this.start();
});

Given("the employee signed in to the AI product in the Lucidio app", async function (this: BrowserCaptureWorld) {
  await this.startSignedIn();
});

When("the employee restarts the Lucidio app", async function (this: BrowserCaptureWorld) {
  await this.runningApp.restart();
});

Then("the app shows the start page of the AI product", async function (this: BrowserCaptureWorld) {
  const page = await this.runningApp.startPage();
  assert.equal(await page.title(), TestSite.startPageTitle);
  assert.equal(await page.locator("h1").textContent(), TestSite.startPageText);
  assert.equal(await this.runningApp.visibleWindowCount(), 1);
});

Then("the AI product shows that the employee is signed in", async function (this: BrowserCaptureWorld) {
  const page = await this.runningApp.startPage();
  assert.equal(await page.getByRole("status").textContent(), TestSite.signedInText);
});

Given("the employee {string} is signed in to the AI product", async function (this: BrowserCaptureWorld, email: string) {
  const page = await this.startSignedIn({ account: email });
  // The page shows the email when GET /backend-api/me is complete.
  await page.getByText(email, { exact: true }).waitFor();
});

Given("the employee selected the model {string}", async function (this: BrowserCaptureWorld, model: string) {
  const page = await this.runningApp.startPage();
  await page.getByLabel(ChatPage.modelLabel).selectOption(model);
});

Given("the AI product sends its answers in the conversation stream", function (this: BrowserCaptureWorld) {
  this.runningSite.sendAnswers("conversation-stream");
});

Given("the AI product sends its answers through a WebSocket, after a hand-off", function (this: BrowserCaptureWorld) {
  this.runningSite.sendAnswers("handoff");
});

When("the employee sends the prompt {string}", async function (this: BrowserCaptureWorld, prompt: string) {
  const page = await this.runningApp.startPage();
  await page.getByLabel(ChatPage.promptLabel).fill(prompt);
  await page.getByRole("button", { name: ChatPage.sendButton }).click();
});

When("the AI product answers {string}", async function (this: BrowserCaptureWorld, answer: string) {
  await this.runningSite.answer(answer);
  const page = await this.runningApp.startPage();
  await page.getByText(answer, { exact: true }).waitFor();
});

Then(
  "the event log has a/an {word} line and a/an {word} line, in this order",
  async function (this: BrowserCaptureWorld, first: string, second: string) {
    this.lines = await this.runningApp.eventLog.waitForTypes([first, second]);
  },
);

Then("both lines have the same thread ID", function (this: BrowserCaptureWorld) {
  const [first, second] = this.foundPair();
  assert.equal(typeof first.threadId, "string");
  assert.notEqual(first.threadId, "");
  assert.equal(second.threadId, first.threadId);
});

Then("both lines name the user {string}", function (this: BrowserCaptureWorld, email: string) {
  for (const line of this.foundPair()) assert.equal(line.user, email, `The ${line.type} line names another user`);
});

Then(
  "the prompt line has the model {string} and the text {string}",
  function (this: BrowserCaptureWorld, model: string, text: string) {
    const prompt = this.foundLine("prompt");
    assert.equal(prompt.model, model);
    assert.equal(prompt.text, text);
  },
);

Then("the response line has the complete text {string}", function (this: BrowserCaptureWorld, text: string) {
  const response = this.foundLine("response");
  assert.equal(response.text, text);
  assert.equal(response.complete, true);
});

Then("the event log has no {word} line", async function (this: BrowserCaptureWorld, type: string) {
  const lines = await this.runningApp.eventLog.lines();
  assert.deepEqual(
    lines.filter((line) => line.type === type),
    [],
  );
});

After(async function (this: BrowserCaptureWorld) {
  await this.app?.close();
  await this.site?.close();
});
