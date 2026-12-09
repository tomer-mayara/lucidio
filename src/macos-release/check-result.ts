/** The result of one release check (rule 16 of the macOS plan). */
export class CheckResult {
  /** True when the check found no problem. */
  readonly passed: boolean;

  constructor(
    /** What the check makes sure of. */
    readonly name: string,
    /** Each problem that the check found. The list is empty when the check passed. */
    readonly problems: readonly string[],
    /** Each finding that does not make the check fail, for the person who reads the results. */
    readonly notes: readonly string[] = [],
  ) {
    this.passed = problems.length === 0;
  }

  /** The lines that tell the result to a person: "Passed" or "FAILED" with the name, and then each problem and each note. */
  report(): string[] {
    return [`${this.passed ? "Passed" : "FAILED"}: ${this.name}`, ...this.problems.map((problem) => `  ${problem}`), ...this.notes.map((note) => `  Note: ${note}`)];
  }
}
