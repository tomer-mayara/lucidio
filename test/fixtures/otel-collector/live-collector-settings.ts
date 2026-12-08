import { WholeNumberOption } from "./whole-number-option.ts";

/**
 * The arguments of the live helper of item 8 (plan of the policy file and
 * the OTEL records, item 8). The helper has one option:
 *
 * - `--port <port>`: the port of 127.0.0.1 where the Collector listens, a
 *   whole number from 1024 to 65535. The default is 4318, the port of
 *   OTLP/HTTP.
 *
 * The option can also have the form `--port=<port>`. A wrong argument throws
 * an error.
 */
export class LiveCollectorSettings {
  /** The short usage message, for a wrong argument. */
  static readonly usage = "Usage: node dist/test/manual/otel-collector-live.js [--port <1024 to 65535>]";
  private static readonly option = new WholeNumberOption("port", 1024, 65535, 4318);

  private constructor(
    /** The port of 127.0.0.1 where the Collector listens. */
    readonly port: number,
  ) {}

  /** The settings in the arguments of the program: the arguments after the path of the program. Throws when an argument is wrong. */
  static read(args: readonly string[]): LiveCollectorSettings {
    return new LiveCollectorSettings(LiveCollectorSettings.option.read(args));
  }
}
