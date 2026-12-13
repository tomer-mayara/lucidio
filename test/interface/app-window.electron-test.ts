import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { BaseWindow, WebContentsView, type Rectangle } from "electron";
import { AppIcon } from "../../src/lucidio-app/shell/app-icon.ts";
import type { WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import type { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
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

/**
 * Checks that the window of `page` has a product bar at the top, with the
 * width of the content `content`, and that `page` fills the rest of the
 * content below the bar. Waits first until the views have these bounds, as
 * `assertFills()` does. Gives the bar.
 */
async function assertBarAbove(page: ProductView, content: () => Rectangle = () => ProductWindow.contentOf(page)): Promise<WebContentsView> {
  const layout = (): { bar: Rectangle | undefined; page: Rectangle } => ({ bar: otherViews(page)[0]?.getBounds(), page: page.view.getBounds() });
  const expected = (): { bar: Rectangle; page: Rectangle } => {
    const { width, height } = content();
    const barHeight = layout().bar?.height ?? 0;
    return { bar: { x: 0, y: 0, width, height: barHeight }, page: { x: 0, y: barHeight, width, height: height - barHeight } };
  };
  // A timeout is not the result: the checks below show the bounds.
  await Poll.until("bar above the page", () => (isDeepStrictEqual(layout(), expected()) ? true : undefined)).catch(() => undefined);
  const [bar, ...others] = otherViews(page);
  assert.ok(bar instanceof WebContentsView, "The window has no bar.");
  assert.deepEqual(others, []);
  assert.ok(bar.getBounds().height > 0, "The bar has no height.");
  assert.deepEqual(layout(), expected());
  return bar;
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

test("with two products, the window has the product bar at the top and the page below it, also after a change of the size of the window", async (t) => {
  const site = await startSite(t);
  const { page } = openWindow(t, ProductWindow.newStorage(site.url), { presentation: "background", products: twoProducts });
  await page.load();

  const bar = await assertBarAbove(page);
  await Poll.until("page of the bar", () => (bar.webContents.getURL().startsWith("data:text/html") ? true : undefined));

  ProductWindow.electronWindowOf(page).setContentSize(900, 600);

  const content = { x: 0, y: 0, width: 900, height: 600 };
  await assertBarAbove(page, () => content);
  assert.deepEqual(ProductWindow.contentOf(page), content);
});

test("with one product, the window has no product bar, and the page fills the window", async (t) => {
  const site = await startSite(t);
  const { page } = openWindow(t, ProductWindow.newStorage(site.url), { products: { offered: [chatGpt] } });

  await page.load();

  assert.deepEqual(otherViews(page), []);
  await assertFills(page);
});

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
  test(`a ${presentation} window does not ask for the keyboard focus of a page, at its start or after a selection`, async (t) => {
    const errors: string[] = [];
    const window = await SelectionWindow.open(t, undefined, [chatGpt.product, claude.product], (message) => errors.push(message), presentation);

    await window.select("claude-webapp");
    await window.select("chatgpt-webapp");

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
  const [bar] = otherViews(page);
  assert.ok(bar instanceof WebContentsView, "The window has no bar.");
  // The window starts the load of the bar, and does not wait for it. Before the navigation starts, the bar has no
  // address, and it does not load.
  await Poll.until("bar that has loaded its page", () =>
    bar.webContents.getURL().startsWith("data:text/html") && !bar.webContents.isLoading() ? true : undefined,
  );

  assert.deepEqual(await ProductBarHarness.linksOf(bar.webContents), [
    { name: "ChatGPT", selected: false },
    { name: "Claude", selected: true },
  ]);
  assert.equal(page.view.getVisible(), true);
  // The window made no page of ChatGPT, so ChatGPT got no request (plan of more AI products, rule 5).
  assert.throws(() => window.page("chatgpt-webapp"), /no page of chatgpt-webapp/);
  assert.deepEqual(window.site("chatgpt-webapp").received, []);
  assert.deepEqual(window.focusRequests(), []);
  assert.deepEqual(errors, []);
});

/** Opens a window that offers ChatGPT and Claude, and shows ChatGPT. Each console error of the window goes to `errors`. */
function openSelectionWindow(t: TestContext, errors: string[]): Promise<SelectionWindow> {
  return SelectionWindow.open(t, undefined, [chatGpt.product, claude.product], (message, error) => errors.push(`${message} ${String(error)}`));
}

// A selection in the bar also marks the product through the window, as a selection in the menu does (ticket T11). The
// bar marks the product at the click, so the window does not load the bar a second time.
test("a click in the product bar of a window shows the product, marks it, and loads the bar one time", async (t) => {
  const errors: string[] = [];
  const window = await openSelectionWindow(t, errors);
  const bar = window.bar();
  assert.deepEqual(await ProductBarHarness.linksWhen(bar, ProductBarHarness.marking("ChatGPT")), ProductBarHarness.marking("ChatGPT"));
  const loads = ProductBarHarness.loadsOf(bar);

  await ProductBarHarness.clickIn(bar, "Claude");
  await Poll.until("window that shows Claude", () => (isDeepStrictEqual(window.shownProducts(), ["claude-webapp"]) ? true : undefined));

  assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("Claude"));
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
