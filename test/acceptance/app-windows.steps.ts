import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { Given, Then, When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { shortcutsWithCurrent, type AppWindowName } from "../fixtures/lucidio-app-driver.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// More than one window (plan of more AI products, M8, ticket T12). "New Window" in the menu of the app opens a window
// with its own title menu and its own pages. A step names its window: the first window, the second window, or the new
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
  if (!isDeepStrictEqual(await this.runningApp.shownProducts(), [product])) await this.runningApp.selectInTitleMenu(product);
  await this.runningApp.openNewWindow();
  for (const window of ["first window", "second window"] satisfies AppWindowName[]) assert.deepEqual(await this.runningApp.shownProducts(window), [product]);
});

async function checkWindow(world: BrowserCaptureWorld, window: AppWindowName, name: "ChatGPT" | "Claude", pinned: boolean): Promise<void> {
  const product = world.productNamed(name);
  assert.deepEqual(await world.runningApp.shownProducts(window), [product]);
  await world.runningApp.waitForClosedTitle(product, window);
  if (pinned) assert.deepEqual(await world.runningApp.pinnedShortcuts(window), shortcutsWithCurrent(name));
  else assert.equal(await world.runningApp.hasCompactTitle(window), true);
}

interface PreferenceWorld extends BrowserCaptureWorld {
  beforePreferenceSave: number;
}

Given("the app cannot save preferences", async function (this: PreferenceWorld) {
  await this.runningApp.blockPreferenceWrites();
  this.beforePreferenceSave = this.runningApp.consoleLineCount;
});

Then("the app reported a preference save failure without private details", async function (this: PreferenceWorld) {
  const line = await this.runningApp.waitForConsoleLine(
    "preference save failure",
    (entry) => entry.startsWith("app-state ") || entry.startsWith("Lucidio could not save the AI product"),
    this.beforePreferenceSave,
  );
  // A line of the console of the errors: the operation and the reason, with no message, path or stack (ticket ER24).
  assert.ok(line === "app-state reason=save-failed", "Expected only the app-state operation and save-failed reason");
  this.beforePreferenceSave = this.runningApp.consoleLineCount;
});

Then("both windows show Claude with shortcuts pinned", async function (this: BrowserCaptureWorld) {
  assert.equal(await this.runningApp.visibleWindowCount(), 2);
  await checkWindow(this, "first window", "Claude", true);
  await checkWindow(this, "second window", "Claude", true);
});

Given("the first window shows ChatGPT and the second shows Claude", async function (this: BrowserCaptureWorld) {
  await this.startPage("chatgpt-webapp");
  await this.runningApp.openNewWindow();
  await this.runningApp.selectInTitleMenu("claude-webapp", "second window");
});

Given("both menus are unpinned and Claude was selected last", async function (this: BrowserCaptureWorld) {
  await checkWindow(this, "first window", "ChatGPT", false);
  await checkWindow(this, "second window", "Claude", false);
});

Given("the employee pinned the menu in the first window", async function (this: BrowserCaptureWorld) {
  await this.runningApp.pinTitleMenu("first window");
  await checkWindow(this, "first window", "ChatGPT", true);
});

Then("the new window shows Claude with shortcuts pinned", async function (this: BrowserCaptureWorld) {
  assert.equal(await this.runningApp.visibleWindowCount(), 3);
  await checkWindow(this, "new window", "Claude", true);
});

Then("the second window still shows Claude without shortcuts", async function (this: BrowserCaptureWorld) {
  await checkWindow(this, "second window", "Claude", false);
  await checkWindow(this, "first window", "ChatGPT", true);
});

Given("the second window shows Claude with shortcuts pinned", async function (this: BrowserCaptureWorld) {
  await checkWindow(this, "second window", "Claude", true);
});

Given("the employee unpinned the menu in the first window", async function (this: BrowserCaptureWorld) {
  await this.runningApp.unpinFromTitleRow("first window");
  await checkWindow(this, "first window", "ChatGPT", false);
});

Then("the new window shows Claude without shortcuts", async function (this: BrowserCaptureWorld) {
  assert.equal(await this.runningApp.visibleWindowCount(), 3);
  await checkWindow(this, "new window", "Claude", false);
});

Then("the second window still shows Claude with shortcuts pinned", async function (this: BrowserCaptureWorld) {
  await checkWindow(this, "second window", "Claude", true);
  await checkWindow(this, "first window", "ChatGPT", false);
});

Given("the second window was opened last", async function (this: BrowserCaptureWorld) {
  assert.equal(await this.runningApp.openedLast("second window"), true);
  assert.equal(await this.runningApp.hasFocusedWindow(), false);
  for (const window of ["first window", "second window"] as const) await this.runningApp.waitForClosedTitle("chatgpt-webapp", window);
});

When("the employee chooses {string} in the View menu", async function (this: BrowserCaptureWorld, label: string) {
  await this.runningApp.clickMenuItem("View", label);
});

Then("the picker opens in the second window only", async function (this: BrowserCaptureWorld) {
  await this.runningApp.waitForPicker("second window");
  await this.runningApp.waitForClosedTitle("chatgpt-webapp", "first window");
  assert.equal(await this.runningApp.visibleWindowCount(), 2);
  assert.equal(await this.runningApp.hasFocusedWindow(), false);
  for (const window of ["first window", "second window"] as const) assert.deepEqual(await this.runningApp.shownProducts(window), ["chatgpt-webapp"]);
});

Then("ChatGPT is marked under Web", async function (this: BrowserCaptureWorld) {
  assert.deepEqual(await this.runningApp.webChoices("second window"), [
    { name: "ChatGPT", accessibleName: "ChatGPT, Web", current: true, checked: true },
    { name: "Claude", accessibleName: "Claude, Web", current: false, checked: false },
  ]);
});

// The name in quotes is the name of the product in the title menu. The step ends when the window shows the page of the product.
When("the employee selects/selected {string} under Web in the title menu of {window}", async function (this: BrowserCaptureWorld, name: string, window: AppWindowName) {
  await this.runningApp.selectInTitleMenu(this.productNamed(name), window);
});

// Each window shows one product, and its title shows that product.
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
    await this.runningApp.waitForClosedTitle(product, window);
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
