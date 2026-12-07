import { parseArgs } from "node:util";
import type { DryRunExpectation } from "./dry-run.ts";

/** The address and the options in the arguments, before their checks. */
interface ParsedArguments {
  readonly positionals: readonly string[];
  readonly values: { readonly expect?: string; readonly lookups?: string };
}

/**
 * The arguments of the dry run of item 6 (plan of Phase 0 task 6, "Item 6:
 * the relay on Render"):
 *
 * - The relay address: necessary. One http or https address, with no user
 *   and no password. The dry run sends each request to the path `/mcp` of
 *   this address.
 * - `--expect linked|unlinked`: `linked`, the default, expects a laptop part
 *   that is linked to the relay. `unlinked` expects no laptop part: then the
 *   relay answers each request with 503.
 * - `--lookups <n>`: the number of `lookup_record` calls between the two
 *   writes, a whole number from 1 to 100. The default is 20.
 *
 * An option can come before or after the address, also in the form
 * `--name=value`. A wrong argument throws an error. No message has an
 * argument, thus no message has the relay address.
 */
export class DryRunSettings {
  /** The short usage message, for a wrong argument. */
  static readonly usage = "Usage: node dist/test/manual/test-relay-dry-run.js <relay address> [--expect linked|unlinked] [--lookups <1 to 100>]";
  private static readonly expectations: readonly DryRunExpectation[] = ["linked", "unlinked"];
  private static readonly defaultExpectation: DryRunExpectation = "linked";
  private static readonly defaultLookups = 20;
  private static readonly maxLookups = 100;

  private constructor(
    /** The address of the relay. */
    readonly relay: URL,
    readonly expectation: DryRunExpectation,
    /** The number of `lookup_record` calls between the two writes. */
    readonly lookups: number,
  ) {}

  /** The settings in the arguments of the program: the arguments after the path of the program. Throws when an argument is wrong. */
  static read(args: readonly string[]): DryRunSettings {
    const { positionals, values } = DryRunSettings.parse(args);
    return new DryRunSettings(DryRunSettings.relayFrom(positionals), DryRunSettings.expectationFrom(values.expect), DryRunSettings.lookupsFrom(values.lookups));
  }

  /** The address and the options. Throws when an option is not known, or has no value. */
  private static parse(args: readonly string[]): ParsedArguments {
    try {
      return parseArgs({ args: [...args], options: { expect: { type: "string" }, lookups: { type: "string" } }, allowPositionals: true, strict: true });
    } catch {
      throw new Error("An option is not known, or has no value. The options are --expect and --lookups.");
    }
  }

  private static relayFrom(positionals: readonly string[]): URL {
    const [address = "", ...others] = positionals;
    const relay = others.length === 0 ? URL.parse(address) : null;
    if (relay === null || (relay.protocol !== "http:" && relay.protocol !== "https:") || relay.username !== "" || relay.password !== "") {
      throw new Error("The relay address is necessary: one http or https address, with no user and no password.");
    }
    return relay;
  }

  private static expectationFrom(value: string | undefined): DryRunExpectation {
    if (value === undefined) return DryRunSettings.defaultExpectation;
    const expectation = DryRunSettings.expectations.find((known) => known === value);
    if (expectation === undefined) throw new Error("--expect must be linked or unlinked.");
    return expectation;
  }

  private static lookupsFrom(value: string | undefined): number {
    if (value === undefined) return DryRunSettings.defaultLookups;
    const lookups = Number(value);
    if (!/^\d{1,3}$/.test(value) || lookups < 1 || lookups > DryRunSettings.maxLookups) {
      throw new Error(`--lookups must be a whole number from 1 to ${DryRunSettings.maxLookups}.`);
    }
    return lookups;
  }
}
