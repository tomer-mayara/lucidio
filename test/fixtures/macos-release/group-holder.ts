import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/** A message of the holder to the test: one JSON object on each line of its output. */
type HolderMessage =
  /** The PID of the program, after its start. */
  | { readonly started: number }
  /** A line of the error output of the program. */
  | { readonly line: string }
  /** The end of the program: `exit code <n>`, `signal <name>`, or `did not start: <reason>`. */
  | { readonly ended: string }
  /** The end of the error output of the program, after its end. */
  | { readonly closed: true };

/**
 * A program of a Mac test in a process group of its own, which the test
 * holds from the start of the program until the end of the clean-up (ticket
 * ER26 of the engineering review). Other sessions can run checks and apps on
 * the same Mac, and the system can give the ID of an ended process to a new
 * process. Thus the test does not send a signal to a PID that it read. It
 * sends each signal through a holder that it started.
 *
 * The holder is a child process of the test that runs this file with the
 * runtime of the test: Node runs it from `dist/`, and Bun from `test/`. It
 * starts with `detached: true`. Thus the system makes it the leader of a new
 * session and of a new process group, with the PID of the holder as the ID of
 * the group. The holder then starts the program. The program, and each
 * process that it starts, is in the group from its start, unless it leaves
 * the group.
 *
 * The group is the test's own until the clean-up ends:
 * - Only the processes of the new session can join the group: the holder and
 *   the processes that it and its program start.
 * - The holder does not leave the group, and it does not end before
 *   `stopGroup()`. The system gives its PID to no other process while it
 *   runs, or while the test has not read its end. Thus no other process can
 *   make a new group with this ID.
 * - At `stopGroup()`, the holder sends SIGKILL to its own group, with its own
 *   PID, as its last step. The signal also ends the holder.
 * - The holder sends SIGTERM to the program through its own handle of its
 *   child, as Node does for a child of the test.
 * - When the input of the holder closes, or the test cannot read its output,
 *   the holder sends the SIGKILL to its group. Thus the group also ends when
 *   the process of the test ends with no clean-up, for example after a
 *   SIGKILL.
 */
export class GroupHolder {
  // Only the holder runs this file as its main module.
  static {
    if (import.meta.main) GroupHolder.hold(process.argv.slice(2));
  }

  private static readonly run = promisify(execFile);
  /** The longest wait for the end of the program and of its error output, in ms. */
  private static readonly exitTimeout = 30_000;
  /** The longest wait for the end of the holder after the end of its input, in ms. */
  private static readonly stopTimeout = 10_000;

  /** Each line of the error output of the program, in the order that they came. */
  readonly errorLines: string[] = [];
  /** The PID of the program. Undefined before its start. */
  private program: number | undefined;
  /** How the program ended. Undefined while it runs. */
  private end: string | undefined;
  /** How the holder ended. Undefined while it runs. */
  private holderEnd: string | undefined;
  /** Each line of the error output of the holder itself. */
  private readonly holderErrors: string[] = [];
  /** True after the start of `stopGroup()`. */
  private stopping = false;
  /** Resolves when the program and its error output have ended, or when the holder has ended. */
  private readonly closed: Promise<void>;
  /** Resolves when the holder has ended, and its outputs are closed. */
  private readonly holderClosed: Promise<void>;

  private constructor(private readonly holder: ChildProcess) {
    const { stdin, stdout, stderr } = holder;
    if (stdin === null || stdout === null || stderr === null) throw new Error("The holder has no input or output.");
    // After the end of the holder, a write to its input can fail. The "exit" event of the holder gives how it ended.
    stdin.on("error", () => undefined);
    const programOutput = Promise.withResolvers<void>();
    createInterface({ input: stdout }).on("line", (line) => {
      if (this.read(line)) programOutput.resolve();
    });
    createInterface({ input: stderr }).on("line", (line) => {
      if (line.trim() !== "") this.holderErrors.push(line.trim());
    });
    holder.on("error", (error) => {
      this.holderErrors.push(`The holder did not start. ${error.message}`);
    });
    holder.on("exit", (code, signal) => {
      this.holderEnd = code === null ? `signal ${String(signal)}` : `exit code ${String(code)}`;
      this.end ??= this.stopping ? "SIGKILL to its group" : `unknown: the holder ended with ${this.holderEnd}`;
    });
    this.holderClosed = once(holder, "close").then(() => {
      this.holderEnd ??= "did not start";
      this.end ??= "did not start";
    });
    this.closed = Promise.race([programOutput.promise, this.holderClosed]);
  }

  /**
   * Starts the holder, which starts `program` with `args` in a new process
   * group. The holder and the program get the environment `env`. Call
   * `stopGroup()` at the end of the test, also after a failed step.
   */
  static start(program: string, args: readonly string[], env: NodeJS.ProcessEnv): GroupHolder {
    return new GroupHolder(spawn(process.execPath, [fileURLToPath(import.meta.url), program, ...args], { detached: true, env, stdio: ["pipe", "pipe", "pipe"] }));
  }

  /** True while the program runs, and the holder runs. */
  get running(): boolean {
    return this.end === undefined;
  }

  /** How the program ended, and its error output, for the message of a failed test. */
  get report(): string {
    const holder = this.holderErrors.length === 0 ? "" : ` Error output of the holder: [${this.holderErrors.join(" | ")}]`;
    return `The program: ${this.end ?? "runs"}. Error output: [${this.errorLines.join(" | ")}]${holder}`;
  }

  /**
   * The PID of each child of the program that is in the group, from `pgrep`.
   * Empty before the start of the program, and after the end of the holder.
   * Only a read: a PID that it gives can go to another process after the
   * read, so the test does not send a signal to it.
   */
  async children(): Promise<number[]> {
    const { program } = this;
    const group = this.holder.pid;
    if (program === undefined || group === undefined || this.holderEnd !== undefined) return [];
    let stdout: string;
    try {
      ({ stdout } = await GroupHolder.run("pgrep", ["-g", String(group), "-P", String(program)]));
    } catch (error) {
      // pgrep ends with the exit code 1 when no process matches.
      if (error instanceof Error && "code" in error && error.code === 1) return [];
      throw error;
    }
    return stdout
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(Number);
  }

  /** The holder sends SIGTERM to the program. Does not wait for the end of the program. Does nothing after the end of the program or of the holder. */
  terminate(): void {
    if (this.running) this.holder.stdin?.write("terminate\n");
  }

  /**
   * Waits for the end of the program, and of its error output. Resolves with
   * `exit code <n>`, `signal <name>`, or `did not start: <reason>`. Rejects
   * when the program still runs after 30 seconds. The wait does not keep the
   * process of the test open.
   */
  async exit(): Promise<string> {
    const result = await Promise.race([this.closed, delay(GroupHolder.exitTimeout, "timeout", { ref: false })]);
    if (result === "timeout") throw new Error(`The program did not end in ${GroupHolder.exitTimeout} ms. ${this.report}`);
    return this.end ?? "";
  }

  /**
   * The holder sends SIGKILL to its group: to the program, to each process of
   * the group that still runs, and to itself. Resolves when the holder has
   * ended. Does nothing when the holder did not start, or after an earlier
   * `stopGroup()`. Rejects when the holder ended before (then the test sends
   * no signal, and a process of the group can still run), when the holder
   * does not end in 10 seconds, or when it ends in another way.
   */
  async stopGroup(): Promise<void> {
    if (this.holder.pid === undefined || this.stopping) return;
    this.stopping = true;
    if (this.holderEnd !== undefined) {
      throw new Error(`The holder of the process group ended before the clean-up, with ${this.holderEnd}. The test sent no signal to the group, so a process of the group can still run. ${this.report}`);
    }
    this.holder.stdin?.end();
    const result = await Promise.race([this.holderClosed, delay(GroupHolder.stopTimeout, "timeout", { ref: false })]);
    if (result === "timeout") throw new Error(`The holder of the process group did not end in ${GroupHolder.stopTimeout} ms after the end of its input. ${this.report}`);
    if (this.holderEnd !== "signal SIGKILL") throw new Error(`The holder of the process group ended with ${String(this.holderEnd)}, not with the SIGKILL to its group. ${this.report}`);
  }

  /** In the test: uses a message of the holder. Gives true for the end of the error output of the program. */
  private read(line: string): boolean {
    let message: HolderMessage;
    try {
      message = JSON.parse(line) as HolderMessage;
    } catch {
      this.holderErrors.push(line);
      return false;
    }
    if ("started" in message) this.program = message.started;
    else if ("line" in message) {
      if (message.line.trim() !== "") this.errorLines.push(message.line.trim());
    } else if ("ended" in message) this.end = message.ended;
    else return true;
    return false;
  }

  /**
   * In the holder: starts the program, gives its PID, its error output and
   * its end to the test, and sends SIGTERM to it at a line "terminate" of the
   * input. At the end of the input, and when the test cannot read its
   * output, sends SIGKILL to its group. The arguments come from `start()`.
   */
  private static hold([program = "", ...args]: readonly string[]): void {
    const send = (message: HolderMessage): void => {
      process.stdout.write(`${JSON.stringify(message)}\n`);
    };
    // A signal to the group whose ID is the PID of the holder. The signal 0 only checks that the group is there: if not, the holder leads no group, and it starts nothing.
    const toGroup = (signal: NodeJS.Signals | 0): void => {
      process.kill(-process.pid, signal);
    };
    toGroup(0);
    // The test ended, so it cannot read the output.
    process.stdout.on("error", () => toGroup("SIGKILL"));
    const child = spawn(program, args, { stdio: ["ignore", "ignore", "pipe"] });
    if (child.pid !== undefined) send({ started: child.pid });
    child.on("error", (error) => send({ ended: `did not start: ${error.message}` }));
    child.on("exit", (code, signal) => send({ ended: code === null ? `signal ${String(signal)}` : `exit code ${String(code)}` }));
    child.on("close", () => send({ closed: true }));
    createInterface({ input: child.stderr }).on("line", (line) => send({ line }));
    createInterface({ input: process.stdin })
      .on("line", (line) => {
        if (line === "terminate") child.kill("SIGTERM");
      })
      .on("close", () => toGroup("SIGKILL"));
  }
}
