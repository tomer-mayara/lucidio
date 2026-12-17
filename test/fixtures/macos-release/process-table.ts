import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** The facts of a process that a Mac test compares before it stops the process. */
export interface ProcessFacts {
  /** The PID of its parent. */
  readonly parent: number;
  /** The start time, as `ps` gives it: to the second. */
  readonly started: string;
  /** The program and its arguments. */
  readonly command: string;
}

/**
 * The processes of the system, as a Mac test reads them and stops them. The
 * Mac tests use `SystemProcessTable`. A unit test gives a fake, which sends
 * no signal.
 */
export interface ProcessTable {
  /** The PID of each child process of the process `pid`. Empty when it has none. */
  children(pid: number): Promise<number[]>;
  /** The facts of the process `pid`. Undefined when no process has this PID. */
  facts(pid: number): Promise<ProcessFacts | undefined>;
  /** Sends SIGKILL to the process `pid`. Does nothing when no process has this PID. */
  kill(pid: number): void;
}

/** The processes of this computer, with the tools `pgrep` and `ps`, and the signals of Node.js. */
export class SystemProcessTable implements ProcessTable {
  private static readonly run = promisify(execFile);
  /**
   * The line of `ps -o ppid= -o lstart= -o command=` in the C locale: the
   * parent, the start time (for example `Thu Dec 17 09:42:47 2026`), and the
   * program with its arguments.
   */
  private static readonly factsLine = /^\s*(\d+)\s+(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*)$/;

  /** From `pgrep -P`. */
  async children(pid: number): Promise<number[]> {
    try {
      const { stdout } = await SystemProcessTable.run("pgrep", ["-P", String(pid)]);
      return stdout
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map(Number);
    } catch (error) {
      // pgrep ends with the exit code 1 when no process matches.
      if (error instanceof Error && "code" in error && error.code === 1) return [];
      throw error;
    }
  }

  /** From `ps`. Rejects when `ps` gives a line of another form. */
  async facts(pid: number): Promise<ProcessFacts | undefined> {
    let stdout: string;
    try {
      ({ stdout } = await SystemProcessTable.run("ps", ["-ww", "-p", String(pid), "-o", "ppid=", "-o", "lstart=", "-o", "command="], { env: { ...process.env, LC_ALL: "C" } }));
    } catch (error) {
      // ps ends with the exit code 1 when no process has the PID.
      if (error instanceof Error && "code" in error && error.code === 1) return undefined;
      throw error;
    }
    const match = SystemProcessTable.factsLine.exec(stdout.trimEnd());
    if (match === null) throw new Error(`ps gave a line of an unknown form for the process ${pid}: ${stdout.trimEnd()}`);
    const [, parent = "", started = "", command = ""] = match;
    return { parent: Number(parent), started, command };
  }

  kill(pid: number): void {
    try {
      process.kill(pid, "SIGKILL");
    } catch (error) {
      // The process ended after the check of its facts.
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
    }
  }
}
