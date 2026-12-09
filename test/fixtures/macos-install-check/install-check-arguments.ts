import { WholeNumberOption } from "../otel-collector/whole-number-option.ts";

/** The commands of the helper of the install check. */
const commands = ["state", "aside", "back", "try-app", "try-policy", "dev-settings", "watch", "install-log"] as const;
export type InstallCheckCommand = (typeof commands)[number];

/**
 * The arguments of the helper of the install check (work item 5 of the macOS
 * plan): one command, and for `watch` the option `--seconds <1 to 3600>`, with
 * 300 as the default. The option can also have the form `--seconds=60`. A
 * wrong argument throws an error.
 */
export class InstallCheckArguments {
  /** The short usage message, for a wrong argument. */
  static readonly usage = [
    "Usage: node dist/test/manual/macos-install-check.js <command>",
    "Commands: state, aside, back, try-app, try-policy, dev-settings, install-log, and watch [--seconds <1 to 3600>].",
    "The steps are in docs/tracks/phase1/macos-installer/install-check.md.",
  ].join("\n");
  private static readonly seconds = new WholeNumberOption("seconds", 1, 3600, 300, "seconds");

  private constructor(
    readonly command: InstallCheckCommand,
    /** The time of `watch`, in seconds. */
    readonly seconds: number,
  ) {}

  /** The settings in the arguments of the program: the arguments after the path of the program. Throws when an argument is wrong. */
  static read(args: readonly string[]): InstallCheckArguments {
    const [command, ...options] = args;
    if (command === undefined || command.startsWith("-")) throw new Error("Give one command.");
    if (!InstallCheckArguments.isCommand(command)) throw new Error(`The command ${command} is not known.`);
    if (command !== "watch" && options.length > 0) throw new Error("Only watch has an option, --seconds.");
    return new InstallCheckArguments(command, InstallCheckArguments.seconds.read(options));
  }

  private static isCommand(name: string): name is InstallCheckCommand {
    return (commands as readonly string[]).includes(name);
  }
}
