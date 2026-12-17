import assert from "node:assert/strict";
import { test } from "node:test";
import { MacAppStartup } from "../fixtures/mac-app-startup.ts";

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
