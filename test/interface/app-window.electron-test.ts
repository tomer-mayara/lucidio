import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { BaseWindow, WebContentsView, webContents, type Rectangle, type Session, type WebContents } from "electron";
import { AppIcon } from "../../src/lucidio-app/shell/app-icon.ts";
import { AppWindow, type WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductBar } from "../../src/lucidio-app/shell/product-bar.ts";
import type { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { ScreenPresentation, type WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
import { FakeAppState } from "../fixtures/fake-app-state.ts";
import { FakeMacApps } from "../fixtures/fake-mac-apps.ts";
import { FakePageCaptures } from "../fixtures/fake-page-captures.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductBarHarness } from "../fixtures/product-bar-harness.ts";
import { ProductWindow, type ProductWindowOptions } from "../fixtures/product-window.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { SelectionWindow } from "../fixtures/selection-window.ts";
import { ServerAnswer } from "../fixtures/signed-in-requests-harness.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import { TestSite, type TestSiteOptions } from "../fixtures/test-site/test-site.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

/** Starts a test site, which acts as an AI product. The site closes when the test ends. */
async function startSite(t: TestContext, options: TestSiteOptions = {}): Promise<TestSite> {
  const site = await TestSite.start(options);
  t.after(() => site.close());
  return site;
}

/** Opens a window with a page of the product of `storage`. The window closes when the test ends. */
function openWindow(t: TestContext, storage: ProductStorage, options: ProductWindowOptions = {}): ProductWindow {
  const productWindow = new ProductWindow(storage, options);
  t.after(() => productWindow.close());
  return productWindow;
}

/**
 * Opens a window that appears on screen as `presentation`, with the start
 * page of a test site. Gives the Electron window, and checks that it is the
 * only window of the app.
 */
async function openOnlyWindow(t: TestContext, presentation: WindowPresentation): Promise<BaseWindow> {
  const site = await startSite(t);
  await openWindow(t, ProductWindow.newStorage(site.url), { presentation }).page.load();

  const windows = BaseWindow.getAllWindows();
  assert.equal(windows.length, 1);
  const [window] = windows;
  assert.ok(window);
  return window;
}

/**
 * Checks that `page` has the bounds `fills`, by default the content of its
 * window. Waits first until it has them, because on Linux the window lays out
 * its content a short time after it is made: then the menu bar takes a part
 * of the window.
 */
async function assertFills(page: ProductView, fills: () => Rectangle = () => ProductWindow.contentOf(page)): Promise<void> {
  // A timeout is not the result: the check below shows the bounds.
  await Poll.until("page that fills the window", () => (isDeepStrictEqual(page.view.getBounds(), fills()) ? true : undefined)).catch(() => undefined);
  assert.deepEqual(page.view.getBounds(), fills());
}

/** ChatGPT, as a test product. The window with no `pages` option does not load its address. */
const chatGpt: OfferedProduct = { product: new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.test.example/"), address: new URL("https://chatgpt.test.example/") };
/** Claude, as a test product. The window with no `pages` option does not load its address. */
const claude: OfferedProduct = { product: new TestWebProduct("claude-webapp", "Claude", "https://claude.test.example/"), address: new URL("https://claude.test.example/") };

/** ChatGPT and Claude, with ChatGPT first, as the app offers them by default in development with LUCIDIO_PRODUCTS. */
const twoProducts: WindowProducts = { offered: [chatGpt, claude] };

/** The views of the window of `page`, other than `page`. */
function otherViews(page: ProductView): WebContentsView[] {
  return ProductWindow.electronWindowOf(page).contentView.children.filter((view) => view !== page.view) as WebContentsView[];
}

/** The value of the `Cookie` header of the last request for the start page, or undefined when it has none. */
function startPageCookie(requests: readonly ReceivedRequest[]): string | undefined {
  const startPage = requests.findLast(({ method, target }) => method === "GET" && target === "/");
  return startPage?.headers.find(([name]) => name.toLowerCase() === "cookie")?.[1];
}

test("A window shows one page and hides the other", async (t) => {
  // Given a window with the pages of two AI products
  const [firstSite, secondSite] = [await startSite(t), await startSite(t)];
  const productWindow = openWindow(t, ProductWindow.newStorage(firstSite.url));
  const { window, page: first } = productWindow;
  const second = ProductWindow.newPage(ProductWindow.newStorage(secondSite.url));
  window.show(second);
  window.show(first);
  await Promise.all([first.load(), second.load()]);
  const firstPage = new TestSitePage(first.webContents);
  await firstPage.runInPage(`document.querySelector("textarea").value = "Hello"`);

  // When the window shows the page of the second product
  window.show(second);

  // Then the page of the second product is visible and fills the window
  assert.equal(second.view.getVisible(), true);
  await assertFills(second);
  assert.equal(second.webContents.getURL(), secondSite.url.href);
  // And the page of the first product is not visible, and keeps its document
  assert.equal(first.view.getVisible(), false);
  assert.equal(first.webContents.getURL(), firstSite.url.href);
  assert.equal(await firstPage.runInPage(`document.querySelector("textarea").value`), "Hello");
});

test("Two pages of one AI product use one storage", async (t) => {
  // Given two windows, each with a page of the same AI product
  const site = await startSite(t, { keepReceived: true });
  const storage = ProductWindow.newStorage(site.url);
  const [first, second] = [openWindow(t, storage).page, openWindow(t, storage).page];
  await Promise.all([first.load(), second.load()]);
  const [firstPage, secondPage] = [new TestSitePage(first.webContents), new TestSitePage(second.webContents)];

  // When the first page gets a sign-in cookie
  await firstPage.signIn();
  const cookie = startPageCookie(await site.takeReceivedRequests());
  assert.ok(cookie, "The first page has no cookie after the sign-in.");

  // Then the second page sends this cookie with its next request
  await secondPage.navigate(site.url);
  assert.equal(startPageCookie(await site.takeReceivedRequests()), cookie);
  assert.equal(await secondPage.runInPage(`document.querySelector('[role="status"]').textContent`), TestSite.signedInText);
  // And each page has the permission rule of today
  for (const page of [firstPage, secondPage]) {
    assert.equal(await page.runInPage("Notification.requestPermission()"), "denied");
    assert.equal(await page.permissionState("geolocation"), "denied");
    assert.equal(await page.permissionState("clipboard-write"), "granted");
  }
});

test("the visible page fills the window, also after a change of the size of the window", async (t) => {
  const [firstSite, secondSite] = [await startSite(t), await startSite(t)];
  const productWindow = openWindow(t, ProductWindow.newStorage(firstSite.url), { presentation: "background" });
  const { window, page: first } = productWindow;
  const second = ProductWindow.newPage(ProductWindow.newStorage(secondSite.url));
  window.show(second);
  await assertFills(second);

  ProductWindow.electronWindowOf(second).setContentSize(900, 600);

  const fills = { x: 0, y: 0, width: 900, height: 600 };
  await assertFills(second, () => fills);
  assert.deepEqual(ProductWindow.contentOf(second), fills);
  // A page that was not visible during the change also fills the window when the window shows it.
  window.show(first);
  await assertFills(first, () => fills);
});

test("the one page of a window fills the window after it loads, with no change of the size of the window and no second show", async (t) => {
  const site = await startSite(t);
  const { page } = openWindow(t, ProductWindow.newStorage(site.url));

  // As at the start of the app: the window shows the page one time, and the page loads.
  await page.load();

  await assertFills(page);
});

test("the visible page fills the window when the content of the window changes, and the size of the window does not change", async (t) => {
  const site = await startSite(t);
  const { page } = openWindow(t, ProductWindow.newStorage(site.url));
  await assertFills(page);
  const window = ProductWindow.electronWindowOf(page);
  const size = window.getSize();
  const { width, height } = window.contentView.getBounds();

  // As on Linux, where the menu bar takes the top of the window after the window is made.
  window.contentView.setBounds({ x: 0, y: 27, width, height: height - 27 });

  await assertFills(page, () => ({ x: 0, y: 0, width, height: height - 27 }));
  assert.deepEqual(window.getSize(), size);
});

test("the page stays below the 36-pixel title row when the picker opens or the window changes size", async (t) => {
  const site = await startSite(t);
  const { page } = openWindow(t, ProductWindow.newStorage(site.url), { presentation: "background", products: twoProducts });
  await page.load();
  const window = ProductWindow.electronWindowOf(page);
  const [bar, ...others] = otherViews(page);
  assert.ok(bar instanceof WebContentsView);
  assert.deepEqual(others, []);
  await ProductBarHarness.waitForTitle(bar.webContents, "ChatGPT", false);
  await assertFills(page, () => {
    const { width, height } = ProductWindow.contentOf(page);
    return { x: 0, y: 36, width, height: height - 36 };
  });
  const before = page.view.getBounds();
  assert.deepEqual(bar.getBounds(), { x: 0, y: 0, width: before.width, height: 36 });

  await ProductBarHarness.toggleTitleIn(bar.webContents);

  assert.deepEqual(page.view.getBounds(), before);
  assert.deepEqual(bar.getBounds(), ProductWindow.contentOf(page));
  assert.ok(window.contentView.children.at(-1) === bar, "The page covers the open picker.");

  window.setContentSize(900, 600);
  const resized = { x: 0, y: 36, width: 900, height: 564 };
  await assertFills(page, () => resized);
  assert.deepEqual(bar.getBounds(), { x: 0, y: 0, width: 900, height: 600 });

  await ProductBarHarness.toggleTitleIn(bar.webContents);
  assert.deepEqual(bar.getBounds(), { x: 0, y: 0, width: 900, height: 36 });
  assert.deepEqual(page.view.getBounds(), resized);
});

test("only a Mac window with a picker uses the native title area for the page and title view", { skip: process.platform !== "darwin" }, async (t) => {
  const site = await startSite(t);
  const single = openWindow(t, ProductWindow.newStorage(site.url), { products: { offered: [chatGpt] } });
  const multiple = openWindow(t, ProductWindow.newStorage(site.url), { products: twoProducts });
  const native = ProductWindow.electronWindowOf(single.page);
  const custom = ProductWindow.electronWindowOf(multiple.page);

  assert.ok(native.getContentBounds().height < native.getBounds().height);
  assert.equal(native.getWindowButtonPosition(), null);
  assert.equal(custom.getContentBounds().height, custom.getBounds().height);
  assert.deepEqual(custom.getWindowButtonPosition(), { x: 13, y: 12 });
});

for (const [scenario, products] of [
  ["with one product", { offered: [chatGpt] }],
  ["while recording traffic", { ...twoProducts, macApps: new FakeMacApps(), recordsTraffic: true }],
] as const) {
  test(`${scenario}, the window has no product bar, and the page fills the window`, async (t) => {
    const site = await startSite(t);
    const { page, window } = openWindow(t, ProductWindow.newStorage(site.url), { products });

    await page.load();
    window.openPicker();

    assert.equal(otherViews(page).length, 0);
    await assertFills(page);
  });
}

test("a closed window closes its product bar", async (t) => {
  const site = await startSite(t);
  const productWindow = openWindow(t, ProductWindow.newStorage(site.url), { products: twoProducts });
  const [bar] = otherViews(productWindow.page);
  assert.ok(bar, "The window has no bar.");
  // A destroyed view has no page, so the test keeps the page of the bar.
  const contents = bar.webContents;

  await productWindow.close();

  assert.equal(contents.isDestroyed(), true);
});

test("a closed window closes each of its pages", async (t) => {
  const [firstSite, secondSite] = [await startSite(t), await startSite(t)];
  const productWindow = openWindow(t, ProductWindow.newStorage(firstSite.url));
  const pages = [productWindow.page, ProductWindow.newPage(ProductWindow.newStorage(secondSite.url))];
  productWindow.window.show(pages[1]);
  await Promise.all(pages.map((page) => page.load()));
  const closed = pages.map((page) => page.isClosed);

  await productWindow.close();

  assert.deepEqual(closed, [false, false]);
  assert.deepEqual(
    pages.map((page) => [page.isClosed, page.webContents.isDestroyed()]),
    [
      [true, true],
      [true, true],
    ],
  );
});

test("a page that is not visible still gets a streamed answer", async (t) => {
  const [chatSite, otherSite] = [await startSite(t), await startSite(t)];
  // The window is on screen, so that only the page that it does not show is not visible.
  const productWindow = openWindow(t, ProductWindow.newStorage(chatSite.url), { presentation: "background" });
  const { window, page: chat } = productWindow;
  const other = ProductWindow.newPage(ProductWindow.newStorage(otherSite.url));
  window.show(other);
  window.show(chat);
  await Promise.all([chat.load(), other.load()]);
  const chatPage = new TestSitePage(chat.webContents);
  await chatPage.sendPrompt("Write a story");
  const rest = Promise.withResolvers<void>();
  const answered = chatSite.answer("Once upon a time.", { rest: rest.promise });

  window.show(other);
  // The window does not draw the page, and the page is in the background for the browser.
  assert.equal(chat.view.getVisible(), false);
  assert.equal(await chatPage.runInPage("document.visibilityState"), "hidden");
  rest.resolve();

  await answered;
  await chatPage.waitForAnswer("Once upon a time.");
  assert.equal(await chatPage.runInPage("document.visibilityState"), "hidden");
});

test("opens the window with the Lucidio app icon", async (t) => {
  const icon = AppIcon.fromFolder(RepositoryFolder.path()).windowIcon();
  assert.ok(icon);
  const site = await startSite(t);

  const { page } = openWindow(t, ProductWindow.newStorage(site.url), { icon });
  await page.load();

  assert.equal(page.webContents.getURL(), site.url.href);
  assert.equal(page.webContents.getTitle(), TestSite.startPageTitle);
});

test("keeps a hidden window off screen and unfocused", async (t) => {
  const window = await openOnlyWindow(t, "hidden");

  assert.equal(window.isVisible(), false);
  assert.equal(window.isFocused(), false);
});

test("shows a background window without taking focus", async (t) => {
  const window = await openOnlyWindow(t, "background");

  assert.equal(window.isVisible(), true);
  assert.equal(window.isFocused(), false);
  if (process.platform === "darwin") {
    assert.equal(window.getOpacity(), 0);
    assert.equal(window.hasShadow(), false);
  }
});

// On macOS and Linux, a request for the keyboard focus of a page also asks for the focus of its window, and the system
// can give it. Most times macOS refuses, so the focus of the window cannot show the result. The test counts the requests.
for (const presentation of ["background", "hidden"] satisfies WindowPresentation[]) {
  test(`a ${presentation} window does not ask for keyboard focus at startup, when opening the picker or on selection`, async (t) => {
    const errors: string[] = [];
    const window = await openSelectionWindow(t, errors, presentation);
    const bar = window.bar();
    const barFocus = t.mock.method(bar, "focus", () => undefined);

    window.window.openPicker();
    await ProductBarHarness.waitForTitle(bar, "ChatGPT", true);
    await window.select("claude-webapp");
    await window.select("chatgpt-webapp");
    await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);

    assert.equal(barFocus.mock.callCount(), 0);
    assert.equal(window.electronWindow().isFocused(), false);
    assert.deepEqual(window.focusRequests(), []);
    assert.deepEqual(errors, []);
  });
}

test("a window starts with the product that the employee selected last: the bar marks it, the window shows its page, and the other product gets no request", async (t) => {
  const errors: string[] = [];
  const window = await SelectionWindow.open(
    t,
    undefined,
    [chatGpt.product, claude.product],
    (message, error) => errors.push(`${message} ${String(error)}`),
    "background",
    "claude-webapp",
  );
  const page = window.page("claude-webapp");
  const bar = window.bar();
  await ProductBarHarness.waitForTitle(bar, "Claude", false);
  await ProductBarHarness.toggleTitleIn(bar);

  assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("Claude"));
  assert.equal(page.view.getVisible(), true);
  // The window made no page of ChatGPT, so ChatGPT got no request (plan of more AI products, rule 5).
  assert.throws(() => window.page("chatgpt-webapp"), /no page of chatgpt-webapp/);
  assert.deepEqual(window.site("chatgpt-webapp").received, []);
  assert.deepEqual(window.focusRequests(), []);
  assert.deepEqual(errors, []);
});

/** Opens a window that offers ChatGPT and Claude, and shows ChatGPT. Each console error of the window goes to `errors`. */
function openSelectionWindow(t: TestContext, errors: string[], presentation: "background" | "hidden" = "background"): Promise<SelectionWindow> {
  return SelectionWindow.open(t, undefined, [chatGpt.product, claude.product], (message, error) => errors.push(`${message} ${String(error)}`), presentation);
}

test("pinning and unpinning preserve the conversation and leave the other window unpinned", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const other = await window.openNewWindow();
  const page = window.page("chatgpt-webapp");
  const document = new TestSitePage(page.webContents);
  const started = await document.runInPage("performance.timeOrigin");
  const bounds = page.view.getBounds();
  const [bar] = otherViews(page);
  const title = bar.getBounds();
  const requests = window.site("chatgpt-webapp").received.length;
  assert.equal(title.height, 36);
  await ProductBarHarness.waitForTitle(bar.webContents, "ChatGPT", false);
  await ProductBarHarness.waitForTitle(other.bar(), "ChatGPT", false);

  await ProductBarHarness.pinIn(bar.webContents);

  assert.deepEqual(bar.getBounds(), title);
  assert.deepEqual(page.view.getBounds(), bounds);
  assert.equal((await ProductBarHarness.shortcutsOf(bar.webContents)).length, 2);
  await ProductBarHarness.toggleTitleIn(other.bar());
  assert.deepEqual(await ProductBarHarness.shortcutsOf(other.bar()), []);
  assert.equal((await ProductBarHarness.pinControl(other.bar(), "picker")).name, "Pin menu");

  const loads = ProductBarHarness.loadsOf(bar.webContents);
  await ProductBarHarness.clickPinIn(bar.webContents, "row", "Unpin menu");

  assert.equal(loads.length, 1);
  assert.deepEqual(await ProductBarHarness.shortcutsOf(bar.webContents), []);
  assert.deepEqual(bar.getBounds(), title);
  assert.deepEqual(page.view.getBounds(), bounds);
  assert.equal(await document.runInPage("performance.timeOrigin"), started);
  assert.deepEqual(window.savedProducts(), []);
  assert.deepEqual(window.focusRequests(), []);
  assert.deepEqual(window.shownProducts(), ["chatgpt-webapp"]);
  assert.equal(window.site("chatgpt-webapp").received.length, requests);
  assert.deepEqual(window.site("claude-webapp").received, []);
  assert.deepEqual(errors, []);
});

test("pinning returns to the visible page, and unpinning in an inactive window leaves focus alone", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const bar = window.bar();
  await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);
  let active = true;
  t.mock.getter(ScreenPresentation.prototype, "givesFocus", () => true);
  t.mock.method(window.electronWindow(), "isFocused", () => active);

  await ProductBarHarness.pinIn(bar);
  assert.deepEqual(window.focusRequests(), ["chatgpt-webapp"]);

  active = false;
  await ProductBarHarness.clickPinIn(bar, "row", "Unpin menu");
  assert.deepEqual(window.focusRequests(), ["chatgpt-webapp"]);
  assert.deepEqual(window.savedProducts(), []);
  assert.deepEqual(errors, []);
});

for (const state of ["active", "inactive", "hidden", "background"] as const) {
  test(`Escape after Switch Agent… restores conversation focus only for an active window (${state})`, async (t) => {
    const errors: string[] = [];
    const window = await openSelectionWindow(t, errors, state === "background" ? "background" : "hidden");
    await window.select("claude-webapp");
    const bar = window.bar();
    window.window.openPicker();
    await ProductBarHarness.waitForTitle(bar, "Claude", true);

    // Simulate a normal window only after startup. The fixture counts requests without taking system focus.
    const barFocus = t.mock.method(bar, "focus", () => undefined);
    if (state === "active" || state === "inactive") t.mock.getter(ScreenPresentation.prototype, "givesFocus", () => true);
    t.mock.method(bar, "isFocused", () => true);
    t.mock.method(window.electronWindow(), "isFocused", () => state !== "inactive");
    bar.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    bar.sendInputEvent({ type: "keyUp", keyCode: "Escape" });

    await ProductBarHarness.waitForTitle(bar, "Claude", false);
    assert.deepEqual(window.focusRequests(), state === "active" ? ["claude-webapp"] : []);
    assert.equal(barFocus.mock.callCount(), 0);
    assert.deepEqual(window.savedProducts(), ["claude-webapp"]);
    assert.deepEqual(window.shownProducts(), ["claude-webapp"]);
    assert.deepEqual(errors, []);
  });
}

test("window blur closes the picker without requesting focus, selecting a product or reloading the conversation", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const native = window.electronWindow();
  const page = window.page("chatgpt-webapp");
  const [bar] = otherViews(page);
  const before = page.view.getBounds();
  window.window.openPicker();
  await ProductBarHarness.waitForTitle(bar.webContents, "ChatGPT", true);
  assert.deepEqual(bar.getBounds(), ProductWindow.contentOf(page));
  const loads = ProductBarHarness.loadsOf(bar.webContents);
  const barFocus = t.mock.method(bar.webContents, "focus", () => undefined);
  const windowFocus = t.mock.method(native, "focus", () => undefined);
  t.mock.getter(ScreenPresentation.prototype, "givesFocus", () => true);

  native.emit("blur");

  assert.equal(bar.getBounds().height, 36);
  native.emit("blur");
  await ProductBarHarness.waitForTitle(bar.webContents, "ChatGPT", false);
  assert.equal(loads.length, 1);
  assert.equal(barFocus.mock.callCount(), 0);
  assert.equal(windowFocus.mock.callCount(), 0);
  assert.deepEqual(window.focusRequests(), []);
  assert.deepEqual(window.savedProducts(), []);
  assert.deepEqual(page.view.getBounds(), before);
  assert.equal(window.site("chatgpt-webapp").receivedAt("/").length, 1);
  assert.deepEqual(errors, []);
});

test("the picker stays above a new page and closes with one redraw when the employee selects that page again", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  await window.select("claude-webapp");
  const page = window.page("claude-webapp");
  const before = page.view.getBounds();
  const bar = window.bar();
  await ProductBarHarness.waitForTitle(bar, "Claude", false);
  await ProductBarHarness.toggleTitleIn(bar);
  const top = window.electronWindow().contentView.children.at(-1);
  assert.ok(top instanceof WebContentsView && top.webContents === bar);
  assert.deepEqual(top.getBounds(), ProductWindow.contentOf(page));
  assert.deepEqual(page.view.getBounds(), before);
  const loads = ProductBarHarness.loadsOf(bar);

  await ProductBarHarness.clickIn(bar, "Claude");

  assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "Claude", expanded: false });
  assert.equal(top.getBounds().height, 36);
  assert.deepEqual(page.view.getBounds(), before);
  assert.deepEqual(window.savedProducts(), ["claude-webapp", "claude-webapp"]);
  assert.deepEqual(window.shownProducts(), ["claude-webapp"]);
  assert.equal(window.site("claude-webapp").receivedAt("/").length, 1);
  assert.equal(loads.length, 1);
  assert.deepEqual(errors, []);
});

test("a window that closes while the page of a product loads writes no console error: the page did not fail, it closed", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const claudeSite = window.site("claude-webapp");
  claudeSite.answer("/", ServerAnswer.none);

  const selection = window.select("claude-webapp");
  await Poll.until("request for the start page of Claude", () => (claudeSite.receivedAt("/").length > 0 ? true : undefined));
  await window.close();
  await selection;

  assert.deepEqual(errors, []);
});

test("a selection after the window closed makes no page, sends no request and writes no console error", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);

  await window.close();
  await window.select("claude-webapp");

  assert.throws(() => window.page("claude-webapp"), /no page of claude-webapp/);
  assert.deepEqual(window.site("claude-webapp").received, []);
  assert.deepEqual(errors, []);
});

// The title of a window names the product that the window shows (plan of more AI products, "Windows, the product bar
// and pages", ticket T12). On macOS, the Window menu lists each window by its title. A BaseWindow does not take the
// title of a page (Electron 45.5.0: only a BrowserWindow sets its title from its page, in
// BrowserWindow::OnPageTitleUpdated()). The start page of a test product has the title "Test product".

test("the title of a window is the name of the product that it shows: at its start, after the page loaded, and after each selection", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const titles = [window.electronWindow().getTitle()];

  await window.select("claude-webapp");
  titles.push(window.electronWindow().getTitle());
  await window.select("chatgpt-webapp");
  titles.push(window.electronWindow().getTitle());

  assert.deepEqual(titles, ["ChatGPT", "Claude", "ChatGPT"]);
  assert.deepEqual(errors, []);
});

test("a window that starts with the product that the employee selected last has the name of that product as its title", async (t) => {
  const window = await SelectionWindow.open(t, undefined, [chatGpt.product, claude.product], () => undefined, "background", "claude-webapp");

  assert.equal(window.electronWindow().getTitle(), "Claude");
});

test("with one product, the title of the window is the name of that product", async (t) => {
  const window = await SelectionWindow.open(t, undefined, [claude.product], () => undefined);

  assert.equal(window.electronWindow().getTitle(), "Claude");
});

test("each of two windows has the name of its own product as its title: a selection changes only the title of its window", async (t) => {
  const errors: string[] = [];
  const [first, second] = [await openSelectionWindow(t, errors), await openSelectionWindow(t, errors)];

  await second.select("claude-webapp");

  assert.deepEqual([first.electronWindow().getTitle(), second.electronWindow().getTitle()], ["ChatGPT", "Claude"]);
  assert.deepEqual(errors, []);
});

// A page that cannot be made does not change the selected product (ticket ER16). The bar, the title and the saved choice
// change together, only after the page of the product exists.

/**
 * Opens a window that offers ChatGPT and Claude, and shows ChatGPT, with the
 * picker open. Then `fail` makes the page of Claude fail, and the employee
 * clicks Claude in the picker. Checks that the bar, the title and the saved
 * choice keep ChatGPT, that the picker closes, and that Claude got no
 * request. Gives the window, and its console errors.
 */
async function clickFailingClaude(t: TestContext, fail: (window: SelectionWindow) => void): Promise<{ readonly window: SelectionWindow; readonly errors: string[] }> {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const bar = window.bar();
  await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);
  await ProductBarHarness.toggleTitleIn(bar);
  fail(window);

  // The click resolves when the bar loaded its page again.
  await ProductBarHarness.clickIn(bar, "Claude");

  assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "ChatGPT", expanded: false });
  assert.equal(window.electronWindow().getTitle(), "ChatGPT");
  assert.deepEqual(window.savedProducts(), []);
  assert.deepEqual(window.site("claude-webapp").received, []);
  return { window, errors };
}

test("A page that cannot be made does not change the selected product: after a click in the picker, the bar, the title and the saved choice keep ChatGPT, the picker closes, and the window still shows the page of ChatGPT", async (t) => {
  const { window, errors } = await clickFailingClaude(t, (failing) => failing.failNextPage(new Error("The page cannot be made.")));

  assert.deepEqual(window.shownProducts(), ["chatgpt-webapp"]);
  assert.deepEqual(errors, ["Lucidio could not open the AI product. Error: The page cannot be made."]);
});

test("A page that cannot be made does not change the selected product: when the window cannot attach the page of Claude, the window closes that page, the bar, the title and the saved choice keep ChatGPT, ChatGPT gets the focus back, and the next selection loads Claude once", async (t) => {
  const failure = new Error("The view of the page cannot be attached.");
  const { window, errors } = await clickFailingClaude(t, (failing) => {
    // The window asks for the keyboard focus of its pages, as a `normal` window does. The test counts each request.
    t.mock.getter(ScreenPresentation.prototype, "givesFocus", () => true);
    t.mock.method(failing.electronWindow().contentView, "addChildView").mock.mockImplementationOnce(() => {
      throw failure;
    });
  });
  const failed = window.page("claude-webapp");

  assert.deepEqual(window.focusRequests(), ["chatgpt-webapp"]);
  assert.equal(window.page("chatgpt-webapp").view.getVisible(), true);
  assert.equal(window.electronWindow().contentView.children.includes(failed.view), false);
  assert.deepEqual(errors, [`Lucidio could not open the AI product. ${String(failure)}`]);
  await Poll.until("close of the page that the window could not attach", () => (failed.webContents.isDestroyed() ? true : undefined));

  await window.select("claude-webapp");

  assert.notEqual(window.page("claude-webapp"), failed);
  assert.deepEqual(window.shownProducts(), ["claude-webapp"]);
  assert.equal(window.site("claude-webapp").receivedAt("/").length, 1);
  assert.equal(window.electronWindow().getTitle(), "Claude");
  assert.deepEqual(window.savedProducts(), ["claude-webapp"]);
  assert.deepEqual(window.focusRequests(), ["chatgpt-webapp", "claude-webapp"]);
  assert.equal(errors.length, 1);
});

/** The Electron windows and pages that a test makes after this call. */
interface MadeWindows {
  /** The windows that the test made, and that are not destroyed. */
  windows(): BaseWindow[];
  /** The pages, of products and of bars, that the test made, and that are not destroyed. */
  contents(): WebContents[];
}

/**
 * Watches the Electron windows and pages that the test makes from now on.
 * When the test ends, destroys each window that the test made and left: such
 * a window fails the tests after it, because they share the Electron app.
 */
function watchMadeWindows(t: TestContext): MadeWindows {
  const windowsBefore = new Set(BaseWindow.getAllWindows());
  const contentsBefore = new Set(webContents.getAllWebContents());
  const made: MadeWindows = {
    windows: () => BaseWindow.getAllWindows().filter((window) => !windowsBefore.has(window)),
    contents: () => webContents.getAllWebContents().filter((contents) => !contentsBefore.has(contents)),
  };
  t.after(() => {
    for (const window of made.windows()) window.destroy();
  });
  return made;
}

test("A page that cannot be made does not change the selected product: when the page of the first product cannot be made, the window throws, and removes its Electron window and its bar", async (t) => {
  const made = watchMadeWindows(t);
  const failure = new Error("The page cannot be made.");
  const errors: unknown[] = [];
  const pages = {
    newPage: (): ProductView => {
      throw failure;
    },
    capture: undefined,
    state: new FakeAppState("chatgpt-webapp"),
    reportError: (message: string, error: unknown) => errors.push([message, error]),
  };

  assert.throws(() => new AppWindow({ presentation: "background", products: twoProducts, pages }), failure);
  const madeContents = made.contents();

  assert.deepEqual(made.windows(), []);
  await Poll.until("close of the bar", () => (madeContents.every((contents) => contents.isDestroyed()) ? true : undefined));
  // The windows of the app write the console error: see `AppWindows`.
  assert.deepEqual(errors, []);
  assert.deepEqual(pages.state.saved, []);
});

test("A page that cannot be made does not change the selected product: when the window cannot attach the page of its first product, the window throws, and closes that page, its Electron window and its bar", async (t) => {
  const made = watchMadeWindows(t);
  const failure = new Error("The view of the page cannot be attached.");
  const newPages: ProductView[] = [];
  const pages = {
    newPage: ({ address }: OfferedProduct): ProductView => {
      // The window and its bar exist now. Thus the next view that the window attaches is this page.
      for (const window of made.windows()) {
        t.mock.method(window.contentView, "addChildView", () => {
          throw failure;
        });
      }
      const page = ProductWindow.newPage(ProductWindow.newStorage(address));
      newPages.push(page);
      return page;
    },
    capture: undefined,
    state: new FakeAppState("chatgpt-webapp"),
    reportError: () => assert.fail("The windows of the app write the console error: see `AppWindows`."),
  };

  assert.throws(() => new AppWindow({ presentation: "background", products: twoProducts, pages }), failure);
  const madeContents = made.contents();

  assert.equal(newPages.length, 1);
  assert.deepEqual(made.windows(), []);
  await Poll.until("close of the page that the window could not attach", () => (newPages.every((page) => page.webContents.isDestroyed()) ? true : undefined));
  await Poll.until("close of the bar", () => (madeContents.every((contents) => contents.isDestroyed()) ? true : undefined));
  assert.deepEqual(pages.state.saved, []);
});

test("A page that cannot be made does not change the selected product: when the bar of a new window cannot be made, the new window throws and removes its Electron window, and only the first window, its page and its bar stay", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const made = watchMadeWindows(t);
  const failure = new Error("The session of the bar cannot be made.");
  t.mock.method(ProductBar as unknown as { session(): Session }, "session", () => {
    throw failure;
  });

  // As New Window does. The windows of the app write the console error: see `AppWindows`.
  await assert.rejects(window.openNewWindow(), failure);

  assert.deepEqual(made.windows(), []);
  assert.deepEqual(made.contents(), []);
  assert.equal(window.electronWindow().isDestroyed(), false);
  assert.deepEqual(window.shownProducts(), ["chatgpt-webapp"]);
  assert.equal(window.page("chatgpt-webapp").webContents.isDestroyed(), false);
  assert.equal(window.bar().isDestroyed(), false);
  assert.deepEqual(window.savedProducts(), []);
  assert.deepEqual(errors, []);
});

// A closed window stops only its own capture (plan of more AI products, rule 9, ticket T13). When the employee closes a
// window, the window first ends the capture of its pages, as at quit, and then closes its pages. In Electron, a window
// that stops its close also stops the quit of the app. Thus the window stops its close one time only, and never after
// the capture of its pages ended, as at a quit.

/**
 * Opens a window that offers ChatGPT and Claude, with a fake capture, and
 * selects Claude. Thus the window has a page of each product, and each page
 * has a session. Each console error of the window goes to `errors`.
 *
 * When the test ends, the ends of the sessions are let go first, also when
 * the test holds them and fails: the window closes after the test, and its
 * close waits for these ends. `node:test` runs the `after` hooks in the order
 * of their calls, so this hook comes before the hook of the window.
 */
async function openCapturedWindow(t: TestContext, captures: FakePageCaptures<ProductView>, errors: string[]): Promise<SelectionWindow> {
  t.after(() => captures.releaseEnds());
  const window = await SelectionWindow.open(t, captures, [chatGpt.product, claude.product], (message, error) => errors.push(`${message} ${String(error)}`));
  await window.select("claude-webapp");
  assert.equal(captures.sessions.length, 2);
  return window;
}

/**
 * Watches the close of each page of `window`. Gives, in the order of the closes, true for a page when each session of
 * `captures` had ended at the close of the page.
 */
function endedAtPageCloses(window: SelectionWindow, captures: FakePageCaptures<ProductView>): boolean[] {
  const ended: boolean[] = [];
  for (const product of ["chatgpt-webapp", "claude-webapp"] as const) {
    window.page(product).webContents.once("destroyed", () => ended.push(captures.ended().every(Boolean)));
  }
  return ended;
}

/** Waits until each page of `window` is closed. */
async function waitForClosedPages(window: SelectionWindow): Promise<void> {
  await Poll.until("closed pages of the window", () => (window.pagesClosed() ? true : undefined));
}

test("window blur during shutdown does not reload a closing title view", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  const window = await openCapturedWindow(t, captures, []);
  const native = window.electronWindow();
  const bar = window.bar();
  window.window.openPicker();
  await ProductBarHarness.waitForTitle(bar, "Claude", true);
  const loads = ProductBarHarness.loadsOf(bar);
  captures.holdEnds();
  window.requestClose();

  native.emit("blur");

  assert.equal(loads.length, 0);
  captures.releaseEnds();
  await waitForClosedPages(window);
});

test("when the employee closes a window, the window goes out of view, the sessions of its pages end, and then its pages close", async (t) => {
  const errors: string[] = [];
  const captures = new FakePageCaptures<ProductView>();
  const window = await openCapturedWindow(t, captures, errors);
  const electronWindow = window.electronWindow();
  const endedAtPageClose = endedAtPageCloses(window, captures);
  captures.holdEnds();
  assert.equal(window.window.isClosing, false);

  const stopped = window.requestClose();

  // The window stops its close while the sessions of its pages end. The employee no longer sees it.
  assert.equal(stopped, true);
  assert.equal(window.window.isClosing, true, "A window that closes must not be the window in front.");
  assert.deepEqual({ destroyed: electronWindow.isDestroyed(), visible: electronWindow.isVisible() }, { destroyed: false, visible: false });
  assert.deepEqual({ ends: captures.ends(), ended: captures.ended(), pagesClosed: window.pagesClosed() }, { ends: [1, 1], ended: [false, false], pagesClosed: false });

  captures.releaseEnds();
  await waitForClosedPages(window);

  assert.equal(electronWindow.isDestroyed(), true);
  assert.deepEqual(endedAtPageClose, [true, true]);
  assert.deepEqual(captures.ends(), [1, 1]);
  assert.deepEqual(errors, []);
});

test("a window stops its close one time only: it does not stop its own close after the sessions of its pages ended", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  const window = await openCapturedWindow(t, captures, []);
  const electronWindow = window.electronWindow();
  const stops: boolean[] = [];
  const first = window.requestClose();
  // The test reads each later "close" event after the window.
  electronWindow.on("close", (event) => stops.push(event.defaultPrevented));

  await waitForClosedPages(window);

  assert.equal(first, true);
  assert.deepEqual(stops, [false]);
  assert.deepEqual(captures.ends(), [1, 1]);
});

test("a second close while the sessions of the pages still end is not stopped, and the pages still close after the end of the sessions", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  const window = await openCapturedWindow(t, captures, []);
  const electronWindow = window.electronWindow();
  const endedAtPageClose = endedAtPageCloses(window, captures);
  captures.holdEnds();
  const first = window.requestClose();

  const second = window.requestClose();
  await Poll.until("closed window", () => (electronWindow.isDestroyed() ? true : undefined));

  assert.deepEqual([first, second], [true, false]);
  assert.equal(window.pagesClosed(), false);
  captures.releaseEnds();
  await waitForClosedPages(window);
  assert.deepEqual(endedAtPageClose, [true, true]);
  assert.deepEqual(captures.ends(), [1, 1]);
});

test("a window does not stop its close when the sessions of its pages ended before the close, as at a quit", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  const window = await openCapturedWindow(t, captures, []);
  // At a quit, the capture of the app ends each session first. Then Electron closes each window.
  await captures.endAll();

  const stopped = window.requestClose();
  await waitForClosedPages(window);

  assert.equal(stopped, false);
  assert.deepEqual(captures.ends(), [1, 1]);
});

test("a window with no capture does not stop its close", async (t) => {
  const window = await SelectionWindow.open(t, undefined, [chatGpt.product, claude.product], () => undefined);

  const stopped = window.requestClose();
  await waitForClosedPages(window);

  assert.equal(stopped, false);
});

test("a selection while the window ends the capture of its pages makes no page and sends no request", async (t) => {
  const errors: string[] = [];
  const captures = new FakePageCaptures<ProductView>();
  const window = await SelectionWindow.open(t, captures, [chatGpt.product, claude.product], (message, error) => errors.push(`${message} ${String(error)}`));
  captures.holdEnds();
  window.requestClose();

  await window.select("claude-webapp");
  captures.releaseEnds();
  await waitForClosedPages(window);

  assert.throws(() => window.page("claude-webapp"), /no page of claude-webapp/);
  assert.deepEqual(window.site("claude-webapp").received, []);
  assert.equal(captures.sessions.length, 1);
  assert.deepEqual(errors, []);
});
