import assert from "node:assert/strict";
import { test } from "node:test";
import { DevelopmentRun } from "../fixtures/macos-release/development-run.ts";
import { FakeAfterHooks, FakeCommand, FakeRunParts } from "../fixtures/macos-release/fake-run-parts.ts";

// The Mac test of `bun run app` (rule 25 of the macOS plan) starts the
// command, which starts the app. At the end of the test, it stops them
// (ticket ER26 of the engineering review). Other sessions can run checks and
// apps on the same Mac. Thus the test stops a process only when it knows that
// the test started it: a process ID alone is not enough, because the system
// can give the same ID to a new process. These tests have no outcome for the
// employee, so they are the specification. They use a fake process table,
// which sends no signal, and fake test sites, data folder and command.

/** The name of each test of the specification starts with this title. */
const title = "The Mac tests stop only their own processes";

/** The app ends, and the system gives its ID to a process of another session. */
function giveTheIdOfTheAppToAnotherProcess(parts: FakeRunParts): void {
  parts.processes.end(FakeRunParts.appPid);
  parts.processes.start(FakeRunParts.appPid, { parent: 1, started: "Thu Dec 17 10:00:05 2026", command: "/usr/bin/caffeinate" });
}

/** The process of another session with the ID of the app got no signal, and still runs. */
function assertTheOtherProcessRuns(parts: FakeRunParts): void {
  assert.equal(parts.log.includes(`SIGKILL to ${FakeRunParts.appPid}`), false, parts.log.join("\n"));
  assert.equal(parts.processes.runs(FakeRunParts.appPid), true);
}

test(`${title}: at the end of a test, the command gets SIGTERM and gives it to the app, and no process gets SIGKILL`, async () => {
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
    "close the Claude site",
    "close the ChatGPT site",
    "remove the data folder",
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
  assert.equal(parts.processes.runs(FakeCommand.pid), false, "The command gets SIGKILL after the wait.");
});

test(`${title}: a process that has the ID of a child, but not the command as its parent, when the test first reads it, gets no signal`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  await DevelopmentRun.start(hooks, parts);
  // Right after pgrep gives the app as a child, the app ends, and the system gives its ID to a process of another session.
  parts.processes.afterChildren = () => {
    giveTheIdOfTheAppToAnotherProcess(parts);
    parts.processes.afterChildren = () => undefined;
  };
  // The command ends at SIGTERM.
  parts.atSigterm = () => parts.processes.end(FakeCommand.pid);

  await hooks.end();

  assertTheOtherProcessRuns(parts);
});

test(`${title}: a child that lives longer than its command gets SIGKILL, also when the test did not find the app`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  // The command ends at SIGTERM, but does not give the signal to its app.
  parts.atSigterm = () => parts.processes.end(FakeCommand.pid);
  await DevelopmentRun.start(hooks, parts);

  await hooks.end();

  assert.deepEqual(parts.log.slice(parts.log.indexOf("SIGTERM to the command")), [
    "SIGTERM to the command",
    `SIGKILL to ${FakeRunParts.appPid}`,
    "close the Claude site",
    "close the ChatGPT site",
    "remove the data folder",
  ]);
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

  assert.deepEqual(parts.log.slice(parts.log.indexOf("start the command")), [
    "start the command",
    `SIGKILL to ${FakeRunParts.appPid}`,
    "close the Claude site",
    "close the ChatGPT site",
    "remove the data folder",
  ]);
});

test(`${title}: when the stop fails, the test sites still close and the data folder goes, and then the error of the stop comes`, async () => {
  const parts = new FakeRunParts();
  const hooks = new FakeAfterHooks();
  await DevelopmentRun.start(hooks, parts);
  parts.processes.failReads = true;

  await assert.rejects(hooks.end(), { message: "The fake pgrep failed." });

  assert.deepEqual(parts.log.slice(parts.log.indexOf("start the command")), ["start the command", "close the Claude site", "close the ChatGPT site", "remove the data folder"]);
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
