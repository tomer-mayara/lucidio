import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { session } from "electron";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import { ProductViewHarness } from "../fixtures/product-view-harness.ts";
import { ProductWindow } from "../fixtures/product-window.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

test("a product has one session for its partition, with the permission rule, and two pages get the same session", async (t) => {
  const site = await TestSite.start();
  t.after(() => site.close());
  const partition = `product-storage-test-${randomUUID()}`;

  const storage = new ProductStorage(partition, site.url);

  assert.equal(storage.session, session.fromPartition(partition));
  const pages = [ProductWindow.newPage(storage), ProductWindow.newPage(storage)];
  t.after(() => Promise.all(pages.map((page) => page.close())));
  for (const page of pages) {
    assert.equal(page.webContents.session, storage.session);
    await page.load();
    const sitePage = new TestSitePage(page.webContents);
    assert.equal(await sitePage.runInPage("Notification.requestPermission()"), "denied");
    assert.equal(await sitePage.permissionState("geolocation"), "denied");
    assert.equal(await sitePage.permissionState("clipboard-write"), "granted");
  }
});

test("refuses a permission request", async (t) => {
  const harness = await ProductViewHarness.open(t);

  assert.equal(await harness.runInPage("Notification.requestPermission()"), "denied");
});

test("refuses a permission check", async (t) => {
  const harness = await ProductViewHarness.open(t);

  assert.equal(await harness.permissionState("geolocation"), "denied");
});

test("lets the AI product write to the clipboard", async (t) => {
  const harness = await ProductViewHarness.open(t);

  assert.equal(await harness.permissionState("clipboard-write"), "granted");
});

test("does not let a sign-in host write to the clipboard", async (t) => {
  const harness = await ProductViewHarness.open(t);
  await harness.navigate(harness.signInPage);

  assert.equal(await harness.permissionState("clipboard-write"), "denied");
});
