import assert from "node:assert/strict";
import { After, Given, Then, When, setDefaultTimeout, type World } from "@cucumber/cucumber";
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

Given("the employee signed in to the AI product in the Lucidio app", async function (this: BrowserCaptureWorld) {
  this.site = await TestSite.start();
  this.app = await LucidioAppDriver.start(this.site.url);
  const page = await this.app.startPage();
  await page.getByRole("button", { name: TestSite.signInButton }).click();
  await page.getByText(TestSite.signedInText, { exact: true }).waitFor();
});

When("the employee restarts the Lucidio app", async function (this: BrowserCaptureWorld) {
  assert.ok(this.app, "The app did not start");
  await this.app.restart();
});

Then("the app shows the start page of the AI product", async function (this: BrowserCaptureWorld) {
  assert.ok(this.app, "The app did not start");
  const page = await this.app.startPage();
  assert.equal(await page.title(), TestSite.startPageTitle);
  assert.equal(await page.locator("h1").textContent(), TestSite.startPageText);
  assert.equal(await this.app.visibleWindowCount(), 1);
});

Then("the AI product shows that the employee is signed in", async function (this: BrowserCaptureWorld) {
  assert.ok(this.app, "The app did not start");
  const page = await this.app.startPage();
  assert.equal(await page.getByRole("status").textContent(), TestSite.signedInText);
});

After(async function (this: BrowserCaptureWorld) {
  await this.app?.close();
  await this.site?.close();
});
