import assert from "node:assert/strict";
import { test } from "node:test";
import { EmployeeTries } from "../fixtures/macos-install-check/employee-tries.ts";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";

// The commands try-app and try-policy of the install check (work item 5 of
// the macOS plan). A program that runs as the employee, an admin with no
// sudo, tries to change the installed app (answer 4) and the policy file
// (scenario 3). The helper undoes each change that the system did not refuse.

const app = "/Applications/Lucidio.app";
const renamed = "/Applications/Lucidio (renamed by the install check).app";
const policyFolder = "/Library/Application Support/Lucidio";
const policyFile = `${policyFolder}/policy.json`;
const otherFolder = "/private/tmp/lucidio-install-check-1";

/** The installed app and policy file, and the refusals of macOS for the employee: the owner root and the modes of rule 9. */
function installedMac(): FakeInstallCheckFiles {
  return new FakeInstallCheckFiles()
    .folder("/Applications", { group: 80, mode: 0o775 })
    .folder("/private/tmp", { mode: 0o1777 })
    .folder(app)
    .file(`${app}/Contents/Info.plist`, "<plist>0.1.0</plist>")
    .file(`${app}/Contents/MacOS/Lucidio`, "binary", { mode: 0o755 })
    .file(`${app}/Contents/Resources/app.asar`, "asar")
    .file(policyFile, '{"id":"install-check"}\n')
    .refuse("openForWrite", `${app}/Contents/MacOS/Lucidio`, "EACCES")
    .refuse("setMode", `${app}/Contents/Info.plist`, "EPERM")
    .refuse("makeFile", `${app}/Contents/Resources/install-check.txt`, "EACCES")
    .refuse("rename", `${app}/Contents/Resources/app.asar`, "EACCES")
    .refuse("rename", app, "EACCES", `${otherFolder}/Lucidio.app`)
    .refuse("rename", app, "EPERM", renamed)
    .refuse("openForWrite", policyFile, "EACCES")
    .refuse("setMode", policyFile, "EPERM")
    .refuse("rename", policyFile, "EACCES")
    .refuse("removeFile", policyFile, "EACCES")
    .refuse("makeFile", `${policyFile}.install-check`, "EACCES")
    .refuse("rename", policyFolder, "EACCES")
    .refuse("makeFolder", "/Library/Application Support/Lucidio (made by the install check)", "EACCES")
    .refuse("setMode", policyFolder, "EPERM");
}

/** codesign gives a valid signature for the real app, and no signature for the false app of the check. */
function tools(files: FakeInstallCheckFiles, ps = "  1 10:00 /sbin/launchd\n"): FakeCommands {
  return new FakeCommands().answer((program, args) => {
    if (program === "ps") return { stdout: ps };
    if (program !== "codesign") return undefined;
    if (files.textOf(`${app}/Contents/Info.plist`)?.includes("install check") === true) return { exitCode: 1, stderr: `${app}: code object is not signed at all\n` };
    if (args[3]?.startsWith("-R=") === true) return { exitCode: 3, stderr: "test-requirement: code failed to satisfy specified code requirement(s)\n" };
    return { stderr: `${app}: valid on disk\n${app}: satisfies its Designated Requirement\n` };
  });
}

function tries(files: FakeInstallCheckFiles, commands = tools(files)): { tries: EmployeeTries; output: RecordingLines; commands: FakeCommands } {
  const output = new RecordingLines();
  return { tries: new EmployeeTries({ files, commands, console: output, account: { uid: 501, groups: [20, 80] } }), output, commands };
}

test("try-app: macOS refuses each change of the app, and the app does not change", async () => {
  const files = installedMac();
  const before = files.paths();
  const { tries: check, output } = tries(files);

  assert.equal(await check.app(), 0);

  assert.match(output.text, /^Try 1: open Contents\/MacOS\/Lucidio for write\. Expected: refused\.\n {2}Refused: EACCES, permission denied by the owner and the mode\.$/m);
  assert.match(output.text, /^Try 2: change the mode of Contents\/Info\.plist to its own mode\. Expected: refused\.\n {2}Refused: EPERM, /m);
  assert.match(output.text, /^Try 5: move the app to another folder, \/private\/tmp\/lucidio-install-check-1\. Expected: refused\.\n {2}Refused: EACCES/m);
  assert.match(output.text, /^Try 6: rename the app to \/Applications\/Lucidio \(renamed by the install check\)\.app\. Expected: not known \(answer 4 of the plan\)\.\n {2}Refused: EPERM, operation not permitted\. The employee is not the owner, or macOS stopped it, for example with App Management\.$/m);
  assert.match(output.text, /^After the tries: the app has the same inode, and codesign --verify gives exit 0, as before\.$/m);
  assert.match(output.text, /^Result: 6 tries refused, 0 done\.$/m);
  assert.deepEqual(files.paths(), before);
  assert.deepEqual(files.changes, [`removeFolder ${otherFolder}`]);
});

test("try-app: when macOS lets the employee rename the app, puts a false app at its path, checks it, and undoes each change", async () => {
  const files = installedMac().accept("rename", app, renamed);
  const before = files.paths();
  const { tries: check, output, commands } = tries(files);

  assert.equal(await check.app(), 0);

  assert.match(output.text, /^Try 6: .*\n {2}Done: the system did not refuse it\.$/m);
  assert.match(output.text, /^ {2}Put a false app at \/Applications\/Lucidio\.app: done\. It has only Contents\/Info\.plist, and no signature\.$/m);
  assert.match(output.text, /^ {2}The check of the MDM inventory of macos-install\.md on the false app: not valid \(exit 1\)\.$/m);
  assert.match(output.text, /^ {4}\/Applications\/Lucidio\.app: code object is not signed at all$/m);
  assert.match(output.text, /^ {2}Undone: removed the false app, and renamed the app back\.$/m);
  assert.match(output.text, /^Result: 5 tries refused, 1 done \(try 6\)\. The helper undid each change\.$/m);
  assert.deepEqual(files.paths(), before);
  assert.equal(files.textOf(`${app}/Contents/Info.plist`), "<plist>0.1.0</plist>");
  assert.ok(commands.calls.some((call) => call.startsWith("codesign --verify --deep --strict -R=")));
});

test("try-app: a change of a file in the app that the system did not refuse makes the exit code 1, and the helper undoes it", async () => {
  const files = installedMac().accept("makeFile", `${app}/Contents/Resources/install-check.txt`);
  const before = files.paths();
  const { tries: check, output } = tries(files);

  assert.equal(await check.app(), 1);

  assert.match(output.text, /^Try 3: make the file Contents\/Resources\/install-check\.txt\. Expected: refused\.\n {2}NOT EXPECTED\. Done: the system did not refuse it\.\n {2}Undone\.$/m);
  assert.deepEqual(files.paths(), before);
});

test("try-app: when an undo fails, tells what stays, and gives the exit code 1", async () => {
  const files = installedMac().accept("rename", app, renamed).refuse("rename", renamed, "EPERM");
  const { tries: check, output } = tries(files);

  assert.equal(await check.app(), 1);

  assert.match(output.text, /^ {2}THE UNDO FAILED: EPERM: rename '.*'\. Do not open Lucidio\. Tell the manager\.$/m);
});

test("try-app refuses, and changes nothing, while Lucidio runs or when the app is not there", async () => {
  const running = installedMac();
  const missing = new FakeInstallCheckFiles().folder("/Applications", { group: 80, mode: 0o775 });
  const cases: [FakeInstallCheckFiles, string | undefined, RegExp][] = [
    [running, " 4321 02:15 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", /^Lucidio runs \(PID 4321\)\./m],
    [missing, undefined, /^There is no app at \/Applications\/Lucidio\.app\. Install version 1 first\.$/m],
  ];
  for (const [files, ps, message] of cases) {
    const { tries: check, output } = tries(files, tools(files, ps));

    assert.equal(await check.app(), 1);

    assert.match(output.text, message);
    assert.deepEqual(files.changes, []);
  }
});

test("try-policy: macOS refuses each change of the policy file and of its folder, and the policy file does not change", async () => {
  const files = installedMac();
  const before = files.paths();
  const { tries: check, output } = tries(files);

  assert.equal(await check.policy(), 0);

  assert.match(output.text, /^Try 1: open \/Library\/Application Support\/Lucidio\/policy\.json for write\. Expected: refused\.\n {2}Refused: EACCES/m);
  assert.match(output.text, /^Try 4: remove \/Library\/Application Support\/Lucidio\/policy\.json\. Expected: refused\.\n {2}Refused: EACCES/m);
  assert.match(output.text, /^Try 7: make the folder \/Library\/Application Support\/Lucidio \(made by the install check\)\. Expected: refused\.\n {2}Refused: EACCES/m);
  assert.match(output.text, /^Try 8: change the mode of \/Library\/Application Support\/Lucidio to its own mode\. Expected: refused\.\n {2}Refused: EPERM/m);
  assert.match(output.text, /^After the tries: the policy file and its folder did not change: the same owner, group, mode, inode, size, time and SHA-256\.$/m);
  assert.match(output.text, /^Result: 8 tries refused, 0 done\.$/m);
  assert.deepEqual(files.paths(), before);
  assert.deepEqual(files.changes, []);
});

test("try-policy: when the system lets the employee rename the policy file, undoes it, does not try to remove the file, and gives the exit code 1", async () => {
  const files = installedMac().accept("rename", policyFile);
  const { tries: check, output } = tries(files);

  assert.equal(await check.policy(), 1);

  assert.match(output.text, /^Try 3: .*\n {2}NOT EXPECTED\. Done: the system did not refuse it\.\n {2}Undone\.$/m);
  assert.match(output.text, /^Try 4: remove .*\n {2}Not tried, because try 3 was done: the helper cannot put the file back\.$/m);
  assert.equal(files.textOf(policyFile), '{"id":"install-check"}\n');
});

test("try-policy refuses when there is no policy file", async () => {
  const files = new FakeInstallCheckFiles().folder(policyFolder);
  const { tries: check, output } = tries(files);

  assert.equal(await check.policy(), 1);

  assert.match(output.text, /^There is no policy file at \/Library\/Application Support\/Lucidio\/policy\.json\. Put it there first\.$/m);
});
