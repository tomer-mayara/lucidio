import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import type { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { Poll } from "../poll.ts";
import { RepositoryFolder } from "../repository-folder.ts";

/** The environment variables that a part of the test relay reads (plan of Phase 0 task 6, rules 9 and 10). */
type RelayVariable = "PORT" | "HOST" | "TEST_RELAY_LINK_KEY" | "TEST_RELAY_URL" | "LUCIDIO_CALL_RECORD" | "LUCIDIO_PLACEHOLDER_KEY";

/**
 * An entry point of the test relay, built in `dist/src/test-relay/`, that runs
 * in a child process with the runtime of the test, as in production. The
 * program gets the variables of the test, and no other variable of the test
 * relay from the person who runs the tests. The class keeps each line that
 * the program writes to its console, so that a step can wait for a line.
 */
export class ProgramProcess {
  /** The longest wait for the end of the program after SIGTERM, in ms. Then the stop kills the program. */
  private static readonly stopTimeout = 5000;
  private static readonly relayVariables: readonly RelayVariable[] = ["PORT", "HOST", "TEST_RELAY_LINK_KEY", "TEST_RELAY_URL", "LUCIDIO_CALL_RECORD", "LUCIDIO_PLACEHOLDER_KEY"];

  /** The lines of the console of the program, from its output and its error output, in the order that they came. */
  readonly lines: string[] = [];
  /** The exit code, or the signal that stopped the program. Undefined while the program runs. */
  private end: string | undefined;
  private readonly ended: Promise<unknown>;

  private constructor(
    /** The name of the entry point, for example `relay-main`. */
    readonly name: string,
    private readonly child: ChildProcess,
  ) {
    this.ended = once(child, "exit").then(([code, signal]: unknown[]) => {
      this.end = code === null ? `signal ${String(signal)}` : `exit code ${String(code)}`;
    });
    for (const stream of [child.stdout, child.stderr]) this.keepLines(stream);
  }

  /** Starts `dist/src/test-relay/<name>.js` with these variables of the test relay. */
  static start(name: string, variables: Partial<Record<RelayVariable, string>>): ProgramProcess {
    const environment: Record<string, string | undefined> = { ...process.env };
    for (const variable of ProgramProcess.relayVariables) environment[variable] = variables[variable];
    const child = spawn(process.execPath, [RepositoryFolder.path("dist", "src", "test-relay", `${name}.js`)], {
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return new ProgramProcess(name, child);
  }

  /** The console of the program, and how it ended, for the message of a failed step. */
  get report(): string {
    return `${this.name}: ${this.end ?? "runs"}. Console: [${this.lines.join(" | ")}]`;
  }

  /** True when the program has ended. */
  get stopped(): boolean {
    return this.end !== undefined;
  }

  /** Waits for a line of the console that matches the pattern. Fails at once when the program ends before the line. */
  waitForLine(pattern: RegExp, what: string): Promise<RegExpMatchArray> {
    return Poll.until(what, () => {
      const match = this.lines.map((line) => pattern.exec(line)).find((found) => found !== null);
      if (match !== undefined) return match;
      if (this.stopped) throw new Error(`The program ended before ${what}. ${this.report}`);
      return undefined;
    });
  }

  /** Waits for the end of the program, as after a stop. Resolves with the exit code, or the signal. */
  async exit(): Promise<string> {
    await this.ended;
    return this.end ?? "";
  }

  /** Stops the program with SIGTERM, and waits for its end. Kills it after 5 seconds. Does nothing when it has ended. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.child.kill("SIGTERM");
    const timeout = delay(ProgramProcess.stopTimeout, "timeout");
    if ((await Promise.race([this.ended, timeout])) === "timeout") {
      this.child.kill("SIGKILL");
      await this.ended;
    }
  }

  /** Keeps each complete line of the stream. A line is complete at its line end, or at the end of the stream. */
  private keepLines(stream: Readable | null): void {
    let rest = "";
    stream?.setEncoding("utf8");
    stream?.on("data", (chunk: string) => {
      const parts = `${rest}${chunk}`.split("\n");
      rest = parts.pop() ?? "";
      this.lines.push(...parts);
    });
    stream?.on("end", () => {
      if (rest !== "") this.lines.push(rest);
    });
  }
}
