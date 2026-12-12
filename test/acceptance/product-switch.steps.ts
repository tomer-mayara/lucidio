import assert from "node:assert/strict";
import { Given, Then } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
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
