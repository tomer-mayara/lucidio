import assert from "node:assert/strict";
import { appendFileSync, renameSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MacAppLauncher, MacToolRunner } from "../../src/lucidio-app/shell/mac-app-launcher.ts";
import { ControlledMacApp } from "../fixtures/controlled-mac-app.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

const skip = process.platform !== "darwin";

test("discovery offers only an installed app with the configured identity", { skip }, async (t) => {
  const agent = await ControlledMacApp.install(t);
  const { id, name, icon } = agent.identity;

  const apps = await MacAppLauncher.discover([
    { ...agent.identity, id: "missing", name: "Missing" },
    { ...agent.identity, id: "wrong-bundle", bundleIds: ["org.lucidio.tests.other"] },
    { ...agent.identity, id: "wrong-signature", requirement: `cdhash H"${"0".repeat(40)}"` },
    // With two IDs, the signer still applies to each of them.
    { ...agent.identity, id: "wrong-signature-two-ids", bundleIds: [...agent.identity.bundleIds, "org.lucidio.tests.other"], requirement: `cdhash H"${"0".repeat(40)}"` },
    agent.identity,
  ], { folders: [TemporaryFolder.create(t), agent.folder] });

  assert.deepEqual(apps.offered, [{ id, name, icon }]);
  assert.equal(agent.focusCount(), 0);
});

test("an entry with two bundle IDs also offers a bundle that has its second ID", { skip }, async (t) => {
  const agent = await ControlledMacApp.install(t);
  const { identity } = agent;

  const apps = await MacAppLauncher.discover([
    { ...identity, bundleIds: ["org.lucidio.tests.other", ...identity.bundleIds] },
  ], { folders: [agent.folder] });

  assert.deepEqual(apps.offered.map(({ id }) => id), [identity.id]);
});

test("an entry with two bundle IDs refuses a bundle signed with one ID that has the other in its Info.plist", { skip }, async (t) => {
  const agent = await ControlledMacApp.install(t);
  const [infoId] = agent.identity.bundleIds;
  const signedId = "org.lucidio.tests.other";
  const requirement = agent.signAs(signedId);
  // The bundle is valid. Only its signed identifier and its Info.plist ID differ.
  const facts = `-R=identifier "${signedId}" and info[CFBundleIdentifier] = "${infoId}" and ${requirement}`;
  assert.equal(await new MacToolRunner().run("/usr/bin/codesign", ["--verify", "--strict", facts, agent.path]), 0);

  const apps = await MacAppLauncher.discover([
    { ...agent.identity, bundleIds: [infoId, signedId], requirement },
  ], { folders: [agent.folder] });

  assert.deepEqual(apps.offered, []);
});

test("discovery keeps catalog order when the first app matches only in the second folder", { skip }, async (t) => {
  const systemApp = await ControlledMacApp.install(t);
  const homeApp = await ControlledMacApp.install(t);
  const apps = await MacAppLauncher.discover([
    { ...homeApp.identity, id: "home" },
    { ...systemApp.identity, id: "system" },
  ], { folders: [systemApp.folder, homeApp.folder] });

  assert.deepEqual(apps.offered.map(({ id }) => id), ["home", "system"]);
});

test("activation rechecks the original path and only rediscovery can find a moved app", { skip }, async (t) => {
  const agent = await ControlledMacApp.install(t);
  const fallback = TemporaryFolder.create(t);
  const { identity, path } = agent;
  const folders = [agent.folder, fallback];
  const apps = await MacAppLauncher.discover([identity], { folders });
  assert.equal(apps.offered.length, 1);

  const moved = join(fallback, identity.name + ".app");
  renameSync(path, moved);
  assert.equal(await apps.open(identity.id), "unavailable");
  assert.deepEqual((await MacAppLauncher.discover([identity], { folders })).offered, apps.offered);
  symlinkSync(moved, path);
  assert.equal(await apps.open(identity.id), "unavailable");

  unlinkSync(path);
  renameSync(moved, path);
  appendFileSync(join(path, "Contents/Resources/app/index.js"), "\n");
  assert.equal(await apps.open(identity.id), "unavailable");
  assert.equal(agent.focusCount(), 0);
});

test("renaming the bundle cannot substitute for its signed app name", { skip }, async (t) => {
  const agent = await ControlledMacApp.install(t);
  renameSync(agent.path, join(agent.folder, "Renamed.app"));
  const apps = await MacAppLauncher.discover([{ ...agent.identity, name: "Renamed" }], { folders: [agent.folder] });
  assert.deepEqual(apps.offered, []);
});

test("only an offered ID can open the verified app and reactivate the same process", { skip }, async (t) => {
  const agent = await ControlledMacApp.install(t);
  try {
    const apps = await MacAppLauncher.discover([agent.identity], { folders: [agent.folder] });
    for (const target of [agent.path, agent.identity.bundleIds[0], "https://example.invalid", "unlisted"]) {
      assert.equal(await apps.open(target), "unavailable");
    }
    assert.equal(agent.focusCount(), 0);
    assert.equal(await apps.open(agent.identity.id), "opened");
    const pid = await agent.waitForLaunch();
    assert.ok(pid > 0);

    const before = agent.activationCount();
    assert.equal(await apps.open(agent.identity.id), "opened");
    assert.equal(await agent.waitForActivation(before), pid);
  } finally {
    await agent.stop();
  }
});
