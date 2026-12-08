/** Takes the lines of the report. The program gives its stdout, and a test keeps the lines. */
export interface CheckConsole {
  line(text: string): void;
}

/** The error of a step that failed. The report has its reason, so the check stops and writes no other message. */
export class CheckStopped extends Error {
  constructor() {
    super("The check stopped after a failure.");
    this.name = "CheckStopped";
  }
}

/**
 * The report of the manual check with the OpenTelemetry Collector (plan of
 * the policy file and the OTEL records, item 7). It writes one line for each
 * check, `<n>. PASS <name>: <what>` or `<n>. FAIL <name>: <what> <problems>`,
 * and then the summary.
 *
 * - A step does a part of the check. When it fails, the line has its
 *   reason, and the check stops.
 * - A comparison has a list of problems. It passes when the list is empty.
 *   The line gives at most 3 problems.
 * - `stop()` writes the reason of an error that the check did not expect.
 * - No line has a secret: the report writes `[test key]` in its place.
 */
export class CheckReport {
  /** The most problems that the line of a check gives. */
  private static readonly mostProblems = 3;
  /** The text in the place of a secret. */
  private static readonly hidden = "[test key]";

  private checks = 0;
  private passed = 0;
  private stopped = false;
  private readonly secrets: readonly string[];

  constructor(
    private readonly console: CheckConsole,
    /** The values that no line can have, for example the test key. */
    secrets: readonly string[] = [],
  ) {
    this.secrets = secrets.filter((secret) => secret !== "");
  }

  /**
   * Does a step of the check. `action` gives what the step did, for the line.
   * When `action` throws, writes FAIL with the message of the error, and
   * rejects with `CheckStopped`.
   */
  async step(name: string, action: () => string | Promise<string>): Promise<void> {
    let text: string;
    try {
      text = await action();
    } catch (error) {
      this.stop(name, error);
      throw new CheckStopped();
    }
    this.write(true, name, text);
  }

  /** Writes FAIL with the message of the error that stops the check. Then the summary tells that the check stopped. */
  stop(name: string, error: unknown): void {
    this.stopped = true;
    this.write(false, name, error instanceof Error ? error.message : String(error));
  }

  /** Writes the result of a comparison: PASS when `problems` is empty, else FAIL with the problems. Returns true for PASS. */
  compare(name: string, what: string, problems: readonly string[]): boolean {
    const passed = problems.length === 0;
    this.write(passed, name, passed ? what : `${what} ${CheckReport.problemText(problems)}`);
    return passed;
  }

  /** Writes the summary. Returns true when each check passed. */
  summary(): boolean {
    const checks = this.checks === 1 ? "1 check" : `${this.checks} checks`;
    this.console.line(`Summary: ${checks}, ${this.passed} passed.${this.stopped ? " The check stopped after a failure." : ""}`);
    return this.checks > 0 && this.passed === this.checks;
  }

  private write(passed: boolean, name: string, text: string): void {
    this.checks += 1;
    if (passed) this.passed += 1;
    this.console.line(this.hide(`${this.checks}. ${passed ? "PASS" : "FAIL"} ${name}: ${text}`));
  }

  /** `<n> problems: a; b; c; and <m> more.` */
  private static problemText(problems: readonly string[]): string {
    const shown = problems.slice(0, CheckReport.mostProblems);
    const more = problems.length - shown.length;
    const count = problems.length === 1 ? "1 problem" : `${problems.length} problems`;
    return `${count}: ${[...shown, ...(more > 0 ? [`and ${more} more`] : [])].join("; ")}.`;
  }

  /** The text with `[test key]` in the place of each secret. */
  private hide(text: string): string {
    return this.secrets.reduce((hidden, secret) => hidden.replaceAll(secret, CheckReport.hidden), text);
  }
}
