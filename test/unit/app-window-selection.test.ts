import assert from "node:assert/strict";
import { test } from "node:test";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { WindowPages } from "../../src/lucidio-app/shell/window-pages.ts";
import { FakeProductPages, type FakeProductPage } from "../fixtures/fake-product-pages.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// The selection of an AI product in a window (plan of more AI products, rules
// 4, 5 and 6, tickets T09 and T10). A window has one page for each product
// that the employee selected in it. Each selection saves the product, and a
// window starts with the product that the employee selected last. Here the
// pages, the capture, the state of the app and the window are fakes: see
// FakeProductPages.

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
  const failure = new Error("ERR_CONNECTION_REFUSED");
  parts.nextLoadFailure = failure;
  const { pages } = windowPages(parts);

  await pages.select("chatgpt-webapp");
  const start = parts.events.length;
  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.errors, [["Lucidio could not open the AI product.", failure]]);
  assert.deepEqual(parts.events.slice(start), ["the window shows chatgpt-webapp", "chatgpt-webapp gets the focus"]);
  assert.equal(parts.pageOf("chatgpt-webapp").loads, 1);
});

// A page that cannot be made does not change the selected product (ticket ER16). The window marks the product in its
// bar, and shows its name as its title, only when it shows the page of the product: "the window shows" in the events.

test("A page that cannot be made does not change the selected product: the selection does not reject, writes one console error, saves no choice, and the window shows the page before again and gives it the focus", async () => {
  const { parts, pages } = windowPages();
  await pages.start();
  const failure = new Error("The page cannot be made.");
  parts.nextPageFailure = failure;
  const start = parts.events.length;

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events.slice(start), ["the window shows chatgpt-webapp", "chatgpt-webapp gets the focus"]);
  assert.deepEqual(parts.errors, [["Lucidio could not open the AI product.", failure]]);
  assert.deepEqual(parts.state.saved, []);
  assert.equal(parts.state.lastProduct, "chatgpt-webapp");
  assert.deepEqual(parts.sessionProducts, [chatGpt.product]);
});

test("A page that cannot be made does not change the selected product: the next selection of the product makes its page, shows it and saves it, as a first selection does", async () => {
  const { parts, pages } = windowPages();
  await pages.start();
  parts.nextPageFailure = new Error("The page cannot be made.");
  await pages.select("claude-webapp");
  const start = parts.events.length;

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events.slice(start), [
    "new page of claude-webapp at http://127.0.0.1:8002/",
    "the window shows claude-webapp",
    "claude-webapp gets the focus",
    "the capture opens the session of claude-webapp for claude-webapp at http://127.0.0.1:8002/",
    "claude-webapp: the empty page loads",
    "claude-webapp: the capture starts",
    "claude-webapp: the AI product loads",
  ]);
  assert.deepEqual(parts.state.saved, ["claude-webapp"]);
  assert.equal(parts.errors.length, 1);
});

test("A page that cannot be made does not change the selected product: when the window cannot attach the new page, ChatGPT gets the focus back, no choice is saved, and the next selection loads Claude once", async () => {
  const { parts, pages } = windowPages();
  await pages.start();
  const failure = new Error("The view of the page cannot be attached.");
  parts.attachFailures.push(failure);
  const start = parts.events.length;

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events.slice(start), [
    "new page of claude-webapp at http://127.0.0.1:8002/",
    "the window shows chatgpt-webapp",
    "chatgpt-webapp gets the focus",
  ]);
  assert.deepEqual(parts.errors, [["Lucidio could not open the AI product.", failure]]);
  assert.deepEqual(parts.state.saved, []);
  assert.deepEqual(parts.sessionProducts, [chatGpt.product]);

  const retry = parts.events.length;
  await pages.select("claude-webapp");

  assert.deepEqual(parts.events.slice(retry), [
    "new page of claude-webapp at http://127.0.0.1:8002/",
    "the window shows claude-webapp",
    "claude-webapp gets the focus",
    "the capture opens the session of claude-webapp for claude-webapp at http://127.0.0.1:8002/",
    "claude-webapp: the empty page loads",
    "claude-webapp: the capture starts",
    "claude-webapp: the AI product loads",
  ]);
  // The page that the window could not attach never loads. The page of the next selection loads one time.
  assert.deepEqual(
    parts.pages.filter(({ product }) => product === "claude-webapp").map(({ loads }) => loads),
    [0, 1],
  );
  assert.deepEqual(parts.state.saved, ["claude-webapp"]);
  assert.deepEqual(parts.sessionProducts, [chatGpt.product, claude.product]);
  assert.equal(parts.errors.length, 1);
});

test("A page that cannot be made does not change the selected product: while the window cannot attach a new page, each selection does not reject, and the window keeps ChatGPT", async () => {
  const { parts, pages } = windowPages();
  await pages.start();
  const failures = [new Error("The view of the page cannot be attached."), new Error("The view of the page still cannot be attached.")];
  parts.attachFailures.push(...failures);
  const start = parts.events.length;

  await pages.select("claude-webapp");
  await pages.select("claude-webapp");

  const failedSelection = ["new page of claude-webapp at http://127.0.0.1:8002/", "the window shows chatgpt-webapp", "chatgpt-webapp gets the focus"];
  assert.deepEqual(parts.events.slice(start), [...failedSelection, ...failedSelection]);
  assert.deepEqual(
    parts.errors,
    failures.map((failure) => ["Lucidio could not open the AI product.", failure]),
  );
  assert.deepEqual(parts.state.saved, []);
  assert.deepEqual(parts.sessionProducts, [chatGpt.product]);
});

test("A page that cannot be made does not change the selected product: with no page before, the selection only writes one console error", async () => {
  const { parts, pages } = windowPages();
  const failure = new Error("The page cannot be made.");
  parts.nextPageFailure = failure;

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events, []);
  assert.deepEqual(parts.errors, [["Lucidio could not open the AI product.", failure]]);
  assert.deepEqual(parts.state.saved, []);
});

// The console shows no private data of an error (ticket ER24). The pages give the product of the page that failed to the
// console of the app. The console line has the operation, the product and a safe cause: see ErrorConsole.

test("The console shows no private data of an error: a page whose AI product does not load, and a page that cannot be made, give the product to the console, and the line has no part of the address", async () => {
  const { parts, pages } = windowPages();
  parts.nextLoadFailure = PrivateAddressError.load();
  await pages.start();
  parts.nextPageFailure = PrivateAddressError.plain();

  await pages.select("claude-webapp");

  assert.deepEqual(parts.consoleLines, [
    "Lucidio could not open the AI product. product=chatgpt-webapp name=Error code=ERR_NAME_NOT_RESOLVED errno=-105",
    "Lucidio could not open the AI product. product=claude-webapp name=Error",
  ]);
  PrivateAddressError.assertNoPart(parts.consoleLines);
});

test("The console shows no private data of an error: a load error whose name, reason and code are parts of the address, such as a conversation ID or a bare query value, gives none of them to the console", async () => {
  const { parts, pages } = windowPages();
  parts.nextLoadFailure = Object.assign(PrivateAddressError.load(), { name: "fake-thread", reason: "fake-secret", code: "fake-part" });

  await pages.start();

  assert.deepEqual(parts.consoleLines, ["Lucidio could not open the AI product. product=chatgpt-webapp errno=-105"]);
  PrivateAddressError.assertNoPart(parts.consoleLines);
});

test("A page that cannot be made does not change the selected product: when the page of the first product cannot be made, the start of the window throws, shows nothing and writes no console error, so that the windows of the app can remove the window", () => {
  const { parts, pages } = windowPages();
  const failure = new Error("The page cannot be made.");
  parts.nextPageFailure = failure;

  assert.throws(() => pages.start(), failure);

  assert.deepEqual(parts.events, []);
  assert.deepEqual(parts.errors, []);
  assert.deepEqual(parts.state.saved, []);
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

test("when the window starts to close, or the shutdown of the app starts, while the capture of a new page starts, the page does not load the AI product, keeps its capture, and the selection writes no console error", async () => {
  const parts = new FakeProductPages();
  const release = parts.holdCaptureStart();
  const { pages } = windowPages(parts);

  const selection = pages.select("claude-webapp");
  // The quit of the app, the start of a new version, or the close of the window (ticket ER15).
  parts.closing = true;
  release();
  await selection;

  assert.deepEqual(parts.events.slice(3), [
    "the capture opens the session of claude-webapp for claude-webapp at http://127.0.0.1:8002/",
    "claude-webapp: the empty page loads",
    "claude-webapp: the capture starts",
  ]);
  assert.equal(parts.pageOf("claude-webapp").isClosed, false);
  assert.deepEqual(parts.errors, []);
});

test("with no capture, when the window starts to close while the empty page loads, the page does not load the AI product, and the selection writes no console error", async () => {
  const { parts, pages } = windowPages(new FakeProductPages({ capture: false }));

  const selection = pages.select("claude-webapp");
  parts.closing = true;
  await selection;

  assert.deepEqual(parts.events.slice(3), ["claude-webapp: the empty page loads"]);
  assert.deepEqual(parts.errors, []);
});

test("a selection of a product that the app does not offer changes nothing, and does not save the product", async () => {
  const { parts, pages } = windowPages(new FakeProductPages(), [chatGpt]);

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events, []);
  assert.deepEqual(parts.errors, []);
  assert.deepEqual(parts.state.saved, []);
});

test("each selection saves the product, also a selection of the product that the window shows: the next start and each new window show it", async () => {
  const { parts, pages } = windowPages();

  await pages.select("claude-webapp");
  await pages.select("chatgpt-webapp");
  await pages.select("chatgpt-webapp");

  assert.deepEqual(parts.state.saved, ["claude-webapp", "chatgpt-webapp", "chatgpt-webapp"]);
  assert.equal(parts.state.lastProduct, "chatgpt-webapp");
});

test("a window starts with the product that the employee selected last, and makes only the page of that product", async () => {
  const parts = new FakeProductPages();
  parts.state.lastProduct = "claude-webapp";
  const { pages } = windowPages(parts);

  assert.equal(pages.first, "claude-webapp");
  await pages.start();

  assert.deepEqual(parts.events, [
    "new page of claude-webapp at http://127.0.0.1:8002/",
    "the window shows claude-webapp",
    "claude-webapp gets the focus",
    "the capture opens the session of claude-webapp for claude-webapp at http://127.0.0.1:8002/",
    "claude-webapp: the empty page loads",
    "claude-webapp: the capture starts",
    "claude-webapp: the AI product loads",
  ]);
  // ChatGPT gets no page, so it gets no request (rule 5).
  assert.deepEqual(
    parts.pages.map(({ product }) => product),
    ["claude-webapp"],
  );
  assert.deepEqual(parts.sessionProducts, [claude.product]);
});

test("pinning changes the next window's shortcuts and keeps the last product selected in another window", async () => {
  const { parts, pages: first } = windowPages();
  const { pages: second } = windowPages(parts);
  await first.start();
  await second.select("claude-webapp");
  const beforePin = parts.events.length;

  first.setSwitcherPinned(true);

  const { pages: third } = windowPages(parts);
  assert.equal(third.first, "claude-webapp");
  assert.equal(third.initiallyPinned, true);
  assert.equal(second.initiallyPinned, false);
  assert.deepEqual(parts.state.pinChanges, [true]);
  assert.deepEqual(parts.state.saved, ["claude-webapp"]);
  assert.deepEqual(parts.events.slice(beforePin), []);
});

test("the start of a window does not save the product: the employee did not select it", async () => {
  const { parts, pages } = windowPages();

  await pages.start();

  assert.deepEqual(parts.state.saved, []);
});

test("when the app cannot save the product, the selection still shows and loads the page, and writes a console error", async () => {
  const parts = new FakeProductPages();
  parts.state.failure = new Error("ENOSPC: no space left on device");
  const { pages } = windowPages(parts);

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
  assert.deepEqual(parts.errors, [["app-state", { reason: "save-failed" }]]);
  // The state keeps the product in memory, so a new window still shows it.
  assert.equal(parts.state.lastProduct, "claude-webapp");
});

test("a failed pin save keeps the choice for new windows and reports only the reason", () => {
  const { parts, pages } = windowPages();
  parts.state.failure = new Error("EACCES: /private/app-state.json");

  pages.setSwitcherPinned(true);

  assert.equal(windowPages(parts).pages.initiallyPinned, true);
  assert.deepEqual(parts.errors, [["app-state", { reason: "save-failed" }]]);
});

/** The path of a new state file in a data folder, as a file error can give it. */
const newStatePath = "/Users/employee/Library/Application Support/Lucidio/app-state.json.new";

test("a failed save gives the system error code, and no part of the message or the path of the error", async () => {
  const parts = new FakeProductPages();
  parts.state.failure = Object.assign(new Error(`ENOSPC: no space left on device, open '${newStatePath}'`), {
    code: "ENOSPC", errno: -28, syscall: "open", path: newStatePath,
  });
  const { pages } = windowPages(parts);

  await pages.select("claude-webapp");
  pages.setSwitcherPinned(true);

  // The save of the product and the save of the pin give the same diagnostic.
  const failure = ["app-state", { reason: "save-failed", code: "ENOSPC" }];
  assert.deepEqual(parts.errors, [failure, failure]);
  const text = JSON.stringify(parts.errors);
  assert.ok(!text.includes("employee") && !text.includes("no space"), "The diagnostic has a part of the path or the message.");
});

test("a failed save gives only the reason when the error has no code of the system error form", () => {
  const { parts, pages } = windowPages();
  const errors = [
    new Error(`EACCES: permission denied, open '${newStatePath}'`),
    // The code of Node when the new file is a folder, as in the acceptance test.
    Object.assign(new Error(`Path is a directory: rm returned EISDIR (is a directory) ${newStatePath}`), { code: "ERR_FS_EISDIR" }),
    Object.assign(new Error("No space"), { code: `ENOSPC ${newStatePath}` }),
    Object.assign(new Error("No space"), { code: 28 }),
  ];

  for (const error of errors) {
    parts.state.failure = error;
    pages.setSwitcherPinned(true);
  }

  assert.deepEqual(parts.errors, errors.map(() => ["app-state", { reason: "save-failed" }]));
});

test("when the app cannot save the product, a later selection only shows the page, and writes a console error again", async () => {
  const parts = new FakeProductPages();
  parts.state.failure = new Error("EACCES: permission denied");
  const { pages } = windowPages(parts);
  await pages.select("claude-webapp");
  const start = parts.events.length;

  await pages.select("claude-webapp");

  assert.deepEqual(parts.events.slice(start), ["the window shows claude-webapp", "claude-webapp gets the focus"]);
  assert.equal(parts.errors.length, 2);
});

// A closed window stops only its own capture (plan of more AI products, rule 9, ticket T13). The window ends the
// capture of its pages before it closes them.

test("the end of the capture of a window asks the capture of the app to end the session of each page of the window", async () => {
  const { parts, pages } = windowPages();
  await pages.start();
  await pages.select("claude-webapp");
  const start = parts.events.length;

  await pages.endCapture();

  assert.deepEqual(parts.events.slice(start), ["the capture ends the sessions of chatgpt-webapp and claude-webapp"]);
});

test("with no capture, the end of the capture of a window gives nothing to wait for", async () => {
  const { pages } = windowPages(new FakeProductPages({ capture: false }));
  await pages.start();

  assert.equal(pages.endCapture(), undefined);
});
