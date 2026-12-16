import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { CommandRunner } from "../../src/macos-release/command-runner.ts";
import { DevelopmentApp } from "../../src/macos-release/development-app.ts";
import { ElectronAppCopy } from "../fixtures/macos-release/electron-app-copy.ts";
import { FakeElectronApp } from "../fixtures/macos-release/fake-electron-app.ts";
import { PackagedApp } from "../fixtures/macos-release/packaged-app.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// DevelopmentApp runs plutil of macOS (rule 25 of the macOS plan, work item
// 10). These tests make the copy of a clone of the Electron.app of
// node_modules, with the real plutil, in temporary folders. Thus they need
// macOS. `bun run check` runs them on a Mac, and Linux skips them. A clone
// of Electron.app takes about half a second, and Bun stops a test after 5
// seconds by default.

/** The tests need plutil and the Electron.app of macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs plutil and the Electron.app of macOS.", timeout: 60_000 };

/** The version of Electron of the tests: the name of the folder of the copy. */
const version = "45.5.0";

/** A DevelopmentApp on a Mac for the app `source`, with the real plutil, and the cache folder in a new temporary folder. */
function onAMac(t: TestContext, source: string) {
  const cacheFolder = join(TemporaryFolder.create(t), "lucidio-development");
  const lines: string[] = [];
  const electron = { version, program: join(source, "Contents", "MacOS", "Electron") };
  const app = new DevelopmentApp({ electron, cacheFolder, platform: "darwin", commands: new CommandRunner(), log: (line) => lines.push(line) });
  return { app, electron, cacheFolder, lines, copy: join(cacheFolder, version, "Electron.app") };
}

test('makes a copy of Electron.app in which CFBundleName and CFBundleDisplayName are "Lucidio", and changes nothing else', macOSOnly, async (t) => {
  const source = ElectronAppCopy.make(t);
  const sourcePlist = new PackagedApp(source).infoPlist();
  const sourceEntries = readdirSync(source, { recursive: true }).sort();
  const { app, electron, lines, copy } = onAMac(t, source);

  const program = await app.program();

  assert.equal(program, join(copy, "Contents", "MacOS", "Electron"));
  assert.deepEqual(new PackagedApp(copy).infoPlist(), { ...sourcePlist, CFBundleName: "Lucidio", CFBundleDisplayName: "Lucidio" });
  assert.deepEqual(readFileSync(program), readFileSync(electron.program), "the executable changed");
  assert.deepEqual(readdirSync(copy, { recursive: true }).sort(), sourceEntries);
  assert.deepEqual(new PackagedApp(source).infoPlist(), sourcePlist, "the Info.plist of the source changed");
  assert.equal(lines.length, 1);
});

test("a second start uses the copy of the first start, and does not make it again", macOSOnly, async (t) => {
  const { app, cacheFolder, lines, copy } = onAMac(t, ElectronAppCopy.make(t));
  const program = await app.program();
  const firstCopy = statSync(join(cacheFolder, version)).ino;

  assert.equal(await app.program(), program);
  assert.equal(statSync(join(cacheFolder, version)).ino, firstCopy);
  assert.equal(new PackagedApp(copy).infoPlist().CFBundleName, "Lucidio");
  assert.deepEqual(readdirSync(cacheFolder), [version]);
  assert.equal(lines.length, 1);
});

test("gives the error of plutil when Info.plist is not a property list, and leaves no copy and no temporary folder", macOSOnly, async (t) => {
  const source = FakeElectronApp.create(t);
  writeFileSync(join(source.app, "Contents", "Info.plist"), "not a property list\n");
  const { app, cacheFolder, lines } = onAMac(t, source.app);

  await assert.rejects(app.program(), /^Error: Could not make the copy of Electron with the name "Lucidio" in .+\. plutil -replace CFBundleName ended with the exit code 1\. .+Info\.plist: Property List error: /);
  assert.deepEqual(readdirSync(cacheFolder), []);
  assert.deepEqual(lines, []);
});
