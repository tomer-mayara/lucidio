import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { CommandRunner } from "../../src/macos-release/command-runner.ts";
import { TerminalLauncher } from "../fixtures/macos-release/terminal-launcher.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// CommandRunner runs the tools of macOS for the release (work item 4 of the
// macOS plan), for example codesign, pkgbuild and lsbom. Since rule 25, it
// also starts the app of `bun run app` in the terminal. It is the only file
// of src/macos-release/ that starts a process (the dependency rules). These
// tests run in Bun and Node, on Linux and macOS. Their real program is Bun or
// Node itself: the program that runs the test.

/**
 * The end of a program of the tests of `runInTerminal`: it ends by itself
 * after 20 seconds. Thus a program does not run long after a test that
 * failed before it sent a signal.
 */
const endAfterAWhile = "setTimeout(() => process.exit(9), 20_000);";

/** The number of listeners of SIGINT and of SIGTERM in this process. */
function signalListeners(): { SIGINT: number; SIGTERM: number } {
  return { SIGINT: process.listenerCount("SIGINT"), SIGTERM: process.listenerCount("SIGTERM") };
}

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

// runInTerminal starts the app of `bun run app` (rule 25 of the macOS plan).
// A launcher process runs it, as development-app-main.ts does. Thus a test
// can read the output that the launcher and its program share, and send a
// signal to the launcher only.

test("runInTerminal: the program writes to the output and the error output of this process, and the operation gives the exit code of the program", async (t) => {
  const script = scriptFile(t, 'process.stdout.write("Größe: 5\\n"); process.stderr.write("a warning\\n"); process.exitCode = 3;');
  const launcher = TerminalLauncher.start(process.execPath, [script]);
  t.after(() => launcher.kill());

  assert.deepEqual(await launcher.end(), { end: "exit code 3", stdout: "Größe: 5\n", stderr: "a warning\n" });
});

test("runInTerminal gives SIGINT and SIGTERM of this process to the program, and then gives the exit code of the program", async (t) => {
  for (const [signal, exitCode] of [
    ["SIGINT", 41],
    ["SIGTERM", 42],
  ] as const) {
    const script = scriptFile(t, `process.on("${signal}", () => process.exit(${exitCode})); process.stdout.write("ready\\n"); ${endAfterAWhile}`);
    const launcher = TerminalLauncher.start(process.execPath, [script]);
    t.after(() => launcher.kill());
    await launcher.waitForOutput("ready");

    launcher.signal(signal);

    assert.equal((await launcher.end()).end, `exit code ${exitCode}`, signal);
  }
});

test("runInTerminal gives the exit code 1 when a signal stopped the program", async (t) => {
  const script = scriptFile(t, `process.stdout.write("ready\\n"); ${endAfterAWhile}`);
  const launcher = TerminalLauncher.start(process.execPath, [script]);
  t.after(() => launcher.kill());
  await launcher.waitForOutput("ready");

  launcher.signal("SIGTERM");

  assert.equal((await launcher.end()).end, "exit code 1");
});

test("runInTerminal listens for SIGINT and SIGTERM only while the program runs", async (t) => {
  const script = scriptFile(t, "process.exitCode = 0;");
  const before = signalListeners();

  const running = new CommandRunner().runInTerminal(process.execPath, [script]);

  assert.deepEqual(signalListeners(), { SIGINT: before.SIGINT + 1, SIGTERM: before.SIGTERM + 1 });
  assert.equal(await running, 0);
  assert.deepEqual(signalListeners(), before);
});

test("runInTerminal rejects a program that is not there, names it, and stops to listen for the signals", async (t) => {
  const program = join(TemporaryFolder.create(t), "no-such-program");
  const before = signalListeners();

  await assert.rejects(new CommandRunner().runInTerminal(program, []), (error: unknown) => error instanceof Error && error.message.startsWith(`${program} did not start.`));
  assert.deepEqual(signalListeners(), before);
});
