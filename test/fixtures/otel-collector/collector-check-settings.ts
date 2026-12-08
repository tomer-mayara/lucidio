import { WholeNumberOption } from "./whole-number-option.ts";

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
  private static readonly timeout = new WholeNumberOption("timeout", 10, 600, 60, "seconds");

  private constructor(
    /** The longest time of each wait, in ms. */
    readonly timeoutMs: number,
  ) {}

  /** The settings in the arguments of the program: the arguments after the path of the program. Throws when an argument is wrong. */
  static read(args: readonly string[]): CollectorCheckSettings {
    return new CollectorCheckSettings(CollectorCheckSettings.timeout.read(args) * 1000);
  }
}
