import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductViewHarness } from "../fixtures/product-view-harness.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

const blockedPage = "http://blocked.invalid/page";

test("shows the start page of the AI product", async (t) => {
  const harness = await ProductViewHarness.open(t);

  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.page.webContents.getTitle(), TestSite.startPageTitle);
});

test("the page cannot go back to the blank page that loads before the AI product", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const navigated = once(harness.page.webContents, "did-navigate").then(() => true);

  await harness.runInPage("history.back()");

  assert.equal(await Promise.race([navigated, delay(500, false)]), false);
  assert.equal(harness.currentUrl(), harness.site.url.href);
});

test("loads an address of the AI product again: the blank page first, then the work before the AI product, then the address", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const otherPage = harness.site.page("/other?view=1");
  const pagesBefore: string[] = [];

  await harness.page.load(async () => {
    pagesBefore.push(harness.currentUrl());
  }, otherPage.href);

  assert.deepEqual(pagesBefore, ["about:blank"]);
  assert.equal(harness.currentUrl(), otherPage.href);
  assert.equal(harness.page.webContents.navigationHistory.canGoBack(), false);
});

// On Linux CI, the load of the AI product after a crash sometimes stops before the page shows a document (plan, rule 14).
test("loads the AI product again when its load stops before the page shows it", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const startPageRequests = harness.stopStartPageLoads(t, 1);

  await harness.page.load();

  assert.equal(startPageRequests(), 2);
  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.page.webContents.getTitle(), TestSite.startPageTitle);
  assert.equal(harness.page.webContents.navigationHistory.canGoBack(), false);
});

test("loads the AI product at most three times when each load stops before the page shows it", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const startPageRequests = harness.stopStartPageLoads(t);

  await assert.rejects(harness.page.load(), { code: "ERR_FAILED" });

  assert.equal(startPageRequests(), 3);
  assert.equal(harness.currentUrl(), "about:blank");
});

test("does not load the AI product again when the page shows an error page for it", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const startPageRequests = harness.blockStartPage(t);

  await assert.rejects(harness.page.load(), { code: "ERR_BLOCKED_BY_CLIENT" });

  assert.equal(startPageRequests(), 1);
});

test("loads the start page again instead of an address that is not on the host of the AI product", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const otherPort = harness.site.page("/other");
  otherPort.port = "1";
  const loaded: string[] = [];

  for (const address of [harness.signInPage.href, blockedPage, otherPort.href, "about:blank", "not an address"]) {
    await harness.page.load(undefined, address);
    loaded.push(harness.currentUrl());
  }

  assert.deepEqual(new Set(loaded), new Set([harness.site.url.href]));
  assert.deepEqual(harness.opener.links, []);
});

test("tells when the page is closed", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const closed = [harness.page.isClosed];

  await harness.page.close();

  closed.push(harness.page.isClosed);
  assert.deepEqual(closed, [false, true]);
});

test("refuses a new window and opens its link in the default browser", async (t) => {
  const harness = await ProductViewHarness.open(t);

  const refused = await harness.runInPage(`window.open(${JSON.stringify(blockedPage)}) === null`);

  assert.equal(refused, true);
  assert.equal(await harness.opener.firstLink(), blockedPage);
  assert.deepEqual(harness.opener.links, [blockedPage]);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages.join("\n"), /blocked\.invalid/);
});

// A page can open a sign-in window only on a sign-in host of its product (plan of more AI products, rule 13, ticket T26).
test("refuses a new window for the host of the AI product, and opens its link in the default browser", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const otherPage = harness.site.page("/other");

  const refused = await harness.runInPage(`window.open(${JSON.stringify(otherPage.href)}) === null`);

  assert.equal(refused, true);
  assert.equal(await harness.opener.firstLink(), otherPage.href);
  assert.deepEqual(harness.opener.links, [otherPage.href]);
  assert.deepEqual(harness.messages, [`Lucidio refused a new window for ${harness.site.url.host}, and sent the link to the default browser.`]);
});

test("keeps a navigation to another host out of the app, and opens it in the default browser", async (t) => {
  const harness = await ProductViewHarness.open(t);

  await harness.startNavigation(new URL(blockedPage));

  assert.equal(await harness.opener.firstLink(), blockedPage);
  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages.join("\n"), /blocked\.invalid/);
});

test("keeps a redirect to another host out of the app, and opens it in the default browser", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const redirect = harness.site.page(`/redirect?to=${encodeURIComponent(blockedPage)}`);

  await harness.startNavigation(redirect);

  assert.equal(await harness.opener.firstLink(), blockedPage);
  assert.equal(harness.currentUrl(), harness.site.url.href);
});

test("keeps a link to the host of another AI product out of the app, and opens it in the default browser, also as a new window (plan of more AI products, rule 8)", async (t) => {
  // The page of a product, and another product, which a page of the app can show. The two are on 127.0.0.1, with other ports.
  const harness = await ProductViewHarness.open(t);
  const other = await ClaudeTestSite.start();
  t.after(() => other.close());
  const otherPage = new URL("/?from=link", other.url);
  const clickLink = (target: string): Promise<unknown> =>
    harness.runInPage(`{ const link = document.createElement("a"); link.href = ${JSON.stringify(otherPage.href)}; link.target = ${JSON.stringify(target)}; document.body.append(link); link.click(); }`);

  await clickLink("_self");
  assert.equal(await harness.opener.firstLink(), otherPage.href);
  await clickLink("_blank");
  await Poll.until("second link in the default browser", () => (harness.opener.links.length === 2 ? true : undefined));

  assert.deepEqual(harness.opener.links, [otherPage.href, otherPage.href]);
  assert.equal(harness.currentUrl(), harness.site.url.href);
  assert.deepEqual(other.receivedRequests(), []);
  assert.equal(harness.messages.length, 2);
});

test("keeps navigations to the AI product and its sign-in hosts in the app", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const otherPage = harness.site.page("/other");

  await harness.navigate(otherPage);
  assert.equal(harness.currentUrl(), otherPage.href);
  await harness.navigate(harness.signInPage);
  assert.equal(harness.currentUrl(), harness.signInPage.href);

  assert.deepEqual(harness.opener.links, []);
  assert.deepEqual(harness.messages, []);
});

test("keeps a navigation to a sign-in host in the app, also when the product gives the host in capital letters", async (t) => {
  const harness = await ProductViewHarness.open(t, { capitalSignInHost: true });

  await harness.startNavigation(harness.signInPage);

  // The page goes to the sign-in page, or the app sends the link to the default browser.
  await Poll.until("navigation to the sign-in page, or link to the default browser", () => (harness.currentUrl() === harness.signInPage.href || harness.opener.links.length > 0 ? true : undefined));
  assert.equal(harness.currentUrl(), harness.signInPage.href);
  assert.deepEqual(harness.opener.links, []);
});

test("keeps DevTools closed", async (t) => {
  const harness = await ProductViewHarness.open(t);
  const contents = harness.page.webContents;
  const opened = once(contents, "devtools-opened").then(() => true);

  contents.openDevTools({ mode: "detach" });

  assert.equal(await Promise.race([opened, delay(1_000, false)]), false);
  assert.equal(contents.isDevToolsOpened(), false);
});
