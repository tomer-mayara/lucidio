import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BaseWindow } from "electron";
import { AppIcon } from "../../src/lucidio-app/shell/app-icon.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";
import { VendorWindowHarness } from "../fixtures/vendor-window-harness.ts";

const blockedPage = "http://blocked.invalid/page";

test("shows the start page of the AI product", async (t) => {
  const harness = await VendorWindowHarness.open(t);

  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.window.webContents.getTitle(), TestSite.startPageTitle);
});

test("opens the window with the Lucidio app icon", async (t) => {
  const icon = AppIcon.fromFolder(RepositoryFolder.path()).windowIcon();
  assert.ok(icon);

  const harness = await VendorWindowHarness.open(t, { icon });

  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.window.webContents.getTitle(), TestSite.startPageTitle);
});

test("the page cannot go back to the blank page that loads before the AI product", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const navigated = once(harness.window.webContents, "did-navigate").then(() => true);

  await harness.runInPage("history.back()");

  assert.equal(await Promise.race([navigated, delay(500, false)]), false);
  assert.equal(harness.currentUrl(), harness.site.url.href);
});

test("loads an address of the AI product again: the blank page first, then the work before the AI product, then the address", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const otherPage = harness.site.page("/other?view=1");
  const pagesBefore: string[] = [];

  await harness.window.load(async () => {
    pagesBefore.push(harness.currentUrl());
  }, otherPage.href);

  assert.deepEqual(pagesBefore, ["about:blank"]);
  assert.equal(harness.currentUrl(), otherPage.href);
  assert.equal(harness.window.webContents.navigationHistory.canGoBack(), false);
});

// On Linux CI, the load of the AI product after a crash sometimes stops before the page shows a document (plan, rule 14).
test("loads the AI product again when its load stops before the page shows it", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const startPageRequests = harness.stopStartPageLoads(t, 1);

  await harness.window.load();

  assert.equal(startPageRequests(), 2);
  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.window.webContents.getTitle(), TestSite.startPageTitle);
  assert.equal(harness.window.webContents.navigationHistory.canGoBack(), false);
});

test("loads the AI product at most three times when each load stops before the page shows it", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const startPageRequests = harness.stopStartPageLoads(t);

  await assert.rejects(harness.window.load(), { code: "ERR_FAILED" });

  assert.equal(startPageRequests(), 3);
  assert.equal(harness.currentUrl(), "about:blank");
});

test("does not load the AI product again when the page shows an error page for it", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const startPageRequests = harness.blockStartPage(t);

  await assert.rejects(harness.window.load(), { code: "ERR_BLOCKED_BY_CLIENT" });

  assert.equal(startPageRequests(), 1);
});

test("loads the start page again instead of an address that is not on the host of the AI product", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const otherPort = harness.site.page("/other");
  otherPort.port = "1";
  const loaded: string[] = [];

  for (const address of [harness.signInPage.href, blockedPage, otherPort.href, "about:blank", "not an address"]) {
    await harness.window.load(undefined, address);
    loaded.push(harness.currentUrl());
  }

  assert.deepEqual(new Set(loaded), new Set([harness.site.url.href]));
  assert.deepEqual(harness.opener.links, []);
});

test("tells when the window is closed", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const closed = [harness.window.isClosed];

  await harness.window.close();

  closed.push(harness.window.isClosed);
  assert.deepEqual(closed, [false, true]);
});

test("refuses a permission request", async (t) => {
  const harness = await VendorWindowHarness.open(t);

  assert.equal(await harness.runInPage("Notification.requestPermission()"), "denied");
});

test("refuses a permission check", async (t) => {
  const harness = await VendorWindowHarness.open(t);

  assert.equal(await harness.permissionState("geolocation"), "denied");
});

test("lets the AI product write to the clipboard", async (t) => {
  const harness = await VendorWindowHarness.open(t);

  assert.equal(await harness.permissionState("clipboard-write"), "granted");
});

test("does not let a sign-in host write to the clipboard", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  await harness.navigate(harness.signInPage);

  assert.equal(await harness.permissionState("clipboard-write"), "denied");
});

test("refuses a new window and opens its link in the default browser", async (t) => {
  const harness = await VendorWindowHarness.open(t);

  const refused = await harness.runInPage(`window.open(${JSON.stringify(blockedPage)}) === null`);

  assert.equal(refused, true);
  assert.equal(await harness.opener.firstLink(), blockedPage);
  assert.deepEqual(harness.opener.links, [blockedPage]);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages.join("\n"), /blocked\.invalid/);
});

test("keeps a navigation to another host out of the app, and opens it in the default browser", async (t) => {
  const harness = await VendorWindowHarness.open(t);

  await harness.startNavigation(new URL(blockedPage));

  assert.equal(await harness.opener.firstLink(), blockedPage);
  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages.join("\n"), /blocked\.invalid/);
});

test("keeps a redirect to another host out of the app, and opens it in the default browser", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const redirect = harness.site.page(`/redirect?to=${encodeURIComponent(blockedPage)}`);

  await harness.startNavigation(redirect);

  assert.equal(await harness.opener.firstLink(), blockedPage);
  assert.equal(harness.currentUrl(), harness.site.url.href);
});

test("keeps navigations to the AI product and its sign-in hosts in the app", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const otherPage = harness.site.page("/other");

  await harness.navigate(otherPage);
  assert.equal(harness.currentUrl(), otherPage.href);
  await harness.navigate(harness.signInPage);
  assert.equal(harness.currentUrl(), harness.signInPage.href);

  assert.deepEqual(harness.opener.links, []);
  assert.deepEqual(harness.messages, []);
});

test("keeps DevTools closed", async (t) => {
  const harness = await VendorWindowHarness.open(t);
  const contents = harness.window.webContents;
  const opened = once(contents, "devtools-opened").then(() => true);

  contents.openDevTools({ mode: "detach" });

  assert.equal(await Promise.race([opened, delay(1_000, false)]), false);
  assert.equal(contents.isDevToolsOpened(), false);
});

test("keeps a hidden window off screen and unfocused", async (t) => {
  await VendorWindowHarness.open(t, { presentation: "hidden" });

  const windows = BaseWindow.getAllWindows();
  assert.equal(windows.length, 1);
  const [window] = windows;
  assert.ok(window);
  assert.equal(window.isVisible(), false);
  assert.equal(window.isFocused(), false);
});

test("shows a background window without taking focus", async (t) => {
  await VendorWindowHarness.open(t, { presentation: "background" });

  const windows = BaseWindow.getAllWindows();
  assert.equal(windows.length, 1);
  const [window] = windows;
  assert.ok(window);
  assert.equal(window.isVisible(), true);
  assert.equal(window.isFocused(), false);
  if (process.platform === "darwin") {
    assert.equal(window.getOpacity(), 0);
    assert.equal(window.hasShadow(), false);
  }
});
