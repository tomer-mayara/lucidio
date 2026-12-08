import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppPackager } from "../../src/macos-release/app-packager.ts";
import { RecordingPackager } from "../fixtures/macos-release/recording-packager.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// AppPackager makes Lucidio.app from the staged app with @electron/packager,
// with no signature (work item 2 of the macOS plan). These tests check the
// options that it chooses, with a fake of packager().

/** The Electron of the repository: the version and the checksums of its ZIP files. */
const electron = { version: "45.5.0", checksums: { "electron-v45.5.0-darwin-arm64.zip": "0".repeat(64) } };

/** A staged app in a new folder, with the icon of the bundle. */
function stagedApp(t: TestContext): { folder: string; version: string } {
  const folder = TemporaryFolder.create(t);
  mkdirSync(join(folder, "assets", "icons"), { recursive: true });
  writeFileSync(join(folder, "assets", "icons", "lucidio.icns"), "icns");
  return { folder, version: "0.3.1" };
}

test("makes the app for macOS on Apple silicon, with the name, the bundle ID, the versions, the icon and the minimum macOS of the plan", async (t) => {
  const app = stagedApp(t);
  const out = TemporaryFolder.create(t);
  const packager = new RecordingPackager();

  await new AppPackager(packager).package(app, electron, out);

  assert.deepEqual(packager.calls, [
    {
      dir: app.folder,
      out,
      name: "Lucidio",
      platform: "darwin",
      arch: "arm64",
      electronVersion: "45.5.0",
      appBundleId: "ai.lucidio.app",
      appVersion: "0.3.1",
      buildVersion: "0.3.1",
      icon: join(app.folder, "assets", "icons", "lucidio.icns"),
      extendInfo: { LSMinimumSystemVersion: "13.0" },
      asar: true,
      asarIntegrityDigest: false,
      prune: false,
      junk: false,
      overwrite: true,
      download: { checksums: electron.checksums },
    },
  ]);
});

test("gives the path of Lucidio.app in the folder that @electron/packager made", async (t) => {
  const out = TemporaryFolder.create(t);

  const path = await new AppPackager(new RecordingPackager()).package(stagedApp(t), electron, out);

  assert.equal(path, join(out, "Lucidio-darwin-arm64", "Lucidio.app"));
});

test("refuses a staged app with no icon, and does not call @electron/packager", async (t) => {
  const packager = new RecordingPackager();

  await assert.rejects(new AppPackager(packager).package({ folder: TemporaryFolder.create(t), version: "0.3.1" }, electron, TemporaryFolder.create(t)), /The staged app has no assets\/icons\/lucidio\.icns\./);
  assert.deepEqual(packager.calls, []);
});

test("refuses a result with no folder, with two folders, or with no Lucidio.app in the folder", async (t) => {
  const out = TemporaryFolder.create(t);
  for (const folders of [[], [join(out, "a"), join(out, "b")]]) {
    await assert.rejects(new AppPackager(new RecordingPackager(() => folders)).package(stagedApp(t), electron, out), new RegExp(`@electron/packager made ${folders.length} app folders\\. AppPackager makes only one: macOS on Apple silicon\\.`));
  }
  await assert.rejects(new AppPackager(new RecordingPackager(() => [out])).package(stagedApp(t), electron, out), /has no Lucidio\.app\./);
});
