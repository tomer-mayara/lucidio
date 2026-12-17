import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { supportedMacApps } from "../../src/lucidio-app/shell/mac-app-catalog.ts";
import type { MacAppIdentity, MacDiscovery } from "../../src/lucidio-app/shell/mac-app-launch.ts";
import { MacAppLauncher } from "../../src/lucidio-app/shell/mac-app-launcher.ts";
import { ProductBarPage } from "../../src/lucidio-app/shell/product-bar-page.ts";
import { FakeMacTools } from "../fixtures/fake-mac-tools.ts";
import { MacAppStartup } from "../fixtures/mac-app-startup.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

/** The real launcher, with fake tools that find each Mac app of the catalog. The check of `stalling` gives no result. */
function installedMacApps(t: TestContext, stalling?: MacAppIdentity) {
  const folder = TemporaryFolder.create(t);
  const tools = new FakeMacTools();
  for (const app of supportedMacApps) tools.install(folder, app, { stalls: app === stalling });
  const discovery: MacDiscovery = (apps, report) => MacAppLauncher.discover(apps, { folders: [folder], tools, report });
  return { tools, discovery };
}

test("startup shares one Mac launcher across windows and adds the picker to View for one web product", async () => {
  const startup = new MacAppStartup();
  await startup.open();
  startup.newWindow();

  assert.equal(startup.windows.length, 2);
  for (const window of startup.windows) {
    assert.equal(window.macApps, startup.apps);
    assert.deepEqual(window.offered.map(({ product }) => product.id), ["claude-webapp"]);
  }
  assert.deepEqual(startup.viewLabels(), ["Switch Agent…", "Claude (Web)"]);
  assert.equal(startup.discoveries, 1);
  assert.deepEqual(startup.apps.opened, []);
  assert.deepEqual(startup.diagnostics, []);
});

for (const [platform, recordsTraffic] of [["linux", false], ["win32", false], ["darwin", true]] as const) {
  test(`startup skips Mac discovery on ${platform}${recordsTraffic ? " during traffic recording" : ""}`, async () => {
    const startup = new MacAppStartup();
    await startup.open(platform, recordsTraffic);

    assert.equal(startup.discoveries, 0);
    assert.equal(startup.windows.length, 1);
    assert.equal(startup.windows[0].macApps, undefined);
    assert.deepEqual(startup.viewLabels(), []);
    assert.deepEqual(startup.diagnostics, []);
  });
}

test("a discovery failure starts Web alone and reports no path or command output", async () => {
  const startup = new MacAppStartup();
  startup.failure = new Error("/private/Claude.app: private command output");
  await startup.open();

  assert.equal(startup.discoveries, 1);
  assert.equal(startup.windows.length, 1);
  assert.deepEqual(startup.windows[0].offered.map(({ product }) => product.id), ["claude-webapp"]);
  assert.equal(startup.windows[0].macApps, undefined);
  assert.deepEqual(startup.viewLabels(), []);
  assert.deepEqual(startup.diagnostics, [["mac-app", { reason: "discovery-failed" }]]);
});

test("a Mac app whose check gives no result is reported by its ID, and the other Mac app still starts", async (t) => {
  const [chatGpt, claude] = supportedMacApps;
  const { tools, discovery } = installedMacApps(t, chatGpt);
  const startup = new MacAppStartup();
  startup.discovery = discovery;

  await startup.open();

  assert.equal(startup.windows.length, 1);
  assert.deepEqual(startup.windows[0].macApps?.offered.map(({ id }) => id), [claude.id]);
  assert.deepEqual(startup.viewLabels(), ["Switch Agent…", "Claude (Web)"]);
  assert.deepEqual(startup.diagnostics, [["mac-app", { id: chatGpt.id, reason: "discovery-failed" }]]);
  // Startup checks the signature and the signer of each app, but not its resources.
  const checks = tools.commands.filter(([program]) => program === "/usr/bin/codesign");
  assert.equal(checks.length, 2);
  assert.ok(checks.every((command) => command.includes("--ignore-resources")), "Startup checked the resources.");
});

test("a packaged start with today's catalog offers no Mac app and no picker for one web product", async (t) => {
  const startup = new MacAppStartup();
  startup.packaged = true;
  startup.discovery = installedMacApps(t).discovery;

  await startup.open();

  assert.equal(startup.windows.length, 1);
  const [{ offered, macApps, recordsTraffic }] = startup.windows;
  assert.deepEqual(offered.map(({ product }) => product.id), ["chatgpt-webapp"]);
  // The window decides with the same rule whether it shows the bar.
  assert.equal(ProductBarPage.hasPicker(offered.length, macApps?.offered.length, recordsTraffic), false);
  assert.equal(macApps, undefined);
  assert.deepEqual(startup.viewLabels(), []);
  assert.equal(startup.discoveries, 0);
  assert.deepEqual(startup.diagnostics, []);
});

test("a development start offers both Mac apps of today's catalog", async (t) => {
  const startup = new MacAppStartup();
  startup.discovery = installedMacApps(t).discovery;

  await startup.open();

  assert.deepEqual(startup.windows[0].macApps?.offered.map(({ id }) => id), ["chatgpt-mac", "claude-mac"]);
  assert.deepEqual(startup.viewLabels(), ["Switch Agent…", "Claude (Web)"]);
});

test("a packaged start offers a released Mac app, and not a development Mac app", async (t) => {
  const [chatGpt, claude] = supportedMacApps;
  const startup = new MacAppStartup();
  startup.packaged = true;
  startup.macCatalog = [{ ...chatGpt, availability: "released" }, claude];
  startup.discovery = installedMacApps(t).discovery;

  await startup.open();

  const [{ offered, macApps }] = startup.windows;
  assert.deepEqual(offered.map(({ product }) => product.id), ["chatgpt-webapp"]);
  assert.deepEqual(macApps?.offered.map(({ id }) => id), ["chatgpt-mac"]);
  assert.deepEqual(startup.viewLabels(), ["Switch Agent…", "ChatGPT (Web)"]);
});

for (const result of ["succeeds", "fails"]) {
  test(`quit during discovery prevents the first menu and window when discovery ${result}`, async () => {
    const startup = new MacAppStartup();
    const discovery = Promise.withResolvers<void>();
    startup.discoveryWait = discovery.promise;
    if (result === "fails") startup.failure = new Error("Discovery failed");
    const release = startup.output.holdClose();
    const opening = startup.open();
    assert.equal(startup.discoveries, 1);

    startup.app.quit();
    discovery.resolve();
    await opening;
    assert.equal(startup.output.closes, 1);
    assert.equal(startup.app.ended, false);
    assert.equal(startup.hasMenu, false);
    assert.equal(startup.windows.length, 0);

    release();
    await startup.app.waitForEnd();
  });
}
