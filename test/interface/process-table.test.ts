import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { SystemProcessTable } from "../fixtures/macos-release/process-table.ts";

// SystemProcessTable reads the processes with `pgrep` and `ps`, and sends
// SIGKILL, for the stop at the end of the Mac tests (ticket ER26 of the
// engineering review). These tests run in Bun and Node, on Linux and macOS.
// Other sessions can run checks on the same computer. Thus a test sends a
// signal only to a child that it started, before the end of that child.

/** A PID that no process can have: larger than the largest PID of Linux and of macOS. */
const noProcess = 2_000_000_000;

/** Starts a child of this process that ends by itself after 20 seconds. Waits until it runs. */
async function child(t: TestContext): Promise<{ process: ChildProcess; pid: number }> {
  const started = spawn(process.execPath, ["-e", "setTimeout(() => process.exit(9), 20_000);"], { stdio: "ignore" });
  t.after(() => started.kill("SIGKILL"));
  await once(started, "spawn");
  if (started.pid === undefined) throw new Error("The child has no PID.");
  return { process: started, pid: started.pid };
}

test("SystemProcessTable gives each child of a process, and the parent, the start time and the command line of a process", async (t) => {
  const table = new SystemProcessTable();
  const { pid } = await child(t);

  assert.ok((await table.children(process.pid)).includes(pid));
  const facts = await table.facts(pid);
  assert.equal(facts?.parent, process.pid);
  assert.match(facts.started, /^\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4}$/);
  assert.match(facts.command, /setTimeout\(\(\) => process\.exit\(9\), 20_000\);/);
  assert.deepEqual(await table.facts(pid), facts, "A second reading gives the same facts.");
});

test("SystemProcessTable gives no facts and no children for a PID that no process has", async () => {
  const table = new SystemProcessTable();

  assert.equal(await table.facts(noProcess), undefined);
  assert.deepEqual(await table.children(noProcess), []);
});

test("SystemProcessTable sends SIGKILL to a process, and does nothing for a PID that no process has", async (t) => {
  const table = new SystemProcessTable();
  const { process: started, pid } = await child(t);
  const ended = once(started, "exit");

  table.kill(pid);
  table.kill(noProcess);

  assert.deepEqual(await ended, [null, "SIGKILL"]);
});
