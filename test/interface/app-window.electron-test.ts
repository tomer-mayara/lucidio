import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { BaseWindow } from "electron";
import { AppIcon } from "../../src/lucidio-app/shell/app-icon.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/app-window.ts";
import type { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductWindow, type ProductWindowOptions } from "../fixtures/product-window.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import { TestSite, type TestSiteOptions } from "../fixtures/test-site/test-site.ts";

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
  assert.deepEqual(second.view.getBounds(), ProductWindow.contentOf(second));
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
  assert.deepEqual(second.view.getBounds(), ProductWindow.contentOf(second));

  ProductWindow.electronWindowOf(second).setContentSize(900, 600);

  const fills = { x: 0, y: 0, width: 900, height: 600 };
  await Poll.until("page that fills the window after the change of its size", () => (Object.is(JSON.stringify(second.view.getBounds()), JSON.stringify(fills)) ? true : undefined));
  assert.deepEqual(ProductWindow.contentOf(second), fills);
  // A page that was not visible during the change also fills the window when the window shows it.
  window.show(first);
  assert.deepEqual(first.view.getBounds(), fills);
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
