import assert from "node:assert/strict";
import { test } from "node:test";
import { DevelopmentRun } from "../fixtures/macos-release/development-run.ts";
import { FakeAfterHooks, FakeCommand, FakeRunParts } from "../fixtures/macos-release/fake-run-parts.ts";

// The Mac test of `bun run app` (rule 25 of the macOS plan) starts the
// command, which starts the app. At the end of the test, it stops them
// (ticket ER26 of the engineering review). Other sessions can run checks and
// apps on the same Mac. Thus the test stops a process only when it knows that
// the test started it: a process ID alone is not enough, because the system
// can give the same ID to a new process. The command starts in a process
// group that the test holds until the end of the clean-up, and the last
// signal goes to that group. These tests have no outcome for the employee, so
// they are the specification. They use a fake process table, which sends no
// signal, and fake test sites, data folder and command.

/** The name of each test of the specification starts with this title. */
const title = "The Mac tests stop only their own processes";

/** The process of another session that gets the ID of the app. */
const otherProcess = "a process of another session";

/** The app ends, and the system gives its ID to a process of another session, in another process group. */
function giveTheIdOfTheAppToAnotherProcess(parts: FakeRunParts): void {
  parts.processes.end(FakeRunParts.appPid);
  parts.processes.start(FakeRunParts.appPid, { name: otherProcess, parent: 1, group: 7000 });
}

/** The process of another session with the ID of the app got no signal, and still runs. */
function assertTheOtherProcessRuns(parts: FakeRunParts): void {
  assert.equal(
    parts.log.some((line) => line.includes(otherProcess)),
    false,
    parts.log.join("\n"),
  );
  assert.equal(parts.processes.nameOf(FakeRunParts.appPid), otherProcess);
}

/** The lines of the log from "start the command". */
function fromTheCommand(parts: FakeRunParts): string[] {
  return parts.log.slice(parts.log.indexOf("start the command"));
}

/** Starts a run whose command ends at SIGTERM, but does not give the signal to its children. */
async function startARunThatLeavesTheChildren(): Promise<{ parts: FakeRunParts; hooks: FakeAfterHooks; run: DevelopmentRun }> {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  parts.atSigterm = () => parts.processes.end(FakeCommand.pid);
  return { parts, hooks, run: await DevelopmentRun.start(hooks, parts) };
}

/** The end of the log after the stop of the processes. */
const sitesAndFolder = ["close the Claude site", "close the ChatGPT site", "remove the data folder"];

test(`${title}: at the end of a test, the command gets SIGTERM and gives it to the app, and then the SIGKILL to the group reaches only the holder`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  await DevelopmentRun.start(hooks, parts);

  await hooks.end();

  assert.deepEqual(parts.log, [
    "make the data folder",
    "start the ChatGPT site",
    "start the Claude site",
    "start the command",
    "SIGTERM to the command",
    "SIGKILL to the group: the holder",
    ...sitesAndFolder,
  ]);
});

test(`${title}: a child of the command whose ID the system gave to another process gets no signal`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  // The command does not end at SIGTERM. Its app ends, and the system gives the ID of the app to a process of another session.
  parts.atSigterm = () => giveTheIdOfTheAppToAnotherProcess(parts);
  await DevelopmentRun.start(hooks, parts);

  await hooks.end();

  assertTheOtherProcessRuns(parts);
  assert.equal(parts.processes.runs(FakeCommand.pid), false, "The command gets SIGKILL with its group after the wait.");
});

test(`${title}: a process that gets the ID of the app right after a read of the test gets no signal`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  const run = await DevelopmentRun.start(hooks, parts);
  // Right after pgrep gives the app as a child, the app and the command end, and the system gives the ID of the app to a process of another session.
  parts.processes.afterScan = () => {
    parts.processes.afterScan = () => undefined;
    giveTheIdOfTheAppToAnotherProcess(parts);
    parts.processes.end(FakeCommand.pid);
  };

  await assert.rejects(run.app(), /bun run app ended, and there is no app of bun run app in LaunchServices/);
  await hooks.end();

  assertTheOtherProcessRuns(parts);
});

test(`${title}: a process that gets the ID of the app right before the SIGKILL of the clean-up gets no signal`, async () => {
  const { parts, hooks } = await startARunThatLeavesTheChildren();
  // Right before the SIGKILL, the app ends, and the system gives its ID to a process of another session.
  parts.processes.beforeKill = () => giveTheIdOfTheAppToAnotherProcess(parts);

  await hooks.end();

  assertTheOtherProcessRuns(parts);
  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGTERM to the command", "SIGKILL to the group: the holder", ...sitesAndFolder]);
});

test(`${title}: a child that lives longer than its command gets SIGKILL, also when the test did not find the app`, async () => {
  const { parts, hooks } = await startARunThatLeavesTheChildren();

  await hooks.end();

  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGTERM to the command", "SIGKILL to the group: the holder, the app", ...sitesAndFolder]);
  assert.equal(parts.processes.runs(FakeRunParts.appPid), false);
});

test(`${title}: the app that the test found gets SIGKILL when it lives longer than its command, which ended by itself`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  const run = await DevelopmentRun.start(hooks, parts);
  assert.equal((await run.app()).pid, FakeRunParts.appPid);
  // The command ends, for example after a crash, and its app still runs.
  parts.processes.end(FakeCommand.pid);

  await hooks.end();

  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGKILL to the group: the holder, the app", ...sitesAndFolder]);
});

test(`${title}: an app that starts right after a read that found no app, and whose command ends before the next read, gets SIGKILL`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  parts.appStartsLater = true;
  const run = await DevelopmentRun.start(hooks, parts);
  // Right after the first read, which finds no app, the command starts the app and ends.
  parts.processes.afterScan = () => {
    parts.processes.afterScan = () => undefined;
    parts.startApp();
    parts.processes.end(FakeCommand.pid);
  };

  await assert.rejects(run.app(), /bun run app ended, and there is no app of bun run app in LaunchServices/);
  await hooks.end();

  assert.equal(parts.processes.runs(FakeRunParts.appPid), false, parts.log.join("\n"));
  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGKILL to the group: the holder, the app", ...sitesAndFolder]);
});

test(`${title}: when a read of the process table fails after the test found the app, the command still gets SIGTERM, and the command and the app end`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  const run = await DevelopmentRun.start(hooks, parts);
  await run.app();
  parts.processes.failReads = true;

  await hooks.end();

  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGTERM to the command", "SIGKILL to the group: the holder", ...sitesAndFolder]);
  assert.equal(parts.processes.runs(FakeCommand.pid), false);
  assert.equal(parts.processes.runs(FakeRunParts.appPid), false);
});

test(`${title}: when the reads of the process table fail during the stop, each of two children that live longer than the command gets SIGKILL`, async () => {
  const { parts, hooks, run } = await startARunThatLeavesTheChildren();
  parts.startSecondChild();
  await run.app();
  parts.processes.failReads = true;

  await hooks.end();

  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGTERM to the command", "SIGKILL to the group: the holder, the app, a second child of the command", ...sitesAndFolder]);
  assert.equal(parts.processes.runs(FakeRunParts.appPid), false);
  assert.equal(parts.processes.runs(FakeRunParts.secondChildPid), false);
});

test(`${title}: when the stop fails, the command still ended, the test sites still close and the data folder goes, and then the error of the stop comes`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  await DevelopmentRun.start(hooks, parts);
  parts.processes.failGroupSignal = true;

  await assert.rejects(hooks.end(), { message: "The fake SIGKILL to the group failed." });

  assert.deepEqual(fromTheCommand(parts), ["start the command", "SIGTERM to the command", ...sitesAndFolder]);
  assert.equal(parts.processes.runs(FakeCommand.pid), false);
});

test(`${title}: when the holder of the group ended before the clean-up, no process gets a signal, the test sites close, the data folder goes, and then an error comes`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  await DevelopmentRun.start(hooks, parts);
  // Another program stops the holder. Then the group is not the test's own until the end of the clean-up.
  parts.processes.end(FakeCommand.holderPid);

  await assert.rejects(hooks.end(), { message: "The fake holder ended before the clean-up." });

  assert.deepEqual(fromTheCommand(parts), ["start the command", ...sitesAndFolder]);
});

test(`${title}: when the second test site does not start, only the first site closes and the data folder goes`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  parts.failing = "claude site";

  await assert.rejects(DevelopmentRun.start(hooks, parts), { message: "The fake Claude site did not start." });
  await hooks.end();

  assert.deepEqual(parts.log, ["make the data folder", "start the ChatGPT site", "close the ChatGPT site", "remove the data folder"]);
});

test(`${title}: when the command does not start, the test sites close and the data folder goes, and no process gets a signal`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  parts.failing = "command";

  await assert.rejects(DevelopmentRun.start(hooks, parts), { message: "The fake command did not start." });
  await hooks.end();

  assert.deepEqual(parts.log, ["make the data folder", "start the ChatGPT site", "start the Claude site", "close the Claude site", "close the ChatGPT site", "remove the data folder"]);
});
