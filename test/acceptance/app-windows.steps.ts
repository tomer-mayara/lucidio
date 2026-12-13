import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { Given, Then, When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { AppWindowName } from "../fixtures/lucidio-app-driver.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// More than one window (plan of more AI products, M8, ticket T12). "New Window" in the menu of the app opens a window
// with its own product bar and its own pages. A step names its window: the first window, the second window, or the new
// window, which the employee opened last.

// The step ends when the new window shows the start page of the product that the employee selected last. If no step
// before started the AI products and the app, the start page starts them.
When("the employee opens/opened a new window", async function (this: BrowserCaptureWorld) {
  if (this.app === undefined) await this.startPage();
  await this.runningApp.openNewWindow();
});

// If no step before started the AI products and the app, the start page starts them. The first window shows the product,
// and then the employee opens a new window, which shows the same product: the product that the employee selected last.
Given("two windows show {product}", async function (this: BrowserCaptureWorld, product: Product) {
  await this.startPage();
  if (!isDeepStrictEqual(await this.runningApp.shownProducts(), [product])) await this.runningApp.selectInProductBar(product);
  await this.runningApp.openNewWindow();
  for (const window of ["first window", "second window"] satisfies AppWindowName[]) assert.deepEqual(await this.runningApp.shownProducts(window), [product]);
});

// The name in quotes is the name of the product in the bar. The step ends when the window shows the page of the product.
When("the employee selects/selected {string} in the product bar of {window}", async function (this: BrowserCaptureWorld, name: string, window: AppWindowName) {
  await this.runningApp.selectInProductBar(this.productNamed(name), window);
});

// Each window shows one product, and its bar marks that product.
Then("one window shows {product} and the other window shows {product}", async function (this: BrowserCaptureWorld, one: Product, other: Product) {
  assert.equal(await this.runningApp.visibleWindowCount(), 2);
  const windows: AppWindowName[] = ["first window", "second window"];
  const shown = await Promise.all(windows.map((window) => this.runningApp.shownProducts(window)));
  assert.ok(
    [[[one], [other]], [[other], [one]]].some((expected) => isDeepStrictEqual(expected, shown)),
    `The windows show ${JSON.stringify(shown)}, not ${one} and ${other}`,
  );
  for (const [index, window] of windows.entries()) {
    const [product] = shown[index] ?? [];
    assert.ok(product !== undefined);
    await this.runningApp.waitForProductBarMark(product, window);
  }
});

// The employee sends the prompt with the chat of the page that the window shows.
When("the employee sends/sent the prompt {string} in {window}", async function (this: BrowserCaptureWorld, prompt: string, window: AppWindowName) {
  await this.sendPrompt(prompt, false, { window });
});

// The employee sends the prompt with the chat of the page of the product in the window.
Given("{product} started to answer the prompt {string} in {window}", async function (this: BrowserCaptureWorld, product: Product, prompt: string, window: AppWindowName) {
  await this.sendPrompt(prompt, false, { product, window });
});

// The AI product sends nothing more until the employee stops the answer. The step ends when the page shows the part.
Given("{product} sent the first part {string} in {window}", async function (this: BrowserCaptureWorld, product: Product, part: string, window: AppWindowName) {
  await this.sendFirstPart(product, part, window);
});

// A closed window stops only its own capture (plan of more AI products, rule 9, ticket T13). The step ends when the app
// no longer has the window. The other window stays open, so the next steps read the event log while the app runs.
When("the employee closes/closed {window}", async function (this: BrowserCaptureWorld, window: AppWindowName) {
  await this.runningApp.closeWindow(window);
});

// Each page has its own capture, also two pages of the same product (plan of more AI products, rule 6). The step waits
// for the prompt line, and then reads each line of the event log.
Then("the event log has one prompt line with the text {string}", async function (this: BrowserCaptureWorld, text: string) {
  const isPrompt = (line: { type?: unknown; text?: unknown }): boolean => line.type === "prompt" && line.text === text;
  await this.runningApp.eventLog.waitForLines(`prompt line with the text ${text}`, [isPrompt]);
  const lines = await this.runningApp.eventLog.lines();
  assert.equal(lines.filter(isPrompt).length, 1);
});
