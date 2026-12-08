import assert from "node:assert/strict";
import { constants, cpSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppFuses } from "../../src/macos-release/app-fuses.ts";
import { FuseTables } from "../fixtures/macos-release/fuse-tables.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// AppFuses wraps @electron/fuses (rule 3 of the macOS plan, decision I1).
// These tests change the fuses of a copy of the Electron.app of
// node_modules. Thus they need macOS. They run in `bun run test:macos`
// (work item 4), not in `bun run check`.

/** The tests need the Electron.app of macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs macOS." };

/** A copy of the Electron.app of node_modules in a new folder. On APFS, the copy is a clone: it is fast and uses almost no space. */
function electronApp(t: TestContext): string {
  const app = join(TemporaryFolder.create(t), "Electron.app");
  cpSync(RepositoryFolder.path("node_modules", "electron", "dist", "Electron.app"), app, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
  return app;
}

test("reads the fuses of Electron 45 as Electron gives them (fact A15)", macOSOnly, async (t) => {
  const fuses = await new AppFuses(electronApp(t)).read();

  assert.deepEqual([...fuses], Object.entries(FuseTables.electronDefaults));
});

test("sets the fuses of rule 3, and reads them back", macOSOnly, async (t) => {
  const fuses = new AppFuses(electronApp(t));

  await fuses.set();

  assert.deepEqual([...(await fuses.read())], Object.entries(FuseTables.ruleThree));
});

test("refuses a path that has no Electron binary", macOSOnly, async (t) => {
  const fuses = new AppFuses(join(TemporaryFolder.create(t), "Missing.app"));

  await assert.rejects(fuses.set(), { code: "ENOENT" });
  await assert.rejects(fuses.read(), { code: "ENOENT" });
});
