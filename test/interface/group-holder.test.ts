import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { GroupHolder } from "../fixtures/macos-release/group-holder.ts";
import { Poll } from "../fixtures/poll.ts";

// GroupHolder starts a program in a process group of its own, which the test
// holds until the end of the clean-up (ticket ER26 of the engineering
// review). These tests run in Bun and Node, on Linux and macOS. Other
// sessions can run checks on the same computer. Thus each process of these
// tests is the program of a holder, or a process that the program starts.
// Each one ends by itself when its connection to the test closes, and after
// 20 seconds at the latest. The tests send no signal themselves: the holder
// sends SIGTERM to its program, and SIGKILL to its group.

/** A process of a test: its PID, and its connection to the test. */
interface Connected {
  readonly pid: number;
  readonly socket: Socket;
  /** Resolves when the connection has closed: the process has ended, or the test closed it. */
  readonly closed: Promise<void>;
  /** True while the connection is open. */
  open(): boolean;
}

/**
 * The connections of the processes of a test, on a port of 127.0.0.1. Each
 * process connects and writes its role and its PID. When a process ends, the
 * system closes its connection. Thus the test sees the end of a process that
 * is not its child, with no signal and no read of a PID.
 */
class Connections {
  private readonly processes = new Map<string, Connected>();

  private constructor(private readonly server: Server) {
    server.on("connection", (socket: Socket) => {
      let open = true;
      const closed = once(socket, "close").then(() => {
        open = false;
      });
      createInterface({ input: socket }).once("line", (line) => {
        const [role = "", pid = ""] = line.split(" ");
        this.processes.set(role, { pid: Number(pid), socket, closed, open: () => open });
      });
    });
  }

  /** Opens the port. At the end of the test, it closes each connection: then each process that still runs ends by itself. */
  static async open(t: TestContext): Promise<Connections> {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const connections = new Connections(server);
    t.after(() => connections.close());
    return connections;
  }

  /** The code of a process with the role `role`: it connects, writes its role and its PID, and ends when its connection closes. */
  script(role: string): string {
    const { port } = this.server.address() as AddressInfo;
    return [
      `const socket = require("node:net").connect(${String(port)}, "127.0.0.1", () => socket.write(${JSON.stringify(role)} + " " + process.pid + "\\n"));`,
      `socket.on("close", () => process.exit(0));`,
      `socket.on("error", () => process.exit(8));`,
      `setTimeout(() => process.exit(9), 20_000);`,
    ].join("\n");
  }

  /** The code of a program that starts a child process for each role in `children`, a child with `detached: true` for each role in `leavers`, and then connects as "program". */
  program(children: readonly string[], leavers: readonly string[] = []): string {
    const start = (role: string, detached: boolean): string =>
      `spawn(process.execPath, ["-e", ${JSON.stringify(this.script(role))}], { stdio: "ignore", detached: ${String(detached)} });`;
    return [
      `const { spawn } = require("node:child_process");`,
      ...children.map((role) => start(role, false)),
      ...leavers.map((role) => start(role, true)),
      `console.error("The program started.");`,
      this.script("program"),
    ].join("\n");
  }

  /** Resolves with the process `role` when it has connected. */
  connected(role: string): Promise<Connected> {
    return Poll.until(`connection of the ${role}`, () => this.processes.get(role));
  }

  /** Resolves when the process `role` has ended. Rejects when it still runs after 5 seconds: each process ends by itself only after 20 seconds. */
  async ended(role: string): Promise<void> {
    const { closed } = await this.connected(role);
    const result = await Promise.race([closed, delay(5000, "timeout", { ref: false })]);
    if (result === "timeout") throw new Error(`The ${role} still runs after 5000 ms.`);
  }

  /** True while the connection of the process `role` is open. */
  open(role: string): boolean {
    return this.processes.get(role)?.open() === true;
  }

  /** Closes each connection. Then each process that still runs ends by itself. */
  close(): void {
    for (const { socket } of this.processes.values()) socket.destroy();
    this.server.close();
  }
}

/** Starts a holder for the runtime of the test with the code `script`, and stops its group at the end of the test. */
function hold(t: TestContext, script: string): GroupHolder {
  const holder = GroupHolder.start(process.execPath, ["-e", script], process.env);
  t.after(() => holder.stopGroup());
  return holder;
}

test("GroupHolder gives the error output and the children of its program, sends SIGTERM to the program, and then SIGKILL to a child of the program that is still in the group", async (t) => {
  const connections = await Connections.open(t);
  const holder = hold(t, connections.program(["child"]));
  await connections.connected("program");
  const child = await connections.connected("child");

  await Poll.until("error output of the program", () => (holder.errorLines.includes("The program started.") ? true : undefined));
  assert.deepEqual(await holder.children(), [child.pid], holder.report);

  holder.terminate();
  assert.equal(await holder.exit(), "signal SIGTERM", holder.report);
  assert.equal(holder.running, false);
  await connections.ended("program");
  assert.equal(connections.open("child"), true, "The child of the program does not get the SIGTERM.");

  await holder.stopGroup();
  await connections.ended("child");
});

test("GroupHolder sends no signal to a process that left its group", async (t) => {
  const connections = await Connections.open(t);
  const holder = hold(t, connections.program(["child"], ["leaver"]));
  await connections.connected("program");
  const child = await connections.connected("child");
  await connections.connected("leaver");
  assert.deepEqual(await holder.children(), [child.pid], "The process that left the group is not a child in the group.");

  await holder.stopGroup();

  await connections.ended("program");
  await connections.ended("child");
  assert.equal(holder.running, false);
  // The SIGKILL to the group reaches each process of the group at once. Wait a short time more, so a late end of the leaver shows.
  await delay(200);
  assert.equal(connections.open("leaver"), true, "The process that left the group still runs.");
});

test("GroupHolder gives the reason when the program does not start, and then ends its group", async (t) => {
  const holder = GroupHolder.start("/no/such/program/of/the/test", [], process.env);
  t.after(() => holder.stopGroup());

  assert.match(await holder.exit(), /^did not start: .*ENOENT/);
  assert.equal(holder.running, false);
  assert.deepEqual(await holder.children(), []);
  await holder.stopGroup();
});
