import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { AppProcesses } from "../fixtures/macos-install-check/app-processes.ts";
import { DataFolderMove } from "../fixtures/macos-install-check/data-folder-move.ts";
import { NodeInstallCheckFiles } from "../fixtures/macos-install-check/install-check-files.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The commands aside and back of the install check (work item 5 of the
// macOS plan) with the real file system, in a temporary home folder. Only
// `ps` is a fake: no Lucidio runs.

test("aside and back rename the data folder in a real home folder, keep each file, and leave the data folder of the check", async (t) => {
  const home = TemporaryFolder.create(t);
  const support = join(home, "Library", "Application Support");
  mkdirSync(join(support, "Lucidio", "event-log"), { recursive: true });
  writeFileSync(join(support, "Lucidio", "Cookies"), "employee");
  const files = new NodeInstallCheckFiles();
  const commands = new FakeCommands().answer((program) => (program === "ps" ? { stdout: "  1 10:00 /sbin/launchd\n" } : undefined));
  const move = new DataFolderMove({ files, processes: new AppProcesses(commands), paths: new InstallCheckPaths(home), console: new RecordingLines(), now: () => new Date("2026-12-09T10:15:00.000Z") });

  assert.equal(await move.aside(), 0);
  assert.equal(statSync(join(support, "Lucidio install check.json")).mode & 0o777, 0o600);
  mkdirSync(join(support, "Lucidio"));
  writeFileSync(join(support, "Lucidio", "Cookies"), "check");
  assert.equal(await move.back(), 0);

  assert.deepEqual(readdirSync(support).sort(), ["Lucidio", "Lucidio (install check 2026-12-09T10-15-00Z)"]);
  assert.equal(readFileSync(join(support, "Lucidio", "Cookies"), "utf8"), "employee");
  assert.deepEqual(readdirSync(join(support, "Lucidio")).sort(), ["Cookies", "event-log"]);
  assert.equal(readFileSync(join(support, "Lucidio (install check 2026-12-09T10-15-00Z)", "Cookies"), "utf8"), "check");
});
