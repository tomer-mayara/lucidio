import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { shortcutsWithCurrent } from "../fixtures/lucidio-app-driver.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// The AI products that the app offers (plan of more AI products, rule 10). The driver gives the address of the test
// site of each product to the app, and the development setting LUCIDIO_PRODUCTS names the products that it offers.

Given("the development app uses its default web products", function (this: BrowserCaptureWorld) {
  this.offer();
});

Given("the Lucidio app offers only {product}", function (this: BrowserCaptureWorld, product: Product) {
  this.offer([product]);
});

Given("the Lucidio app offers {product} and {product}", function (this: BrowserCaptureWorld, first: Product, second: Product) {
  this.offer([first, second]);
});

Then("Web lists {string} and {string} with a check beside {string}", async function (this: BrowserCaptureWorld, first: string, second: string, current: string) {
  assert.deepEqual(
    await this.runningApp.webChoices(),
    [first, second].map((name) => ({ name, accessibleName: `${name}, Web`, current: name === current, checked: name === current })),
  );
});

Then("the {product} page stays in place", async function (this: BrowserCaptureWorld, product: Product) {
  assert.deepEqual(await this.runningApp.shownProducts(), [product]);
  assert.deepEqual(await this.runningApp.pageLayout(), this.layoutBeforeOpening);
});

Then("the title shows {product} Web with the picker closed", async function (this: BrowserCaptureWorld, product: Product) {
  await this.runningApp.waitForClosedTitle(product);
});

Then("the page starts directly below the title row", async function (this: BrowserCaptureWorld) {
  const { bounds, width, height } = await this.runningApp.pageLayout();
  assert.deepEqual(bounds, { x: 0, y: 36, width, height: height - 36 });
});

Then("the app shows no title menu", async function (this: BrowserCaptureWorld) {
  // The window has its bar before the page of the product loads. Thus, when the start page is there, a bar is there too.
  await this.runningApp.startPage();
  assert.equal(await this.runningApp.showsProductBar(), false);
});

// The selection of a product (plan of more AI products, rules 4, 5 and 6). Each product has its own page, its own
// sign-in and its own capture. A page that the window does not show keeps its document and its capture.

// If no step before started the AI products and the app, the start page starts them.
Given("the Lucidio app shows {product}", async function (this: BrowserCaptureWorld, product: Product) {
  await this.startPage(product);
  await this.checkShownProduct(product);
});

When("the employee opens the title menu", async function (this: BrowserCaptureWorld) {
  this.layoutBeforeOpening = await this.runningApp.pageLayout();
  await this.runningApp.openTitleMenu();
});

When("the employee pins/pinned the title menu", async function (this: BrowserCaptureWorld) {
  this.layoutBeforeOpening = await this.runningApp.pageLayout();
  await this.runningApp.pinTitleMenu();
});

Then("the picker closes and the title row shows ChatGPT and Claude shortcuts", async function (this: BrowserCaptureWorld) {
  await this.checkShownProduct("chatgpt-webapp");
  assert.deepEqual(await this.runningApp.pinnedShortcuts(), shortcutsWithCurrent("ChatGPT"));
});

When("the employee unpins/unpinned the menu from the title row", async function (this: BrowserCaptureWorld) {
  await this.runningApp.unpinFromTitleRow();
  assert.equal(await this.runningApp.hasCompactTitle(), true);
});

Then("the compact {product} title returns without shortcuts", async function (this: BrowserCaptureWorld, product: Product) {
  await this.runningApp.startPage(product);
  await this.checkShownProduct(product);
  assert.equal(await this.runningApp.hasCompactTitle(), true);
});

Then("the {product} page keeps its size, position and draft", async function (this: BrowserCaptureWorld, product: Product) {
  const layout = await this.runningApp.pageLayout();
  assert.deepEqual(layout, this.layoutBeforeOpening);
  assert.deepEqual(layout.bounds, { x: 0, y: 36, width: layout.width, height: layout.height - 36 });
  const page = await this.runningApp.startPage(product);
  assert.equal(await page.getByLabel(ChatPage.promptLabel).inputValue(), this.draft);
});

Given("the employee is using ChatGPT with Claude Web in the pinned row", async function (this: BrowserCaptureWorld) {
  this.offer(["chatgpt-webapp", "claude-webapp"]);
  await pinInChatGPT(this);
  this.shortcutBounds = await this.runningApp.shortcutBounds();
});

Given("the employee pinned the title menu in ChatGPT", async function (this: BrowserCaptureWorld) {
  await pinInChatGPT(this);
});

async function pinInChatGPT(world: BrowserCaptureWorld) {
  await world.startPage("chatgpt-webapp");
  await world.runningApp.pinTitleMenu();
  await world.checkShownProduct("chatgpt-webapp");
  assert.deepEqual(await world.runningApp.shownProducts("first window"), ["chatgpt-webapp"]);
  assert.deepEqual(await world.runningApp.pinnedShortcuts(), shortcutsWithCurrent("ChatGPT"));
}

When("the employee selects the {product} Web shortcut", async function (this: BrowserCaptureWorld, product: Product) {
  await this.runningApp.selectShortcut(product);
});

Then("Claude opens in the same window without showing the picker", async function (this: BrowserCaptureWorld) {
  assert.equal(await this.runningApp.visibleWindowCount(), 1);
  await checkPinnedClaude(this);
});

Given("the employee selected the Claude Web shortcut", async function (this: BrowserCaptureWorld) {
  await this.runningApp.selectShortcut("claude-webapp");
  await checkPinnedClaude(this);
});

Then("the Lucidio app shows Claude with the shortcuts pinned", async function (this: BrowserCaptureWorld) {
  await checkPinnedClaude(this);
});

async function checkPinnedClaude(world: BrowserCaptureWorld) {
  await world.runningApp.startPage("claude-webapp", "first window");
  await world.checkShownProduct("claude-webapp");
  assert.deepEqual(await world.runningApp.pinnedShortcuts(), shortcutsWithCurrent("Claude"));
}

Then("the shortcuts stay in place", async function (this: BrowserCaptureWorld) {
  assert.deepEqual(await this.runningApp.shortcutBounds(), this.shortcutBounds);
});

// The name in quotes is the name of the product in the title menu. The step ends when the window shows the page of the product.
// If no step before started the AI products and the app, the start page starts them: the employee selects the product
// in a window that shows the start page of its first product.
When("the employee selects/selected {string} under Web in the title menu", async function (this: BrowserCaptureWorld, name: string) {
  if (this.app === undefined) await this.startPage();
  await this.runningApp.selectInTitleMenu(this.productNamed(name));
});

// The menu of the app has one item for each AI product that the app offers (plan of more AI products, ticket T11). The
// name in quotes is the name of the item. The step ends when the window shows the page of the product. If no step
// before started the AI products and the app, the start page starts them.
When("the employee selects/selected {string} in the menu of the app", async function (this: BrowserCaptureWorld, name: string) {
  if (this.app === undefined) await this.startPage();
  await this.runningApp.selectInMenu(this.productNamed(name));
});

Then("{product} received no request", async function (this: BrowserCaptureWorld, product: Product) {
  assert.equal(product, "claude-webapp", "Only the test site of Claude keeps the requests that it received");
  // The window loads the page of the product that it shows first at the start of the app. When that page has loaded,
  // a page that the app loads at its start had the same time to send its first request.
  await this.runningApp.startPage();
  assert.deepEqual(this.runningClaudeSite.receivedRequests(), []);
});

// If no step before started the AI products and the app, the start page starts them.
Given("the employee typed the draft {string} in {product}", async function (this: BrowserCaptureWorld, draft: string, product: Product) {
  const page = await this.startPage(product);
  await page.getByLabel(ChatPage.promptLabel).fill(draft);
  this.draft = draft;
});

Then("{product} still shows the draft {string}", async function (this: BrowserCaptureWorld, product: Product, draft: string) {
  const page = await this.runningApp.startPage(product);
  assert.equal(await page.getByLabel(ChatPage.promptLabel).inputValue(), draft);
  assert.deepEqual(await this.runningApp.shownProducts(), [product]);
});

Then(
  "the event log has a response line with the product {string} and the complete text {string}",
  async function (this: BrowserCaptureWorld, product: string, text: string) {
    const [response] = await this.runningApp.eventLog.waitForLines(`response line of ${product}`, [(line) => line.type === "response" && line.product === product]);
    assert.ok(response);
    assert.equal(response.text, text);
    assert.equal(response.complete, true);
  },
);
