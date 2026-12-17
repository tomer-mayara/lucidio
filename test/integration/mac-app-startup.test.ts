import assert from "node:assert/strict";
import { test } from "node:test";
import { supportedMacApps } from "../../src/lucidio-app/shell/mac-app-catalog.ts";
import { MacAppLauncher } from "../../src/lucidio-app/shell/mac-app-launcher.ts";
import { FakeMacTools } from "../fixtures/fake-mac-tools.ts";
import { MacAppStartup } from "../fixtures/mac-app-startup.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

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
  const folder = TemporaryFolder.create(t);
  const tools = new FakeMacTools();
  tools.install(folder, chatGpt, { stalls: true });
  tools.install(folder, claude);
  const startup = new MacAppStartup();
  startup.discovery = (report) => MacAppLauncher.discover(supportedMacApps, { folders: [folder], tools, report });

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
