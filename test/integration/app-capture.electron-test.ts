import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { AppCaptureBench } from "../fixtures/app-capture-bench.ts";
import { Poll } from "../fixtures/poll.ts";
import type { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { ServerAnswer } from "../fixtures/signed-in-requests-harness.ts";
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

/**
 * Checks the end of a quit of the app with two sessions: each reader got one quit stop, the event log closed one
 * time, after the last stop, and the app ended one time, with no console error.
 */
function assertQuitOfTwoSessions(bench: AppCaptureBench): void {
  assert.deepEqual(
    { stops: bench.readerStops(), closes: bench.output.closes, stopsAtClose: bench.output.stopsAtClose, ends: bench.app.ends, errors: bench.errors },
    { stops: [["quit"], ["quit"]], closes: 1, stopsAtClose: 2, ends: 1, errors: [] },
  );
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
  // And the event log closes one time, after the last stop
  assertQuitOfTwoSessions(bench);
});

// The selection of a product (plan of more AI products, rules 5 and 6, ticket
// T09). A window makes the page of a product at the first selection of the
// product. The capture of the app makes its session then.

/** ChatGPT and Claude as test products, with ChatGPT first. */
function twoProducts(): [TestWebProduct, TestWebProduct] {
  return [new TestWebProduct("chatgpt-webapp", "Test ChatGPT", "https://chatgpt.test.example/"), new TestWebProduct("claude-webapp", "Test Claude", "https://claude.test.example/")];
}

test("A session that starts after the start of the app writes to the same event log: the page of a product that the employee selects later writes its lines after the lines of the first page, with the next seq", async (t) => {
  // Given a window that shows the page of the first product at its start, and the page wrote a line
  const bench = AppCaptureBench.open(t);
  const window = await bench.window(twoProducts());
  await window.post("chatgpt-webapp", TestWebProduct.promptPath, "Hello from the first page");
  await bench.log.waitForTypes(["prompt"]);
  // And the second product has no page yet, and got no request
  assert.deepEqual(window.site("claude-webapp").received, []);

  // When the employee selects the second product
  await window.select("claude-webapp");
  // And its page sends a prompt
  await window.post("claude-webapp", TestWebProduct.promptPath, "Hello from the second page");

  // Then the event log has the lines of the two pages, and the line of the second page has the next seq
  const lines = await bench.log.waitForTypes(["prompt", "prompt"]);
  assert.deepEqual(
    lines.map(({ product, text, seq }) => ({ product, text, seq })),
    [
      { product: "chatgpt-webapp", text: "Hello from the first page", seq: 1 },
      { product: "claude-webapp", text: "Hello from the second page", seq: 2 },
    ],
  );
  assert.deepEqual(bench.errors, []);
});

test("A page that is not visible still gives the events of its answer to its reader", async (t) => {
  // Given a window that shows the page of the first product
  const bench = AppCaptureBench.open(t);
  const products = twoProducts();
  const window = await bench.window(products);
  // And the first product started to answer on its page
  const rest = Promise.withResolvers<string>();
  window.site("chatgpt-webapp").answer(TestWebProduct.answerPath, ServerAnswer.stream("data: Once upon\n\n", rest.promise));
  const answered = window.post("chatgpt-webapp", TestWebProduct.answerPath, "Write a story");
  const [reader] = products[0].readers;
  assert.ok(reader, "The page of the first product has no reader.");
  await Poll.until("first part of the answer", () => (reader.answerEvents.some(({ kind }) => kind === "data") ? true : undefined));

  // When the employee selects the second product
  await window.select("claude-webapp");
  // And the first product sends the rest of the answer
  assert.equal(window.page("chatgpt-webapp").view.getVisible(), false);
  rest.resolve("data:  a time.\n\n");
  await answered;

  // Then the reader of the first page gets each event of the answer
  await Poll.until("end of the answer", () => (reader.answerEvents.some(({ kind }) => kind === "finished") ? true : undefined));
  const data = reader.answerEvents.flatMap((event) => (event.kind === "data" ? [event.data] : []));
  assert.equal(data.join(""), "data: Once upon\n\ndata:  a time.\n\n");
  assert.deepEqual(
    reader.answerEvents.map(({ kind }) => kind).filter((kind) => kind !== "data"),
    ["response", "finished"],
  );
  assert.equal(window.page("chatgpt-webapp").view.getVisible(), false);
  assert.deepEqual(reader.stops, []);
  assert.deepEqual(bench.errors, []);
});

// More than one window (plan of more AI products, M8, ticket T12). Two windows can show the same product. Each page has
// its own session of the capture: its own tap on its own debugger, and its own reader.

test("Two pages of the same product have two sessions: a prompt on one page gives its lines one time", async (t) => {
  // Given two windows of the app that show the same product
  const bench = AppCaptureBench.open(t);
  const products = twoProducts();
  const first = await bench.window(products);
  const second = await first.openNewWindow();
  assert.deepEqual([first.shownProducts(), second.shownProducts()], [["chatgpt-webapp"], ["chatgpt-webapp"]]);

  // When the page of the second window sends a prompt
  await second.post("chatgpt-webapp", TestWebProduct.promptPath, "Hello from the second window");
  // And then the page of the first window sends a prompt
  await bench.log.waitForTypes(["prompt"]);
  await first.post("chatgpt-webapp", TestWebProduct.promptPath, "Hello from the first window");

  // Then the event log has the line of each prompt one time. The session of each page reads the events of its page in
  // their order: thus a line of the first page for the prompt of the second page comes before its own line.
  await bench.log.waitForLines("prompt line of the first window", [(line) => line.text === "Hello from the first window"]);
  assert.deepEqual(
    (await bench.log.lines()).map(({ type, product, text }) => ({ type, product, text })),
    [
      { type: "prompt", product: "chatgpt-webapp", text: "Hello from the second window" },
      { type: "prompt", product: "chatgpt-webapp", text: "Hello from the first window" },
    ],
  );
  // And the product has two readers: one for the session of each page
  assert.equal(products[0].readers.length, 2);
  assert.deepEqual(bench.errors, []);
});

// A closed window (plan of more AI products, rule 9, ticket T13). When the employee closes a window, the sessions of
// its pages end, and their readers write the lines that they hold. The event log stays open, and the app still
// records the other windows. At a quit, the capture of the app ends each session first: then no window stops its
// close, because in Electron a window that stops its close also stops the quit of the app.

test("A window that closes while its page gets an answer ends only its own capture: the response line that is not complete is in the event log before the quit, and the app still records the other window", async (t) => {
  // Given two windows of the app that show the same product
  const bench = AppCaptureBench.open(t);
  const products = twoProducts();
  const first = await bench.window(products);
  const second = await first.openNewWindow();
  // And the product started to answer on the page of the first window
  const rest = Promise.withResolvers<string>();
  t.after(() => rest.resolve(""));
  first.site("chatgpt-webapp").answer(TestWebProduct.answerPath, ServerAnswer.stream("Once upon a time", rest.promise));
  // The page closes before the end of the answer: its request does not end.
  void first.post("chatgpt-webapp", TestWebProduct.answerPath, "Write a long story").catch(() => undefined);
  const [firstReader] = products[0].readers;
  assert.ok(firstReader, "The page of the first window has no reader.");
  await Poll.until("first part of the answer", () => (firstReader.answerEvents.some(({ kind }) => kind === "data") ? true : undefined));

  // When the employee closes the first window
  await first.close();

  // Then the event log has the response line that is not complete, before the quit
  const [response] = await bench.log.waitForTypes(["response"]);
  assert.deepEqual({ text: response?.["text"], complete: response?.["complete"] }, { text: "Once upon a time", complete: false });
  assert.deepEqual(bench.readerStops(), [["quit"], []]);
  assert.deepEqual({ closes: bench.output.closes, held: bench.app.held, ends: bench.app.ends }, { closes: 0, held: 0, ends: 0 });
  // And the app still records the page of the second window
  await second.post("chatgpt-webapp", TestWebProduct.promptPath, "Hello from the second window");
  await bench.log.waitForLines("prompt line of the second window", [(line) => line.text === "Hello from the second window"]);
  assert.deepEqual(
    (await bench.log.lines()).map(({ type, text }) => ({ type, text })),
    [
      { type: "response", text: "Once upon a time" },
      { type: "prompt", text: "Hello from the second window" },
    ],
  );
  assert.deepEqual(bench.readerStops(), [["quit"], []]);
  assert.deepEqual(bench.errors, []);
});

test("A quit with two windows open ends the app: each session ends one time, the event log closes one time, and then no window stops its close", async (t) => {
  // Given two windows of the app that show the same product
  const bench = AppCaptureBench.open(t);
  const products = twoProducts();
  const first = await bench.window(products);
  const second = await first.openNewWindow();

  // When the employee quits the app
  bench.app.quit();
  await bench.app.waitForEnd();
  // And Electron then closes each window, as it does after the quit of the app
  const stopped = [first.requestClose(), second.requestClose()];
  await Promise.all([first.close(), second.close()]);

  // Then no window stopped its close, and the pages of each window closed
  assert.deepEqual(stopped, [false, false]);
  assert.ok(first.pagesClosed() && second.pagesClosed(), "A page of a window did not close.");
  // And the app ended, each session ended one time, and the event log closed one time, after the last stop
  assertQuitOfTwoSessions(bench);
});
