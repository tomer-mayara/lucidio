import { Given } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// The AI products that the app offers (plan of more AI products, rule 10). The driver gives the address of the test
// site of each product to the app, and the development setting LUCIDIO_PRODUCTS names the products that it offers.

Given("the Lucidio app offers only {product}", function (this: BrowserCaptureWorld, product: Product) {
  this.offerOnly(product);
});
