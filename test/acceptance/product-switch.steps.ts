import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// The AI products that the app offers (plan of more AI products, rule 10). The driver gives the address of the test
// site of each product to the app, and the development setting LUCIDIO_PRODUCTS names the products that it offers.

Given("the Lucidio app offers only {product}", function (this: BrowserCaptureWorld, product: Product) {
  this.offer([product]);
});

Given("the Lucidio app offers {product} and {product}", function (this: BrowserCaptureWorld, first: Product, second: Product) {
  this.offer([first, second]);
});

// The product bar (plan of more AI products, rule 7). The window has it when the app offers more than one product.

Then("the product bar shows {string} and {string}", async function (this: BrowserCaptureWorld, first: string, second: string) {
  assert.deepEqual(await this.runningApp.productBarNames(), [first, second]);
});

Then("the app shows no product bar", async function (this: BrowserCaptureWorld) {
  // The window has its bar before the page of the product loads. Thus, when the start page is there, a bar is there too.
  await this.runningApp.startPage();
  assert.equal(await this.runningApp.showsProductBar(), false);
});

// The selection of a product (plan of more AI products, rules 4, 5 and 6). Each product has its own page, its own
// sign-in and its own capture. A page that the window does not show keeps its document and its capture.

// If no step before started the AI products and the app, the start page starts them.
Given("the Lucidio app shows {product}", async function (this: BrowserCaptureWorld, product: Product) {
  await this.startPage(product);
  assert.deepEqual(await this.runningApp.shownProducts(), [product]);
  await this.checkProductBarMark(product);
});

// The name in quotes is the name of the product in the bar. The step ends when the window shows the page of the product.
// If no step before started the AI products and the app, the start page starts them: the employee selects the product
// in a window that shows the start page of its first product.
When("the employee selects/selected {string} in the product bar", async function (this: BrowserCaptureWorld, name: string) {
  if (this.app === undefined) await this.startPage();
  await this.runningApp.selectInProductBar(this.productNamed(name));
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
