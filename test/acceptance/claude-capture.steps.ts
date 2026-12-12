import assert from "node:assert/strict";
import { When } from "@cucumber/cucumber";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// The capture of Claude (plan of more AI products, tickets T07 and T14 to T23). The test site of Claude acts as Claude.

/** Only the test site of Claude has an address that answers with a stream, and that the app does not know. */
function assertClaude(product: Product): void {
  assert.equal(product, "claude-webapp", "Only the test site of Claude has a request that the app does not know");
}

// If no step before started the AI products and the app, the start page starts them.
When("the page of {product} sends a request that the app does not know", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  const page = await this.startPage(product);
  await page.getByRole("button", { name: ClaudeTestSite.sendButton }).click();
});

// The step ends when the page shows the end of the stream: then the app has read the response.
When("{product} answers the request with a stream", async function (this: BrowserCaptureWorld, product: Product) {
  assertClaude(product);
  await this.runningClaudeSite.answerWithStream();
  const page = await this.runningApp.startPage(product);
  await page.getByText(ClaudeTestSite.streamEndedText, { exact: true }).waitFor();
});
