import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { CommandRunner } from "../../../src/macos-release/command-runner.ts";
import { Poll } from "../poll.ts";

/** How a launcher ended. */
export interface LauncherEnd {
  /** `exit code <n>`, or `signal <name>` when a signal stopped the launcher. */
  readonly end: string;
  /** The output of the launcher, as UTF-8 text. The program writes to it too. */
  readonly stdout: string;
  /** The error output of the launcher, as UTF-8 text. The program writes to it too. */
  readonly stderr: string;
}

/**
 * A process that starts a program with `CommandRunner.runInTerminal`, as
 * `development-app-main.ts` starts the app (rule 25 of the macOS plan). A
 * child process runs this file with the runtime of the test: Node runs it
 * from `dist/`, and Bun from `test/`. Its exit code is the value of
 * `runInTerminal`. The program shares the output and the error output of
 * the launcher, which the test reads. The test can send a signal to the
 * launcher, and not to the program.
 */
export class TerminalLauncher {
  // Only the child process runs this file as its main module.
  static {
    if (import.meta.main) void TerminalLauncher.launch(process.argv.slice(2));
  }

  private readonly stdout: Buffer[] = [];
  private readonly stderr: Buffer[] = [];
  /** Resolves when the launcher has ended, and its outputs are closed. */
  private readonly closed: Promise<string>;
  private ended = false;

  private constructor(private readonly child: ChildProcess) {
    child.stdout?.on("data", (chunk: Buffer) => this.stdout.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => this.stderr.push(chunk));
    this.closed = once(child, "close").then(([code, signal]: unknown[]) => {
      this.ended = true;
      return code === null ? `signal ${String(signal)}` : `exit code ${String(code)}`;
    });
  }

  /** Starts a launcher that runs `program` with `args`. Kill the launcher and the program at the end of the test: see `kill()`. */
  static start(program: string, args: readonly string[]): TerminalLauncher {
    return new TerminalLauncher(spawn(process.execPath, [fileURLToPath(import.meta.url), program, ...args], { stdio: ["ignore", "pipe", "pipe"] }));
  }

  /** Resolves when the output has `text`, for example a line that the program writes when it is ready. Fails at once when the launcher ends first. */
  async waitForOutput(text: string): Promise<void> {
    await Poll.until(`output "${text}" of the program`, () => {
      if (Buffer.concat(this.stdout).toString("utf8").includes(text)) return true;
      if (this.ended) throw new Error(`The launcher ended before the program wrote "${text}". Error output: ${Buffer.concat(this.stderr).toString("utf8")}`);
      return undefined;
    });
  }

  /** Sends `signal` to the launcher. */
  signal(signal: NodeJS.Signals): void {
    this.child.kill(signal);
  }

  /** Resolves when the launcher has ended: how it ended, and what it and the program wrote. */
  async end(): Promise<LauncherEnd> {
    const end = await this.closed;
    return { end, stdout: Buffer.concat(this.stdout).toString("utf8"), stderr: Buffer.concat(this.stderr).toString("utf8") };
  }

  /** Kills the launcher with SIGKILL when it still runs. Each program of the tests ends by itself a short time later. */
  kill(): void {
    if (!this.ended) this.child.kill("SIGKILL");
  }

  /** In the child process: runs the program, and ends with the exit code that `runInTerminal` gives. */
  private static async launch([program = "", ...args]: readonly string[]): Promise<void> {
    process.exitCode = await new CommandRunner().runInTerminal(program, args);
  }
}
