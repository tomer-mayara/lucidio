import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { ProductBarHarness } from "../fixtures/product-bar-harness.ts";
import { StartupWithPages } from "../fixtures/startup-with-pages.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// No page opens after the quit starts (ticket ER15). The first quit waits until the capture of each page writes the
// lines that it holds. While it waits, the windows are out of view, and no command opens or changes a page: not New
// Window, not a product shortcut of the menu, and not a selection in the product bar. The start of a new version
// waits in the same way. Here the browser holds a command that the capture of an open page waits for at its end.

/** The app with ChatGPT and Claude, in this order, as a development build offers them. It shows ChatGPT. */
async function openApp(t: TestContext): Promise<StartupWithPages> {
  const app = await StartupWithPages.open(t, [
    new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.test.example/"),
    new TestWebProduct("claude-webapp", "Claude", "https://claude.test.example/"),
  ]);
  // The bar shows a link for each product, so that the employee can select Claude in one click.
  await ProductBarHarness.pinIn(app.bar());
  return app;
}

/** The employee tries each command that opens or changes a page: New Window, the shortcut of Claude, and Claude in the bar. */
async function tryCommands(app: StartupWithPages): Promise<void> {
  app.startup.newWindow();
  app.startup.selectInMenu("Claude");
  await ProductBarHarness.clickShortcutIn(app.bar(), "Claude");
}

/** Checks that no page opened after the start of the quit, and that the capture of the open page wrote its last line. */
function assertNoNewPage(app: StartupWithPages, requestsAtStart: number): void {
  assert.deepEqual(
    { windows: app.startup.windows.length, pages: app.pageProducts(), visible: app.visibleWindows(), requests: app.requests() - requestsAtStart },
    { windows: 1, pages: [["chatgpt-webapp"]], visible: 0, requests: 0 },
  );
  assert.deepEqual(app.state.saved, [], "A command after the start of the quit saved a product.");
  const [chatGpt] = app.products;
  assert.deepEqual(chatGpt.readers.map(({ stops }) => stops), [["quit"]]);
  assert.deepEqual(
    app.sink.records.map((record) => (record.type === "response" ? { type: record.type, text: record.text, complete: record.complete } : record)),
    [{ type: "response", text: "Once upon a time", complete: false }],
  );
  assert.equal(app.closes, 1);
  assert.deepEqual(app.startup.diagnostics, []);
}

test("No page opens after the quit starts: at a quit, New Window, a product shortcut and a selection in the bar open no page, no window shows again, and the app quits one time", async (t) => {
  // Given the app shows ChatGPT, and the capture of its page waits for a command of the browser
  const app = await openApp(t);
  const release = await app.holdAnswer();
  const requestsAtStart = app.requests();

  // When the employee quits the app
  app.startup.app.quit();
  // And the employee tries each command while the quit waits
  await tryCommands(app);
  assert.equal(app.startup.app.ended, false, "The quit did not wait for the command of the browser.");
  release();
  await app.startup.app.waitForEnd();

  // Then no page opened, no window showed again, and the app quit one time
  assertNoNewPage(app, requestsAtStart);
  assert.deepEqual({ held: app.startup.app.held, ends: app.startup.app.ends }, { held: 1, ends: 1 });
});

test("No page opens after the quit starts: at the start of a new version, New Window, a product shortcut and a selection in the bar open no page, no window shows again, and the app starts the new version one time", async (t) => {
  // Given the app shows ChatGPT, and the capture of its page waits for a command of the browser
  const app = await openApp(t);
  const release = await app.holdAnswer();
  const requestsAtStart = app.requests();

  // When IT installed a new version, and the app starts it
  const restart = app.startup.startNewVersion();
  // And the employee tries each command while the start waits
  await tryCommands(app);
  assert.deepEqual(app.startup.app.restartSteps, [], "The start of the new version did not wait for the command of the browser.");
  release();
  await restart;

  // Then no page opened, no window showed again, and the app started the new version one time, with no quit
  assertNoNewPage(app, requestsAtStart);
  assert.deepEqual(
    { steps: app.startup.app.restartSteps, held: app.startup.app.held, ends: app.startup.app.ends },
    { steps: ["release lock", "relaunch []", "exit 0"], held: 0, ends: 0 },
  );
});

test("No page opens after the quit starts: a page whose load started before the quit does not load its AI product after the quit, keeps its capture until the quit ends it, and the app quits one time", async (t) => {
  // Given the app shows ChatGPT
  const app = await openApp(t);
  // And the employee selected Claude, and the browser holds the start of the capture of its new page, on the empty page
  const releaseStart = app.holdNextCaptureStart();
  const selection = app.select("claude-webapp");
  await app.sent("claude-webapp", "Network.enable");
  // And the capture of the page of ChatGPT waits for a command of the browser
  const releaseAnswer = await app.holdAnswer();
  const requestsAtStart = app.requests();

  // When the employee quits the app
  app.startup.app.quit();
  // And the capture of the page of Claude starts while the quit waits
  releaseStart();
  await selection;
  assert.equal(app.startup.app.ended, false, "The quit did not wait for the command of the browser.");
  releaseAnswer();
  await app.startup.app.waitForEnd();

  // Then the page of Claude did not load the AI product, and it stayed open until the quit ended its capture
  assert.deepEqual(
    { pages: app.pageProducts(), visible: app.visibleWindows(), requests: app.requests() - requestsAtStart },
    { pages: [["chatgpt-webapp", "claude-webapp"]], visible: 0, requests: 0 },
  );
  assert.deepEqual(
    app.products.map(({ readers }) => readers.map(({ stops }) => stops)),
    [[["quit"]], [["quit"]]],
  );
  // And the selection before the quit saved Claude, and the app quit one time with no error
  assert.deepEqual(app.state.saved, ["claude-webapp"]);
  assert.deepEqual({ held: app.startup.app.held, ends: app.startup.app.ends, closes: app.closes }, { held: 1, ends: 1, closes: 1 });
  assert.deepEqual(app.startup.diagnostics, []);
});
