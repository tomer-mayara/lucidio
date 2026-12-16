import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { DevelopmentApp } from "../../src/macos-release/development-app.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";
import { FakeElectronApp } from "../fixtures/macos-release/fake-electron-app.ts";
import { ReleaseFiles } from "../fixtures/macos-release/release-files.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// DevelopmentApp gives the program that `bun run app` starts (rule 25 of the
// macOS plan, work item 10). On a Mac, it is the program in a copy of the
// Electron.app of node_modules, with the name "Lucidio". These tests use a
// small fake Electron.app, a cache folder in a temporary folder, and fake
// commands in the place of plutil. The interface test runs the real plutil.

/** The version of Electron of the tests: the name of the folder of the copy. */
const version = "45.5.0";

/** A call of plutil: its arguments, and what was on the disk at the time of the call. */
interface PlutilCall {
  readonly args: readonly string[];
  /** True when the property list of the call was there. */
  readonly plistThere: boolean;
  /** True when the folder of the Electron version was there. */
  readonly versionFolderThere: boolean;
}

/** A DevelopmentApp on this system, with a fake Electron.app, a cache folder in a temporary folder, and fake commands with no answer. */
function bench(t: TestContext, platform: NodeJS.Platform = "darwin") {
  const electron = FakeElectronApp.create(t);
  const cacheFolder = join(TemporaryFolder.create(t), "lucidio-development");
  const commands = new FakeCommands();
  const lines: string[] = [];
  const app = new DevelopmentApp({ electron: { version, program: electron.program }, cacheFolder, platform, commands, log: (line) => lines.push(line) });
  /** The copy that `bun run app` starts: `<cache folder>/<Electron version>/Electron.app`. */
  const copy = join(cacheFolder, version, "Electron.app");
  return { app, electron, cacheFolder, commands, lines, copy, copyProgram: join(copy, "Contents", "MacOS", "Electron") };
}

test("on a Mac, makes the copy when it is not there: it copies Electron.app to a temporary folder next to the folder of the Electron version, sets the two names with plutil, and then renames the temporary folder", async (t) => {
  const { app, electron, cacheFolder, commands, lines, copy, copyProgram } = bench(t);
  const calls: PlutilCall[] = [];
  commands.answer((program, args) => {
    if (program !== "plutil") return undefined;
    calls.push({ args: [...args], plistThere: existsSync(args.at(-1) ?? ""), versionFolderThere: existsSync(join(cacheFolder, version)) });
    return {};
  });

  assert.equal(await app.program(), copyProgram);

  const plist = calls[0]?.args.at(-1) ?? "";
  const temporary = dirname(dirname(dirname(plist)));
  assert.equal(dirname(temporary), cacheFolder);
  assert.deepEqual(
    calls.map((call) => call.args),
    [
      ["-replace", "CFBundleName", "-string", "Lucidio", join(temporary, "Electron.app", "Contents", "Info.plist")],
      ["-replace", "CFBundleDisplayName", "-string", "Lucidio", join(temporary, "Electron.app", "Contents", "Info.plist")],
    ],
  );
  assert.deepEqual(
    calls.map((call) => [call.plistThere, call.versionFolderThere]),
    [
      [true, false],
      [true, false],
    ],
    "plutil changed the copy in the temporary folder, before the rename",
  );
  assert.deepEqual(readdirSync(cacheFolder), [version]);
  assert.deepEqual(readdirSync(copy, { recursive: true }).sort(), readdirSync(electron.app, { recursive: true }).sort());
  for (const [link, target] of Object.entries(FakeElectronApp.links)) assert.equal(readlinkSync(join(copy, link)), target, link);
  assert.deepEqual(readFileSync(copyProgram), readFileSync(electron.program));
  assert.deepEqual(lines, [`Made a copy of Electron with the name "Lucidio" for bun run app: ${copy}`]);
});

test("on a Mac, uses the copy when the folder of the Electron version is there, and runs no program", async (t) => {
  const { app, commands, lines, copy, copyProgram } = bench(t);
  mkdirSync(join(copy, "Contents", "MacOS"), { recursive: true });

  assert.equal(await app.program(), copyProgram);
  assert.deepEqual(commands.calls, []);
  assert.deepEqual(lines, []);
});

test("on a Mac, uses the copy of another start that renamed its folder first, and deletes its own temporary folder", async (t) => {
  const { app, cacheFolder, commands, lines, copy, copyProgram } = bench(t);
  commands.answer((program) => {
    if (program !== "plutil") return undefined;
    // While this start runs plutil, the other start renames the folder of its complete copy.
    mkdirSync(join(copy, "Contents"), { recursive: true });
    writeFileSync(join(copy, "Contents", "other-start.txt"), "The copy of the other start.\n");
    return {};
  });

  assert.equal(await app.program(), copyProgram);
  assert.deepEqual(readdirSync(cacheFolder), [version]);
  assert.deepEqual(readdirSync(join(copy, "Contents")), ["other-start.txt"], "this start changed the copy of the other start");
  assert.deepEqual(lines, []);
});

test("on a Mac, stops with the error of plutil when plutil cannot set a name, and leaves no copy and no temporary folder", async (t) => {
  const { app, cacheFolder, commands, lines } = bench(t);
  const error = ReleaseFiles.toolOutput("plutil-replace-not-a-plist.txt");
  commands.answer((program) => (program === "plutil" ? { exitCode: 1, stderr: error } : undefined));

  await assert.rejects(app.program(), {
    message: `Could not make the copy of Electron with the name "Lucidio" in ${join(cacheFolder, version)}. plutil -replace CFBundleName ended with the exit code 1. ${error.trim()}`,
  });
  assert.deepEqual(readdirSync(cacheFolder), []);
  assert.deepEqual(lines, []);
});

test("on a Mac, stops with the error of the copy when Electron.app is not there, and leaves no temporary folder", async (t) => {
  const { app, electron, cacheFolder, commands, lines } = bench(t);
  rmSync(electron.app, { recursive: true });

  await assert.rejects(app.program(), (error: Error) => {
    assert.match(error.message, /^Could not make the copy of Electron with the name "Lucidio" in .+\. .*ENOENT/);
    assert.ok(error.message.includes(join(cacheFolder, version)), error.message);
    return true;
  });
  assert.deepEqual(readdirSync(cacheFolder), []);
  assert.deepEqual(commands.calls, []);
  assert.deepEqual(lines, []);
});

test("on a Mac, refuses an Electron program that is not in an app bundle, and makes no copy", async (t) => {
  const program = join(TemporaryFolder.create(t), "dist", "electron");
  const cacheFolder = join(TemporaryFolder.create(t), "lucidio-development");
  const app = new DevelopmentApp({ electron: { version, program }, cacheFolder, platform: "darwin", commands: new FakeCommands(), log: () => {} });

  await assert.rejects(app.program(), { message: `The Electron program ${program} is not in an app bundle: <name>.app/Contents/MacOS/<program>.` });
  assert.equal(existsSync(cacheFolder), false);
});

test("on Linux and Windows, gives the Electron program of node_modules, and makes no copy", async (t) => {
  for (const platform of ["linux", "win32"] as const) {
    const { app, electron, cacheFolder, commands, lines } = bench(t, platform);

    assert.equal(await app.program(), electron.program, platform);
    assert.equal(existsSync(cacheFolder), false, platform);
    assert.deepEqual(commands.calls, [], platform);
    assert.deepEqual(lines, [], platform);
  }
});
