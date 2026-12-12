import assert from "node:assert/strict";
import { test } from "node:test";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { WindowPages } from "../../src/lucidio-app/shell/window-pages.ts";
import { FakeProductPages, type FakeProductPage } from "../fixtures/fake-product-pages.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// The selection of an AI product in a window (plan of more AI products, rules
// 4, 5 and 6, ticket T09). A window has one page for each product that the
// employee selected in it. Here the pages, the capture and the window are
// fakes: see FakeProductPages.

const chatGpt: OfferedProduct = {
  product: new TestWebProduct("chatgpt-webapp", "Test ChatGPT", "https://chatgpt.test.example/"),
  address: new URL("http://127.0.0.1:8001/"),
};
const claude: OfferedProduct = {
  product: new TestWebProduct("claude-webapp", "Test Claude", "https://claude.test.example/"),
  address: new URL("http://127.0.0.1:8002/"),
};

/** The pages of a window of an app that offers ChatGPT and Claude, or the products of `offered`. */
function windowPages(parts = new FakeProductPages(), offered: readonly OfferedProduct[] = [chatGpt, claude]) {
  return { parts, pages: new WindowPages<FakeProductPage>(offered, parts, parts) };
}

test("the first selection of a product makes its page, opens its session, and then loads the page: the capture starts on the empty page, before the AI product loads", async () => {
  const { parts, pages } = windowPages();

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events, [
    "new page of claude-webapp at http://127.0.0.1:8002/",
    "the window shows claude-webapp",
    "claude-webapp gets the focus",
    "the capture opens the session of claude-webapp for claude-webapp at http://127.0.0.1:8002/",
    "claude-webapp: the empty page loads",
    "claude-webapp: the capture starts",
    "claude-webapp: the AI product loads",
  ]);
  // The session reads the traffic with the reader of the product.
  assert.deepEqual(parts.sessionProducts, [claude.product]);
  assert.deepEqual(parts.errors, []);
});

test("a later selection of a product only shows its page and gives it the focus: the page keeps its document, its sign-in and its capture", async () => {
  const { parts, pages } = windowPages();
  await pages.select("chatgpt-webapp");
  await pages.select("claude-webapp");
  const start = parts.events.length;

  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.events.slice(start), ["the window shows chatgpt-webapp", "chatgpt-webapp gets the focus"]);
  assert.deepEqual(
    parts.pages.map(({ product, loads }) => ({ product, loads })),
    [
      { product: "chatgpt-webapp", loads: 1 },
      { product: "claude-webapp", loads: 1 },
    ],
  );
  assert.deepEqual(parts.sessionProducts, [chatGpt.product, claude.product]);
});

test("a selection of the product that the window shows does not load its page again", async () => {
  const { parts, pages } = windowPages();
  await pages.select("chatgpt-webapp");
  const start = parts.events.length;

  // The bar gives a selection for each click, also for a click on the product that the window shows.
  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.events.slice(start), ["the window shows chatgpt-webapp", "chatgpt-webapp gets the focus"]);
  assert.equal(parts.pageOf("chatgpt-webapp").loads, 1);
  assert.equal(parts.sessionProducts.length, 1);
});

test("a selection while the page of the product still loads does not make a second page and does not load the page again, and it resolves when the load ends", async () => {
  const { parts, pages } = windowPages();
  const first = pages.select("claude-webapp");
  // The page exists now, and its load waits.
  const release = parts.pageOf("claude-webapp").holdLoad();
  const start = parts.events.length;

  let ended = false;
  const second = pages.select("claude-webapp").then(() => {
    ended = true;
  });
  await Promise.resolve();

  assert.deepEqual(parts.events.slice(start), ["the window shows claude-webapp", "claude-webapp gets the focus"]);
  assert.equal(ended, false);
  release();
  await Promise.all([first, second]);
  assert.equal(parts.events.at(-1), "claude-webapp: the AI product loads");
  assert.equal(parts.pages.length, 1);
  assert.equal(parts.pageOf("claude-webapp").loads, 1);
  assert.equal(parts.sessionProducts.length, 1);
});

test("a window has a page only for each product that the employee selected in it: another product has no page and no session", async () => {
  const { parts, pages } = windowPages();

  await pages.select("chatgpt-webapp");

  assert.deepEqual(
    parts.pages.map(({ product }) => product),
    ["chatgpt-webapp"],
  );
  assert.deepEqual(parts.sessionProducts, [chatGpt.product]);
});

test("with no capture, the first selection loads the page with no capture", async () => {
  const { parts, pages } = windowPages(new FakeProductPages({ capture: false }));

  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.events, [
    "new page of chatgpt-webapp at http://127.0.0.1:8001/",
    "the window shows chatgpt-webapp",
    "chatgpt-webapp gets the focus",
    "chatgpt-webapp: the empty page loads",
    "chatgpt-webapp: the AI product loads",
  ]);
});

test("when the capture cannot open the session of a page, the page loads with no capture", async () => {
  const parts = new FakeProductPages();
  parts.refuseSessions = true;
  const { pages } = windowPages(parts);

  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.events.slice(-3), [
    "the capture opens the session of chatgpt-webapp for chatgpt-webapp at http://127.0.0.1:8001/",
    "chatgpt-webapp: the empty page loads",
    "chatgpt-webapp: the AI product loads",
  ]);
});

test("when the AI product does not load, the selection writes a console error and does not reject, and a later selection only shows the page", async () => {
  const parts = new FakeProductPages();
  parts.nextLoadFailure = new Error("ERR_CONNECTION_REFUSED");
  const { pages } = windowPages(parts);

  await pages.select("chatgpt-webapp");
  const start = parts.events.length;
  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.errors, ["Lucidio could not open the AI product. ERR_CONNECTION_REFUSED"]);
  assert.deepEqual(parts.events.slice(start), ["the window shows chatgpt-webapp", "chatgpt-webapp gets the focus"]);
  assert.equal(parts.pageOf("chatgpt-webapp").loads, 1);
});

test("when the page closes before the AI product loads, the selection writes no console error: the page did not fail, it closed", async () => {
  const parts = new FakeProductPages();
  parts.nextLoadFailure = new Error("ERR_FAILED");
  const { pages } = windowPages(parts);

  const selection = pages.select("chatgpt-webapp");
  parts.pageOf("chatgpt-webapp").isClosed = true;
  await selection;

  assert.deepEqual(parts.errors, []);
});

test("a selection of a product that the app does not offer changes nothing", async () => {
  const { parts, pages } = windowPages(new FakeProductPages(), [chatGpt]);

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events, []);
  assert.deepEqual(parts.errors, []);
});
