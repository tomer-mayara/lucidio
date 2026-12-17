import type { AppProcess } from "../app-process.ts";
import type { ProcessFacts, ProcessTable } from "./process-table.ts";

/**
 * The child processes of the command of a Mac test, for their stop at the
 * end of the test. A process ID alone does not show that a process is a
 * child of the command: after the end of a child, the system can give its ID
 * to a new process, also of another session. Thus the class keeps the facts
 * of each child when it first sees it. Later, it stops a child only while
 * the process with that ID has the same start time and the same command line.
 */
export class CommandChildren {
  /** The facts of each child that the class saw, by PID. */
  private readonly seen = new Map<number, ProcessFacts>();

  constructor(
    private readonly processes: ProcessTable,
    /** The command. Node.js started it, so the test knows that it is the process of the test. */
    private readonly command: Pick<AppProcess, "pid" | "running">,
  ) {}

  /**
   * The PID of each child that the command has now, and keeps the facts of
   * a child that the class did not see before. A process is a child only when
   * `ps` gives the PID of the command as its parent while the command runs:
   * until Node.js has the end of the command, no other process can have that
   * PID. Empty when the command does not run.
   */
  async list(): Promise<number[]> {
    const { pid } = this.command;
    if (pid === undefined) return [];
    const children: number[] = [];
    for (const child of await this.processes.children(pid)) {
      const facts = this.seen.get(child) ?? (await this.processes.facts(child));
      if (facts?.parent === pid && this.command.running) {
        this.seen.set(child, facts);
        children.push(child);
      }
    }
    return children;
  }

  /**
   * Sends SIGKILL to each child that the class saw and that still runs with
   * the same start time and the same command line. Its parent can be another
   * process now: after the end of the command, macOS gives its children to
   * the process 1.
   */
  async stop(): Promise<void> {
    for (const [pid, seen] of this.seen) {
      const now = await this.processes.facts(pid);
      if (now !== undefined && now.started === seen.started && now.command === seen.command) this.processes.kill(pid);
    }
  }
}
