import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { InstallCheck } from "../fixtures/macos-install-check/install-check.ts";
import { InstallCheckArguments } from "../fixtures/macos-install-check/install-check-arguments.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";

// The arguments of the helper of the install check (work item 5 of the
// macOS plan): one command, and for watch the option --seconds.

test("reads each command, and the seconds of watch with 300 as the default", () => {
  for (const command of ["state", "aside", "back", "try-app", "try-policy", "dev-settings", "install-log"]) {
    assert.deepEqual({ ...InstallCheckArguments.read([command]) }, { command, seconds: 300 });
  }
  assert.deepEqual({ ...InstallCheckArguments.read(["watch"]) }, { command: "watch", seconds: 300 });
  assert.deepEqual({ ...InstallCheckArguments.read(["watch", "--seconds", "60"]) }, { command: "watch", seconds: 60 });
  assert.deepEqual({ ...InstallCheckArguments.read(["watch", "--seconds=3600"]) }, { command: "watch", seconds: 3600 });
});

test("refuses no command, an unknown command, two commands, --seconds with another command, and wrong seconds", () => {
  assert.throws(() => InstallCheckArguments.read([]), /Give one command\./);
  assert.throws(() => InstallCheckArguments.read(["install"]), /The command install is not known\./);
  assert.throws(() => InstallCheckArguments.read(["state", "back"]), /Only watch has an option, --seconds\./);
  assert.throws(() => InstallCheckArguments.read(["state", "--seconds", "60"]), /Only watch has an option, --seconds\./);
  for (const seconds of ["0", "3601", "1.5", "x"]) assert.throws(() => InstallCheckArguments.read(["watch", "--seconds", seconds]), /--seconds must be a whole number of seconds from 1 to 3600\./);
  assert.match(InstallCheckArguments.usage, /^Usage: node dist\/test\/manual\/macos-install-check\.js <command>/);
});

test("refuses to run as root, and changes nothing", async () => {
  const files = new FakeInstallCheckFiles().folder("/Users/employee/Library/Application Support/Lucidio");
  const output = new RecordingLines();
  const commands = new FakeCommands();
  const check = new InstallCheck({
    files,
    commands,
    paths: new InstallCheckPaths("/Users/employee"),
    console: output,
    now: () => new Date("2026-12-09T10:15:00.000Z"),
    account: { uid: 0, groups: [0] },
    wait: () => Promise.resolve(),
    signal: new AbortController().signal,
    placeholderKey: "0".repeat(64),
  });

  assert.equal(await check.run(InstallCheckArguments.read(["aside"])), 1);

  assert.deepEqual(output.lines, ["Do not run the helper as root or with sudo. The check needs the employee, with no sudo."]);
  assert.deepEqual(commands.calls, []);
  assert.deepEqual(files.changes, []);
});
