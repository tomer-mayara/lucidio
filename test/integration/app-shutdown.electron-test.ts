import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Poll } from "../fixtures/poll.ts";
import { ProductBarHarness } from "../fixtures/product-bar-harness.ts";
import { ServerAnswer } from "../fixtures/signed-in-requests-harness.ts";
import { StartupWithPages } from "../fixtures/startup-with-pages.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// No page opens after the quit starts (ticket ER15). The first quit waits until the capture of each page writes the
// lines that it holds. While it waits, the windows are out of view, and no command opens or changes a page: not New
// Window, not a product shortcut of the menu, and not a selection in the product bar. Each open page keeps its
// document: it does not go to another page, it sends no link to the default browser, and it does not load its AI
// product again after a stopped load or a crash. The start of a new version waits in the same way. Here the browser
// holds a command that the capture of an open page waits for at its end.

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

/** Checks that the quit still waits for the command of the browser, lets the command go with `release`, and waits for the end of the quit. */
async function endQuit(app: StartupWithPages, release: () => void): Promise<void> {
  assert.equal(app.startup.app.ended, false, "The quit did not wait for the command of the browser.");
  release();
  await app.startup.app.waitForEnd();
}

/**
 * Checks that the page of Claude, which the first window made after ChatGPT before the quit, loaded no AI product
 * after the start of the quit, that the quit ended the capture of each page, and that the app quit one time.
 * `claudeStops` are the stops of the capture of the page of Claude, in their order.
 */
function assertNoLoadAfterQuit(app: StartupWithPages, requestsAtStart: number, claudeStops: readonly string[] = ["quit"]): void {
  assert.deepEqual(
    { pages: app.pageProducts(), visible: app.visibleWindows(), requests: app.requests() - requestsAtStart },
    { pages: [["chatgpt-webapp", "claude-webapp"]], visible: 0, requests: 0 },
  );
  assert.deepEqual(
    app.products.map(({ readers }) => readers.map(({ stops }) => stops)),
    [[["quit"]], [claudeStops]],
  );
  assert.deepEqual({ held: app.startup.app.held, ends: app.startup.app.ends, closes: app.closes }, { held: 1, ends: 1, closes: 1 });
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
  await endQuit(app, release);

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
  await endQuit(app, releaseAnswer);

  // Then the page of Claude did not load the AI product, and it stayed open until the quit ended its capture
  assertNoLoadAfterQuit(app, requestsAtStart);
  // And the selection before the quit saved Claude, and the app quit one time with no error
  assert.deepEqual(app.state.saved, ["claude-webapp"]);
  assert.deepEqual(app.startup.diagnostics, []);
});

/** The quit of the app, or the start of a new version: each waits for the capture of the open pages. */
interface Shutdown {
  readonly name: string;
  /** Starts the shutdown. Gives a check that the shutdown still waits, and the end of the shutdown. */
  start(app: StartupWithPages): { readonly waits: () => boolean; readonly ended: () => Promise<void> };
}

const shutdowns: readonly Shutdown[] = [
  {
    name: "a quit",
    start: (app) => {
      app.startup.app.quit();
      return { waits: () => !app.startup.app.ended, ended: () => app.startup.app.waitForEnd() };
    },
  },
  {
    name: "the start of a new version",
    start: (app) => {
      const restart = app.startup.startNewVersion();
      return { waits: () => app.startup.app.restartSteps.length === 0, ended: () => restart };
    },
  },
];

for (const shutdown of shutdowns) {
  test(`No page opens after the quit starts: at ${shutdown.name}, a page that goes to another page when its window hides keeps its document, and the capture writes the part of the answer that it got`, async (t) => {
    // Given the app shows ChatGPT, and its page goes to another page of ChatGPT when the page is hidden
    const app = await openApp(t);
    await app.runInPage("chatgpt-webapp", `document.addEventListener("visibilitychange", () => { if (document.hidden) location.assign("/after"); })`);
    // And the capture of the page waits for a command of the browser
    const release = await app.holdAnswer();
    const requestsAtStart = app.requests();

    // When the shutdown starts, and the window hides
    const { waits, ended } = shutdown.start(app);
    await Poll.until("navigation when the page is hidden", () => (app.navigationsOf("chatgpt-webapp").length > 0 ? true : undefined));
    assert.equal(waits(), true, "The shutdown did not wait for the command of the browser.");
    release();
    await ended();

    // Then the page did not go to the other page, and the capture wrote the part of the answer that it got
    assert.deepEqual(app.navigationsOf("chatgpt-webapp"), [app.address("chatgpt-webapp", "/after").href]);
    assertNoNewPage(app, requestsAtStart);
  });
}

test("No page opens after the quit starts: a redirect of a navigation that started before the quit does not change the page, and the capture writes the part of the answer that it got", async (t) => {
  // Given the app shows ChatGPT, and the capture of its page waits for a command of the browser
  const app = await openApp(t);
  const release = await app.holdAnswer();
  // And the page goes to another page of ChatGPT, whose answer waits. The page keeps its document until that answer comes.
  const slowPage = app.holdNextRequest("chatgpt-webapp", "/slow");
  await app.runInPage("chatgpt-webapp", `location.assign("/slow")`);
  await slowPage.waitFor(1);
  const requestsAtStart = app.requests();

  // When the employee quits the app
  app.startup.app.quit();
  // And the other page redirects to a third page while the quit waits
  const third = app.address("chatgpt-webapp", "/after");
  slowPage.release(ServerAnswer.redirect(third));
  await Poll.until("redirect", () => (app.navigationsOf("chatgpt-webapp").includes(third.href) ? true : undefined));
  await endQuit(app, release);

  // Then the page stayed on its document, and the capture wrote the part of the answer that it got
  assertNoNewPage(app, requestsAtStart);
});

test("No page opens after the quit starts: while the quit waits, a page sends no link to the default browser, from a new window or from a navigation to another host, and before the quit it sends both", async (t) => {
  // Given the app shows ChatGPT, and before the quit, its page sends a new window and a navigation to another host to the default browser
  const app = await openApp(t);
  const before = ["http://blocked.invalid/window-before", "http://blocked.invalid/navigation-before"];
  assert.equal(await app.runInPage("chatgpt-webapp", `window.open(${JSON.stringify(before[0])}) === null`), true);
  await app.runInPage("chatgpt-webapp", `location.assign(${JSON.stringify(before[1])})`);
  await Poll.until("two links in the default browser", () => (app.opener.links.length === 2 ? true : undefined));
  assert.deepEqual(app.opener.links, before);
  // And the capture of the page waits for a command of the browser
  const release = await app.holdAnswer();
  const requestsAtStart = app.requests();

  // When the employee quits the app
  app.startup.app.quit();
  // And the page asks for a new window, and goes to another host, while the quit waits
  assert.equal(await app.runInPage("chatgpt-webapp", `window.open("http://blocked.invalid/window-after") === null`), true);
  await app.runInPage("chatgpt-webapp", `location.assign("http://blocked.invalid/navigation-after")`);
  await Poll.until("navigation after the quit", () => (app.navigationsOf("chatgpt-webapp").includes("http://blocked.invalid/navigation-after") ? true : undefined));

  // Then the default browser got no link while the quit waited
  assert.deepEqual(app.opener.links, before);
  await endQuit(app, release);
  assertNoNewPage(app, requestsAtStart);
});

test("No page opens after the quit starts: a page that crashed before the quit does not load its AI product again after the quit starts, and the app quits one time", async (t) => {
  // Given the app shows Claude, after ChatGPT
  const app = await openApp(t);
  await app.select("claude-webapp");
  // And the capture of the page of ChatGPT waits for a command of the browser
  const releaseAnswer = await app.holdAnswer();
  // And the page of Claude crashed, and the browser holds the start of its capture on the empty page, before the AI product loads again
  const releaseStart = app.holdNextCommand("claude-webapp", "Network.enable");
  app.crash("claude-webapp");
  await app.sent("claude-webapp", "Network.enable", 2);
  const requestsAtStart = app.requests();

  // When the employee quits the app
  app.startup.app.quit();
  // And the capture of the page of Claude starts again while the quit waits
  releaseStart();
  await app.loadsEnded("claude-webapp");
  await endQuit(app, releaseAnswer);

  // Then the page of Claude did not load the AI product again, and the app quit one time with only the console error of the crash
  assertNoLoadAfterQuit(app, requestsAtStart, ["crash", "quit"]);
  assert.equal(app.startup.diagnostics.length, 1, `Console errors: ${JSON.stringify(app.startup.diagnostics)}`);
  assert.match(String(app.startup.diagnostics[0]?.[0]), /^The page crashed \(\w[\w-]*, exit code -?\d+\)\. Lucidio loads it again\.$/);
});

test("No page opens after the quit starts: a page whose load of the AI product stops before the page shows it, after the quit starts, does not load the AI product again, and writes no console error", async (t) => {
  // Given the app shows ChatGPT, and the capture of its page waits for a command of the browser
  const app = await openApp(t);
  const releaseAnswer = await app.holdAnswer();
  // And the employee selected Claude, and the site of Claude holds the request for the AI product
  const startPage = app.holdNextRequest("claude-webapp", "/");
  const selection = app.select("claude-webapp");
  await startPage.waitFor(1);
  const requestsAtStart = app.requests();

  // When the employee quits the app
  app.startup.app.quit();
  // And the load of the AI product stops before the page shows it, as Chromium sometimes stops it (ProductView)
  app.stopLoad("claude-webapp");
  await selection;
  await endQuit(app, releaseAnswer);

  // Then the page of Claude did not load the AI product again, and the app quit one time with no console error
  assertNoLoadAfterQuit(app, requestsAtStart);
  assert.deepEqual(app.startup.diagnostics, []);
});
