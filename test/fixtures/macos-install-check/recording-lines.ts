import type { CheckConsole } from "../otel-collector/check-report.ts";

/** A console that keeps each line, for the tests of the install check. */
export class RecordingLines implements CheckConsole {
  readonly lines: string[] = [];

  line(text: string): void {
    this.lines.push(text);
  }

  /** The lines as one text, with a line break after each line. */
  get text(): string {
    return this.lines.map((line) => `${line}\n`).join("");
  }
}
