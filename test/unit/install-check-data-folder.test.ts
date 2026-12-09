import assert from "node:assert/strict";
import { test } from "node:test";
import { AppProcesses } from "../fixtures/macos-install-check/app-processes.ts";
import { DataFolderMove } from "../fixtures/macos-install-check/data-folder-move.ts";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";

// The install check moves the data folder of the employee aside before the
// first install, and puts it back at the end (rule 22 of the macOS plan,
// work item 5). It never deletes a folder.

const paths = new InstallCheckPaths("/Users/employee");
const dataFolder = "/Users/employee/Library/Application Support/Lucidio";
const aside = "/Users/employee/Library/Application Support/Lucidio (before the install check)";
const checkFolder = "/Users/employee/Library/Application Support/Lucidio (install check 2026-12-09T10-15-00Z)";
const record = "/Users/employee/Library/Application Support/Lucidio install check.json";
/** The output of `ps -axo pid=,etime=,comm=` while Lucidio runs. */
const lucidioRuns = [
  "  632 10-02:34:07 /System/Library/CoreServices/loginwindow.app/Contents/MacOS/loginwindow",
  " 4321    02:15 /Applications/Lucidio.app/Contents/MacOS/Lucidio",
  " 4330    02:14 /Applications/Lucidio.app/Contents/Frameworks/Lucidio Helper (Renderer).app/Contents/MacOS/Lucidio Helper (Renderer)",
].join("\n");

function moveWith(files: FakeInstallCheckFiles, ps = "  632 10-02:34:07 /System/Library/CoreServices/loginwindow.app/Contents/MacOS/loginwindow\n"): { move: DataFolderMove; output: RecordingLines } {
  const output = new RecordingLines();
  const commands = new FakeCommands().answer((program) => (program === "ps" ? { stdout: ps } : undefined));
  const move = new DataFolderMove({ files, processes: new AppProcesses(commands), paths, console: output, now: () => new Date("2026-12-09T10:15:00.000Z") });
  return { move, output };
}

/** Asserts that the command refuses in each case with the message, and changes nothing. A case has the files, the output of ps, and the message. */
async function assertEachRefused(cases: [FakeInstallCheckFiles, string, RegExp][], command: (move: DataFolderMove) => Promise<number>): Promise<void> {
  for (const [files, ps, message] of cases) {
    const before = files.paths();
    const { move, output } = moveWith(files, ps || undefined);

    assert.equal(await command(move), 1);

    assert.match(output.text, message);
    assert.deepEqual(files.paths(), before);
    assert.deepEqual(files.changes, []);
  }
}

function employeeHome(): FakeInstallCheckFiles {
  return new FakeInstallCheckFiles().folder("/Users/employee/Library/Application Support", { owner: 501, group: 20 });
}

test("aside renames the data folder, and writes the old name, the new name and the inode in the record", async () => {
  const files = employeeHome().folder(dataFolder, { owner: 501, group: 20, mode: 0o700, inode: 7 }).file(`${dataFolder}/Cookies`, "secret");
  const { move, output } = moveWith(files);

  assert.equal(await move.aside(), 0);

  assert.equal(files.textOf(`${aside}/Cookies`), "secret");
  assert.deepEqual(JSON.parse(files.textOf(record) ?? ""), { dataFolder: { from: dataFolder, to: aside, inode: 7 } });
  assert.match(output.text, /Moved the data folder .*Lucidio to .*Lucidio \(before the install check\)\./);
});

test("aside with no data folder writes that in the record, and back then moves only the data folder of the check away", async () => {
  const files = employeeHome();

  assert.equal(await moveWith(files).move.aside(), 0);
  assert.deepEqual(JSON.parse(files.textOf(record) ?? ""), { dataFolder: { from: dataFolder, to: null, inode: null } });
  files.folder(dataFolder, { owner: 501 });
  const { move, output } = moveWith(files);

  assert.equal(await move.back(), 0);

  assert.deepEqual(files.paths().filter((path) => path.includes("Lucidio")), [checkFolder]);
  assert.match(output.text, /Moved the data folder of the check to .*\(install check 2026-12-09T10-15-00Z\)\./);
  assert.match(output.text, /There was no data folder before the check\./);
});

test("aside refuses, and changes nothing, when the new name has an entry, when the folder is already aside, or while Lucidio runs", async () => {
  const taken = employeeHome().folder(dataFolder).folder(aside);
  const already = employeeHome().folder(dataFolder).file(record, JSON.stringify({ dataFolder: { from: dataFolder, to: aside, inode: 3 } }));
  const running = employeeHome().folder(dataFolder);
  const cases: [FakeInstallCheckFiles, string, RegExp][] = [
    [taken, "", /There is already an entry at .*\(before the install check\)\. The helper does not replace it\./],
    [already, "", /The data folder is already aside.*Run back first\./],
    [running, lucidioRuns, /Lucidio runs \(PID 4321\)\. Quit it with Cmd\+Q, and run the command again\./],
  ];
  await assertEachRefused(cases, (move) => move.aside());
});

test("back moves the data folder of the check away, puts the folder of the employee back, and removes the record", async () => {
  const files = employeeHome().folder(dataFolder, { owner: 501, inode: 7 }).file(`${dataFolder}/Cookies`, "employee");
  assert.equal(await moveWith(files).move.aside(), 0);
  files.folder(dataFolder, { owner: 501 }).file(`${dataFolder}/Cookies`, "check");
  const { move, output } = moveWith(files);

  assert.equal(await move.back(), 0);

  assert.equal(files.textOf(`${dataFolder}/Cookies`), "employee");
  assert.equal(files.textOf(`${checkFolder}/Cookies`), "check");
  assert.equal(files.facts(record), undefined);
  assert.equal(files.facts(aside), undefined);
  assert.match(output.text, /Moved the data folder back to .*Lucidio\./);
});

test("back refuses, and changes nothing, with no record, when the folder aside is another folder, when the name of the check folder has an entry, or while Lucidio runs", async () => {
  const recordOf = (inode: number) => JSON.stringify({ dataFolder: { from: dataFolder, to: aside, inode } });
  const cases: [FakeInstallCheckFiles, string, RegExp][] = [
    [employeeHome().folder(dataFolder), "", /There is no record of a data folder that is aside\./],
    [employeeHome().folder(aside, { inode: 8 }).file(record, recordOf(7)), "", /is not there, or it is another folder\. The helper changes nothing\. Tell the manager\./],
    [employeeHome().file(record, recordOf(7)), "", /is not there, or it is another folder\./],
    [employeeHome().folder(aside, { inode: 7 }).folder(dataFolder).folder(checkFolder).file(record, recordOf(7)), "", /There is already an entry at .*\(install check 2026-12-09T10-15-00Z\)\./],
    [employeeHome().folder(aside, { inode: 7 }).file(record, recordOf(7)), lucidioRuns, /Lucidio runs \(PID 4321\)\./],
  ];
  await assertEachRefused(cases, (move) => move.back());
});

test("refuses a record that is not a record of the check, and changes nothing", async () => {
  for (const text of ["{", JSON.stringify({ dataFolder: { from: 3 } }), JSON.stringify([])]) {
    const files = employeeHome().folder(dataFolder).file(record, text);

    await assert.rejects(moveWith(files).move.aside(), /The record .*Lucidio install check\.json is not a record of the install check\. Tell the manager\./);
    assert.deepEqual(files.changes, []);
  }
});

test("AppProcesses gives each process of a Lucidio app, with the time since its start, and no helper process", async () => {
  const commands = new FakeCommands().answer((program, args) => (program === "ps" && args.join(" ") === "-axo pid=,etime=,comm=" ? { stdout: `${lucidioRuns}\n 4400 1-02:03:04 /tmp/x/Lucidio.app/Contents/MacOS/Lucidio\n 4500 01:00:01 /bin/zsh\n` } : undefined));

  assert.deepEqual(await new AppProcesses(commands).list(), [
    { pid: 4321, seconds: 135, path: "/Applications/Lucidio.app/Contents/MacOS/Lucidio" },
    { pid: 4400, seconds: 93_784, path: "/tmp/x/Lucidio.app/Contents/MacOS/Lucidio" },
  ]);
});
