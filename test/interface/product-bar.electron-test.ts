import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BaseWindow, WebContentsView, session, webContents, type WebContents, type WebPreferences } from "electron";
import { Poll } from "../fixtures/poll.ts";
import { ProductBarHarness, type BarClick } from "../fixtures/product-bar-harness.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

// The product bar (plan of more AI products, rule 7): a page of Lucidio with
// no script and no preload, in a session of its own, in memory only. It loads
// nothing from the network, gets no permission, opens no window and has no
// developer tools. A click on a link gives a selection: the bar stops the
// navigation or the new window, and loads its page again with the selected
// product marked.

/** The web preferences of a page. Electron 45 has this method, but its types do not name it. */
function webPreferencesOf(contents: WebContents): WebPreferences | null {
  return (contents as WebContents & { getLastWebPreferences(): WebPreferences | null }).getLastWebPreferences();
}

test("the bar loads its page with javascript off and with no preload", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const preferences = webPreferencesOf(harness.contents);

  assert.equal(preferences?.javascript, false);
  assert.equal(preferences.preload, undefined);
  assert.deepEqual(harness.contents.session.getPreloadScripts(), []);
  await assert.rejects(harness.contents.executeJavaScript("1 + 1", true));
  assert.deepEqual(await harness.links(), [
    { name: "ChatGPT", selected: true },
    { name: "Claude", selected: false },
  ]);
});

test("the bar has a session of its own, which is not the default session and is not on disk", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const barSession = harness.contents.session;

  assert.notEqual(barSession, session.defaultSession);
  assert.equal(barSession.isPersistent(), false);
});

test("the bar sends no request to the network", async (t) => {
  const harness = await ProductBarHarness.open(t);

  await harness.click("Claude");
  await harness.click("ChatGPT", "new-window-key");

  assert.ok(harness.requests.length > 0, "The session of the bar gave no request.");
  for (const request of harness.requests) assert.match(request, /^data:/);
});

test("the session of the bar refuses each permission", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const site = await TestSite.start();
  t.after(() => site.close());
  // A page with a script, in the session of the bar. The page of the bar has no script, so it cannot ask itself.
  const probe = new WebContentsView({ webPreferences: { session: harness.contents.session } });
  t.after(() => probe.webContents.close());
  await probe.webContents.loadURL(site.url.href);
  const page = new TestSitePage(probe.webContents);

  assert.equal(await page.runInPage("Notification.requestPermission()"), "denied");
  for (const permission of ["geolocation", "clipboard-write", "camera"]) assert.equal(await page.permissionState(permission), "denied", permission);
});

test("the bar has no developer tools", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const opened = once(harness.contents, "devtools-opened").then(() => true);

  harness.contents.openDevTools({ mode: "detach" });

  assert.equal(await Promise.race([opened, delay(1_000, false)]), false);
  assert.equal(harness.contents.isDevToolsOpened(), false);
});

test("a click on a link gives one selection with the ID of the product, and the bar shows its own page", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const navigations = harness.navigations.length;

  await harness.click("Claude");

  assert.deepEqual(harness.selections, ["claude-webapp"]);
  const after = harness.navigations.slice(navigations);
  assert.ok(after.length > 0, "The bar did not load its page again.");
  for (const address of after) assert.match(address, /^data:text\/html/);
  assert.match(harness.contents.getURL(), /^data:text\/html/);
});

test("after a selection, the bar marks the selected product", async (t) => {
  const harness = await ProductBarHarness.open(t);

  await harness.click("Claude");

  assert.deepEqual(await harness.links(), [
    { name: "ChatGPT", selected: false },
    { name: "Claude", selected: true },
  ]);
});

for (const click of ["new-window-key", "middle-button"] satisfies BarClick[]) {
  test(`a click with ${click === "new-window-key" ? "Cmd (Ctrl on Linux)" : "the middle button"} gives one selection, marks the product, and opens no window`, async (t) => {
    const harness = await ProductBarHarness.open(t);
    const [windows, pages] = [BaseWindow.getAllWindows().length, webContents.getAllWebContents().length];

    await harness.click("Claude", click);

    assert.deepEqual(harness.selections, ["claude-webapp"]);
    assert.deepEqual(await harness.links(), [
      { name: "ChatGPT", selected: false },
      { name: "Claude", selected: true },
    ]);
    // A new window would come a short time after the click.
    await delay(200);
    assert.equal(BaseWindow.getAllWindows().length, windows);
    assert.equal(webContents.getAllWebContents().length, pages);
    assert.match(harness.contents.getURL(), /^data:text\/html/);
  });
}

test("a click on the selected product gives a selection again", async (t) => {
  const harness = await ProductBarHarness.open(t);

  await harness.click("ChatGPT");
  await harness.click("Claude");
  await harness.click("Claude");

  assert.deepEqual(harness.selections, ["chatgpt-webapp", "claude-webapp", "claude-webapp"]);
});

test("when the page of the bar stops, the bar loads it again, with the selected product marked", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await harness.click("Claude");

  await harness.crash();

  const links = await Poll.until("links of the bar after the crash", async () => {
    if (harness.contents.isLoading() || harness.contents.isCrashed()) return undefined;
    const found = await harness.links().catch(() => []);
    return found.length > 0 ? found : undefined;
  });
  assert.deepEqual(links, [
    { name: "ChatGPT", selected: false },
    { name: "Claude", selected: true },
  ]);
  assert.deepEqual(harness.selections, ["claude-webapp"]);
});
