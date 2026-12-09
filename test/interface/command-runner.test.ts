import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { CommandRunner } from "../../src/macos-release/command-runner.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// CommandRunner runs the tools of macOS for the release (work item 4 of the
// macOS plan), for example codesign, pkgbuild and lsbom. It is the only file
// of src/macos-release/ that starts a process (the dependency rules). These
// tests run in Bun and Node, on Linux and macOS. Their real program is Bun or
// Node itself: the program that runs the test.

/** Writes a script in a new folder, and gives its path. */
function scriptFile(t: TestContext, code: string): string {
  const path = join(TemporaryFolder.create(t), "script.js");
  writeFileSync(path, code);
  return path;
}

test("gives the exit code, the output and the error output of a program", async (t) => {
  const script = scriptFile(t, 'process.stdout.write("Größe: 5\\n"); process.stderr.write("a warning\\n"); process.exitCode = 3;');

  const result = await new CommandRunner().run(process.execPath, [script]);

  assert.deepEqual(result, { exitCode: 3, stdout: "Größe: 5\n", stderr: "a warning\n" });
});

test("gives each argument to the program as it is, with no shell", async (t) => {
  const script = scriptFile(t, "process.stdout.write(JSON.stringify(process.argv.slice(2)));");
  const args = ["Lucidio Helper (GPU).app", "'quoted'", "$HOME", "*", "one; two", ""];

  const result = await new CommandRunner().run(process.execPath, [script, ...args]);

  assert.deepEqual(JSON.parse(result.stdout), args);
});

test("gives all of a large output", async (t) => {
  const script = scriptFile(t, 'process.stdout.write("x".repeat(3_000_000));');

  const result = await new CommandRunner().run(process.execPath, [script]);

  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout.length, 3_000_000);
});

test("rejects a program that is not there, and names it", async (t) => {
  const program = join(TemporaryFolder.create(t), "no-such-program");

  await assert.rejects(new CommandRunner().run(program, []), (error: unknown) => error instanceof Error && error.message.startsWith(`${program} did not start.`));
});

test("rejects a program that a signal stops, and names the signal", async (t) => {
  const script = scriptFile(t, 'process.kill(process.pid, "SIGKILL");');

  await assert.rejects(new CommandRunner().run(process.execPath, [script]), { message: `${process.execPath} stopped with the signal SIGKILL.` });
});
