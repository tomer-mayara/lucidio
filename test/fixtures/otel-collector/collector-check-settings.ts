import { parseArgs } from "node:util";

/**
 * The arguments of the manual check with the OpenTelemetry Collector (plan of
 * the policy file and the OTEL records, item 7). The check has one option:
 *
 * - `--timeout <seconds>`: the longest time of each wait of the check, a
 *   whole number from 10 to 600. The default is 60. The check waits for the
 *   Collector to answer, and for the send buffer to become empty.
 *
 * The option can also have the form `--timeout=<seconds>`. A wrong argument
 * throws an error.
 */
export class CollectorCheckSettings {
  /** The short usage message, for a wrong argument. */
  static readonly usage = "Usage: node dist/test/manual/otel-collector-check.js [--timeout <10 to 600 seconds>]";
  private static readonly defaultSeconds = 60;
  private static readonly shortestSeconds = 10;
  private static readonly longestSeconds = 600;

  private constructor(
    /** The longest time of each wait, in ms. */
    readonly timeoutMs: number,
  ) {}

  /** The settings in the arguments of the program: the arguments after the path of the program. Throws when an argument is wrong. */
  static read(args: readonly string[]): CollectorCheckSettings {
    let timeout: string | undefined;
    try {
      timeout = parseArgs({ args: [...args], options: { timeout: { type: "string" } }, allowPositionals: false, strict: true }).values.timeout;
    } catch {
      throw new Error("An option is not known, has no value, or an argument is not an option. The only option is --timeout.");
    }
    return new CollectorCheckSettings(CollectorCheckSettings.seconds(timeout) * 1000);
  }

  private static seconds(value: string | undefined): number {
    if (value === undefined) return CollectorCheckSettings.defaultSeconds;
    const seconds = Number(value);
    if (!/^[0-9]{1,3}$/.test(value) || seconds < CollectorCheckSettings.shortestSeconds || seconds > CollectorCheckSettings.longestSeconds) {
      throw new Error(`--timeout must be a whole number of seconds from ${CollectorCheckSettings.shortestSeconds} to ${CollectorCheckSettings.longestSeconds}.`);
    }
    return seconds;
  }
}
