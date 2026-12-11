import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { AppCaptureBench } from "../fixtures/app-capture-bench.ts";
import type { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// All pages write to one event log (plan of more AI products, rule 6, ticket
// T05). One AppCapture has the parts that all pages share: the seq counter,
// the policy, the event log and the sender. It makes the session of each
// page. The test products have the two IDs of the contract.

/** The pages of two test products in one capture of the app. Each page told the email of its user. */
async function twoPages(t: TestContext): Promise<{ bench: AppCaptureBench; chatGpt: ProductPageHarness; claude: ProductPageHarness }> {
  const bench = AppCaptureBench.open(t);
  const chatGpt = await bench.page(new TestWebProduct("chatgpt-webapp", "Test ChatGPT", "https://chatgpt.test.example/"));
  const claude = await bench.page(new TestWebProduct("claude-webapp", "Test Claude", "https://claude.test.example/"));
  await chatGpt.post(TestWebProduct.accountPath, {}, "alex@example.com");
  await claude.post(TestWebProduct.accountPath, {}, "sam@example.org");
  return { bench, chatGpt, claude };
}

test("Two pages write to one event log: the event log has the lines of the two pages, each line has the product and the user of its page, and no two lines have the same seq", async (t) => {
  // Given the app captures the pages of two test products
  const { bench, chatGpt, claude } = await twoPages(t);

  // When each page sends a prompt
  await chatGpt.post(TestWebProduct.promptPath, {}, "Hello from the first page");
  await claude.post(TestWebProduct.promptPath, {}, "Hello from the second page");

  // Then the event log has the lines of the two pages
  // And each line has the product and the user of its page
  const lines = await bench.log.waitForTypes(["prompt", "prompt"]);
  assert.deepEqual(
    lines.map(({ product, user, text, policy }) => ({ product, user, text, policy })),
    [
      { product: "chatgpt-webapp", user: "alex@example.com", text: "Hello from the first page", policy: { decision: "permit", policyId: AppCaptureBench.policyId } },
      { product: "claude-webapp", user: "sam@example.org", text: "Hello from the second page", policy: { decision: "permit", policyId: AppCaptureBench.policyId } },
    ],
  );
  // And no two lines have the same seq
  const all = await bench.log.lines();
  assert.deepEqual(
    all.map(({ seq }) => seq).toSorted((a, b) => a - b),
    [1, 2],
  );
  assert.deepEqual(bench.errors, []);
});

test("The quit ends each capture, and then closes the event log one time: each reader gets one quit stop, and the event log closes one time, after the last stop", async (t) => {
  // Given the app captures the pages of two test products
  const { bench } = await twoPages(t);

  // When the employee quits the app
  bench.app.quit();
  bench.app.quit();
  await bench.app.waitForEnd();

  // Then each reader gets one quit stop
  assert.deepEqual(bench.readerStops(), [["quit"], ["quit"]]);
  // And the event log closes one time, after the last stop
  assert.deepEqual({ closes: bench.output.closes, stopsAtClose: bench.output.stopsAtClose }, { closes: 1, stopsAtClose: 2 });
  assert.equal(bench.app.ends, 1);
  assert.deepEqual(bench.errors, []);
});
