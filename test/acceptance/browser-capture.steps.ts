import assert from "node:assert/strict";
import { After, Then, When, setDefaultTimeout, type World } from "@cucumber/cucumber";
import { LucidioAppDriver } from "../fixtures/lucidio-app-driver.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

// Electron needs some seconds to start, and more on a CI runner.
setDefaultTimeout(60_000);

interface BrowserCaptureWorld extends World {
  site?: TestSite;
  app?: LucidioAppDriver;
}

When("the employee starts the Lucidio app", async function (this: BrowserCaptureWorld) {
  this.site = await TestSite.start();
  this.app = await LucidioAppDriver.start(this.site.url);
});

Then("the app shows the start page of the AI product", async function (this: BrowserCaptureWorld) {
  const { site, app } = this;
  assert.ok(site && app, "The app did not start");
  const page = await app.vendorPage();
  await page.waitForURL(site.url.href, { waitUntil: "load" });
  assert.equal(await page.title(), TestSite.startPageTitle);
  assert.equal(await page.locator("h1").textContent(), TestSite.startPageText);
  assert.equal(await app.visibleWindowCount(), 1);
});

After(async function (this: BrowserCaptureWorld) {
  await this.app?.close();
  await this.site?.close();
});
