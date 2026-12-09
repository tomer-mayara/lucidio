import type { Commands } from "../../../src/macos-release/command-runner.ts";

/** A tool that the check ran: the command, its exit code, and the lines of its two outputs. */
export interface ToolRun {
  readonly command: string;
  readonly exitCode: number;
  readonly lines: readonly string[];
}

/**
 * The checks of an installed app in `macos-install.md` ("Check a version"),
 * for the install check (work item 5 of the macOS plan). Each method runs one
 * command of that document as it is, and gives its result. Thus the check
 * also writes the results of stage A for the document.
 */
export class InstalledAppChecks {
  /** The Team ID of the example in `macos-install.md`. In stage A, Lucidio has no Team ID. */
  static readonly exampleTeamId = "EXAMPLE123";
  /** The requirement of the inventory script of `macos-install.md`, with the example Team ID. */
  static readonly inventoryRequirement = `anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "${InstalledAppChecks.exampleTeamId}"`;

  constructor(private readonly commands: Commands) {}

  /** `codesign --verify --deep --strict --verbose=2`: no file of the app changed after the signature. */
  verify(app: string): Promise<ToolRun> {
    return this.run("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app]);
  }

  /** `spctl --assess -vv`: Gatekeeper accepts the app. In stage A, it rejects it. */
  assess(app: string): Promise<ToolRun> {
    return this.run("spctl", ["--assess", "-vv", app]);
  }

  /** `codesign -dv`: the data of the signature, with the Team ID. It does not check the signature. */
  details(app: string): Promise<ToolRun> {
    return this.run("codesign", ["-dv", app]);
  }

  /** The line `CDHash=<hash>` of `codesign -dvvv`, or undefined when the output has no such line. */
  async codeHash(app: string): Promise<string | undefined> {
    return (await this.run("codesign", ["-dvvv", app])).lines.find((line) => line.startsWith("CDHash="));
  }

  /** The command of the inventory script: valid only for an app with Lucidio's Developer ID signature. In stage A, never valid. */
  inventory(app: string): Promise<ToolRun> {
    return this.run("codesign", ["--verify", "--deep", "--strict", `-R=${InstalledAppChecks.inventoryRequirement}`, app]);
  }

  /** `defaults read <app>/Contents/Info.plist CFBundleShortVersionString`: the version of the app. */
  version(app: string): Promise<ToolRun> {
    return this.run("defaults", ["read", `${app}/Contents/Info.plist`, "CFBundleShortVersionString"]);
  }

  private async run(program: string, args: readonly string[]): Promise<ToolRun> {
    const result = await this.commands.run(program, args);
    const lines = `${result.stdout}\n${result.stderr}`.split("\n").filter((line) => line.trim() !== "");
    return { command: [program, ...args].join(" "), exitCode: result.exitCode, lines };
  }
}
