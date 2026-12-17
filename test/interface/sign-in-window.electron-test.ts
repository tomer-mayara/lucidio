import assert from "node:assert/strict";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { BrowserWindow, type BrowserWindowConstructorOptions, type WebContents } from "electron";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { FakeMacApps } from "../fixtures/fake-mac-apps.ts";
import { FakePageCaptures } from "../fixtures/fake-page-captures.ts";
import { Poll } from "../fixtures/poll.ts";
import { SelectionWindow } from "../fixtures/selection-window.ts";
import { SignInHost } from "../fixtures/sign-in-host.ts";
import { SignInWindowHarness } from "../fixtures/sign-in-window-harness.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// A sign-in window (plan of more AI products, M12, rule 13, ticket T26). The Google sign-in of Claude asks for a new
// window, and gives its result to the page that opened the window. A test site cannot act as a host of Google. Thus the
// test product here has a second local server as its sign-in host: see SignInHost. The page of the product and its
// sign-in windows are hidden, so that a test shows no window and takes no focus.

/** A host that is not a host of the test product or of its sign-in. */
const otherHost = "blocked.invalid";

/** The options that Electron uses for the next new window of `page`. */
async function nextWindowOptions(page: WebContents): Promise<BrowserWindowConstructorOptions> {
  const [, details] = await once(page, "did-create-window");
  return (details as { options: BrowserWindowConstructorOptions }).options;
}

/** Waits until the Electron window `window` is closed. */
async function waitForClose(window: BrowserWindow): Promise<void> {
  await Poll.until("close of the sign-in window", () => (window.isDestroyed() ? true : undefined));
}

/**
 * Waits until `window` shows the sign-in page of `host`, and loads nothing
 * else: after a navigation that the window stopped. A navigation that the
 * window did not stop shows another address.
 */
async function waitForSignInPage(window: BrowserWindow, host: SignInHost): Promise<void> {
  await Poll.until("sign-in page in the sign-in window", () => (SignInHost.shows(window.webContents, host.signInPage) ? true : undefined));
}

test("a page signs in with a sign-in window: the sign-in page gives the result to the page, and closes its window, and the page shows the sign-in", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  assert.equal(await harness.signInState(), "Signed out");
  const signInWindow = await harness.openSignInWindow();

  // The employee signs in. The sign-in host sets the sign-in cookie, and its result page sends the result to the page.
  await new TestSitePage(signInWindow.webContents).runInPage(`document.querySelector('form[action="/sign-in"]').submit()`);

  // The page loads again when it gets the result. The cookie of the sign-in goes with its request.
  await waitForClose(signInWindow);
  await Poll.until("sign-in on the page", async () => ((await harness.signInState().catch(() => undefined)) === "Signed in" ? true : undefined));
  assert.deepEqual(harness.opener.links, []);
  assert.deepEqual(harness.messages, [`Lucidio opened a sign-in window for ${harness.host.url.host}.`]);
});

test("a sign-in window uses the storage of the product, keeps the link to the page that opened it, and has no developer tools and no preload", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const options = nextWindowOptions(harness.page.webContents);

  const signInWindow = await harness.openSignInWindow();

  const contents = signInWindow.webContents;
  assert.equal(contents.session, harness.page.webContents.session);
  assert.equal(contents.opener, harness.page.webContents.mainFrame);
  const { webPreferences } = await options;
  assert.deepEqual({ devTools: webPreferences?.devTools, preload: webPreferences?.preload }, { devTools: false, preload: undefined });
  contents.openDevTools({ mode: "detach" });
  assert.equal(contents.isDevToolsOpened(), false);
});

test("the sign-in page gets no permission, and the page of the product still has its clipboard writing", async (t) => {
  const harness = await SignInWindowHarness.open(t);

  const signInPage = new TestSitePage((await harness.openSignInWindow()).webContents);

  assert.equal(await signInPage.permissionState("clipboard-write"), "denied");
  assert.equal(await signInPage.permissionState("geolocation"), "denied");
  assert.equal(await harness.permissionState("clipboard-write"), "granted");
});

test("a sign-in window opens with the presentation of the app: in the tests it is hidden, and takes no focus", async (t) => {
  const harness = await SignInWindowHarness.open(t);

  const signInWindow = await harness.openSignInWindow();

  assert.deepEqual({ visible: signInWindow.isVisible(), focused: signInWindow.isFocused() }, { visible: false, focused: false });
});

test("a sign-in window of an app in the background shows in the background, and takes no focus", async (t) => {
  const harness = await SignInWindowHarness.open(t, { presentation: "background" });

  const signInWindow = await harness.openSignInWindow();

  assert.deepEqual({ visible: signInWindow.isVisible(), focused: signInWindow.isFocused() }, { visible: true, focused: false });
  if (process.platform === "darwin") {
    assert.deepEqual({ opacity: signInWindow.getOpacity(), shadow: signInWindow.hasShadow() }, { opacity: 0, shadow: false });
  }
});

/**
 * For each feature of `window.open` in the test: the feature that the page
 * asks for, the window option that it sets, and the value of that option in
 * the sign-in window.
 */
const featureCases: readonly (readonly [string, keyof BrowserWindowConstructorOptions, unknown])[] = [
  ["width=480", "width", 480],
  ["height=640", "height", 640],
  ["show=yes", "show", false],
  ["closable=no", "closable", true],
  ["frame=no", "frame", true],
  ["titleBarStyle=hidden", "titleBarStyle", "default"],
  ["transparent=yes", "transparent", false],
  ["opacity=0", "opacity", 1],
  ["hasShadow=no", "hasShadow", true],
  ["skipTaskbar=yes", "skipTaskbar", false],
  ["hiddenInMissionControl=yes", "hiddenInMissionControl", false],
  ["alwaysOnTop=yes", "alwaysOnTop", false],
  ["modal=yes", "modal", false],
  ["focusable=no", "focusable", true],
  ["movable=no", "movable", true],
  ["minimizable=no", "minimizable", true],
];

test("the features of window.open set the size of a sign-in window, but cannot show it, hide it, keep it in front, or stop the employee from closing it", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const options = nextWindowOptions(harness.page.webContents);
  const features = ["popup", ...featureCases.map(([feature]) => feature)].join(",");

  const signInWindow = await harness.openSignInWindow({ features });

  const used = await options;
  assert.deepEqual(
    featureCases.map(([feature, option]) => [feature, used[option]]),
    featureCases.map(([feature, , value]) => [feature, value]),
  );
  assert.equal(signInWindow.isVisible(), false);
});

test("a sign-in window shows only the sign-in hosts: it stops a navigation to an address of the AI product, and the default browser gets no address", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const signInWindow = await harness.openSignInWindow();
  const productAddress = harness.site.page("/?code=one-time-code");
  await harness.site.takeReceivedRequests();

  await new TestSitePage(signInWindow.webContents).startNavigation(productAddress);

  await Poll.until("message for the stopped navigation", () => (harness.messages.length === 2 ? true : undefined));
  await waitForSignInPage(signInWindow, harness.host);
  assert.equal(signInWindow.webContents.getTitle(), SignInHost.signInPageTitle);
  assert.deepEqual(harness.opener.links, []);
  assert.equal(harness.messages[1], `Lucidio blocked a navigation of a sign-in window to ${harness.site.url.host}.`);
  assert.deepEqual((await harness.site.takeReceivedRequests()).filter(({ target }) => target.includes("one-time-code")), []);
});

test("a sign-in window stops a redirect to the AI product, and a navigation and a redirect to a host that is not a sign-in host, and the default browser gets no address", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const signInWindow = await harness.openSignInWindow();
  const signInPage = new TestSitePage(signInWindow.webContents);
  const otherAddress = new URL(`http://${otherHost}/?code=one-time-code`);
  const cases = [
    { address: harness.host.redirectTo(harness.site.page("/?code=one-time-code")), host: harness.site.url.host },
    { address: otherAddress, host: otherHost },
    { address: harness.host.redirectTo(otherAddress), host: otherHost },
  ];

  for (const { address, host } of cases) {
    const count = harness.messages.length;
    await signInPage.startNavigation(address);
    await Poll.until(`message for the stopped navigation to ${address.href}`, () => (harness.messages.length > count ? true : undefined));
    assert.equal(harness.messages.at(-1), `Lucidio blocked a navigation of a sign-in window to ${host}.`);
    await waitForSignInPage(signInWindow, harness.host);
  }

  assert.deepEqual(harness.opener.links, []);
  assert.ok(harness.messages.every((message) => !message.includes("one-time-code")));
});

test("a sign-in window whose first address redirects to the AI product with a code stops the redirect, and the default browser gets no address", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const blocked = `Lucidio blocked a navigation of a sign-in window to ${harness.site.url.host}.`;
  await harness.site.takeReceivedRequests();

  // The page can open the window: its first address is on the sign-in host. The sign-in host answers with a redirect.
  await harness.startSignInWindow(harness.host.redirectTo(harness.site.page("/?code=one-time-code")));

  await Poll.until("message for the stopped redirect", () => (harness.messages.includes(blocked) ? true : undefined));
  assert.deepEqual(harness.messages, [`Lucidio opened a sign-in window for ${harness.host.url.host}.`, blocked]);
  assert.deepEqual(harness.opener.links, []);
  assert.deepEqual((await harness.site.takeReceivedRequests()).filter(({ target }) => target.includes("one-time-code")), []);
});

test("the app refuses each new window that a sign-in window asks for, and the default browser gets its link", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const signInWindow = await harness.openSignInWindow();
  const privacyText = `http://${otherHost}/privacy`;

  const refused = await new TestSitePage(signInWindow.webContents).runInPage(
    `[window.open(${JSON.stringify(privacyText)}), window.open(${JSON.stringify(harness.host.signInPage.href)})].every((each) => each === null)`,
  );

  assert.equal(refused, true);
  await Poll.until("two links in the default browser", () => (harness.opener.links.length === 2 ? true : undefined));
  assert.deepEqual(harness.opener.links, [privacyText, harness.host.signInPage.href]);
  assert.deepEqual(harness.messages.slice(1), [
    `Lucidio refused a new window for ${otherHost}, and sent the link to the default browser.`,
    `Lucidio refused a new window for ${harness.host.url.host}, and sent the link to the default browser.`,
  ]);
});

test("the app attaches no debugger to a sign-in window, also when the page of the product has one", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const pageDebugger = harness.page.webContents.debugger;
  pageDebugger.attach();
  t.after(() => {
    if (pageDebugger.isAttached()) pageDebugger.detach();
  });

  const signInWindow = await harness.openSignInWindow();

  assert.equal(signInWindow.webContents.debugger.isAttached(), false);
});

test("a page with two open sign-in windows closes: the two windows close", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  const first = await harness.openSignInWindow({ name: "first" });
  const second = await harness.openSignInWindow({ name: "second" });

  await harness.page.close();

  assert.deepEqual([first.isDestroyed(), second.isDestroyed()], [true, true]);
});

test("a sign-in window has no product bar even when the parent offers a Mac app", async (t) => {
  const host = await SignInHost.start();
  t.after(() => host.close());
  const product = new TestWebProduct("claude-webapp", "Claude", "https://claude.test.example/");
  product.signInHosts = [host.url.host];
  const parent = await SelectionWindow.open(t, undefined, [product], () => undefined, "hidden", product.id, new FakeMacApps());
  assert.ok(parent.bar());

  const signIn = await SignInHost.openWindowFrom(parent.page(product.id).webContents, host.signInPage);

  assert.equal(signIn.contentView.children.length, 0);
});

/**
 * A hidden window of the app with a page of a test product that has the capture `captures`, and an open sign-in
 * window of that page. The sign-in host, the windows and the servers close when the test ends.
 */
async function windowWithSignIn(t: TestContext, captures: FakePageCaptures<ProductView>): Promise<{ window: SelectionWindow; signInWindow: BrowserWindow }> {
  const host = await SignInHost.start();
  t.after(() => host.close());
  const product = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.test.example/");
  product.signInHosts = [host.url.host];
  const window = await SelectionWindow.open(t, captures, [product], () => undefined, "hidden");
  const signInWindow = await SignInHost.openWindowFrom(window.page("chatgpt-webapp").webContents, host.signInPage);
  t.after(() => {
    if (!signInWindow.isDestroyed()) signInWindow.destroy();
  });
  return { window, signInWindow };
}

test("when the window of a page starts to close, the sign-in windows of its pages close at once, before the capture of the pages ends", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  // Before the hook of the window: the window closes only after the ends of the sessions.
  t.after(() => captures.releaseEnds());
  const { window, signInWindow } = await windowWithSignIn(t, captures);
  captures.holdEnds();

  const stopped = window.requestClose();

  await waitForClose(signInWindow);
  assert.equal(stopped, true);
  assert.deepEqual({ ended: captures.ended(), pagesClosed: window.pagesClosed() }, { ended: [false], pagesClosed: false });
});

test("at the start of the shutdown of the app, the sign-in windows of the pages close at once, and the pages and their capture stay open", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  const { window, signInWindow } = await windowWithSignIn(t, captures);

  // As the first quit, or the start of a new version, does (ticket ER15).
  window.window.hideForQuit();

  await waitForClose(signInWindow);
  // The capture of the app, not the window, ends the capture of the pages at the shutdown.
  assert.deepEqual(
    { closing: window.window.isClosing, ends: captures.ends(), pagesClosed: window.pagesClosed(), destroyed: window.electronWindow().isDestroyed() },
    { closing: true, ends: [0], pagesClosed: false, destroyed: false },
  );
});

test("after the page closes its sign-in windows, it refuses a new sign-in window, and the default browser gets no address", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  await harness.page.closeSignInWindows();

  const refused = await new TestSitePage(harness.page.webContents).runInPage(`window.open(${JSON.stringify(harness.host.signInPage.href)}, "sign-in", "popup") === null`);

  assert.equal(refused, true);
  assert.deepEqual(harness.opener.links, []);
  assert.deepEqual(harness.messages, [`Lucidio refused a sign-in window for ${harness.host.url.host}, because its page closes.`]);
});

test("a sign-in window that Electron gives after the page closed its sign-in windows closes at once, and the page writes no message for it", async (t) => {
  const harness = await SignInWindowHarness.open(t);
  await harness.page.closeSignInWindows();
  const window = new BrowserWindow({ show: false });
  t.after(() => {
    if (!window.isDestroyed()) window.destroy();
  });

  // As Electron does when the page asked for the window just before its window started to close.
  harness.page.webContents.emit("did-create-window", window, { url: harness.host.signInPage.href });

  assert.equal(window.isDestroyed(), true);
  assert.deepEqual(harness.messages, []);
});

test("a sign-in window whose page asks to stay with a beforeunload listener still closes: it does not stop a quit", async (t) => {
  const harness = await SignInWindowHarness.open(t, { stayOnUnload: true });
  const signInWindow = await harness.openSignInWindow();
  // Chromium runs a beforeunload listener that asks to stay only after the person used the page.
  await new TestSitePage(signInWindow.webContents).runInPage("document.title");
  let stays = 0;
  signInWindow.webContents.on("will-prevent-unload", () => (stays += 1));

  // As the close button of the window does, and as Electron does at a quit.
  signInWindow.close();

  await waitForClose(signInWindow);
  assert.equal(stays, 1);
});
