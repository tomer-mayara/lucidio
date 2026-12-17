import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { MacAppIdentity, MacApps, MacDiscoveryFailure, MacLaunchResult } from "./mac-app-launch.ts";

interface Installation extends MacAppIdentity {
  readonly path: string;
}

/**
 * Runs the system tools of the launcher. Gives the exit code of a tool that
 * ends. Rejects when a tool gives no exit code. Tests give a fake.
 */
export interface MacTools {
  run(program: string, args: readonly string[]): Promise<number>;
}

/** Runs the system tools. This is the only code of the app that starts a process. */
export class MacToolRunner implements MacTools {
  constructor(private readonly limits: { readonly timeout: number; readonly maxBuffer: number } = { timeout: 5_000, maxBuffer: 16_384 }) {}

  run(program: string, args: readonly string[]): Promise<number> {
    return new Promise((resolve, reject) => {
      execFile(program, args, this.limits, (error) => {
        if (error === null) resolve(0);
        else if (typeof error.code === "number") resolve(error.code);
        // A timeout, a signal, a tool that cannot start and too much output give no exit code.
        // The error keeps no path and no output.
        else reject(new Error(`${basename(program)} gave no exit code.`));
      });
    });
  }
}

interface DiscoveryOptions {
  /** The folders to search, in order. */
  readonly folders?: readonly string[];
  readonly tools?: MacTools;
  /** Gets each app whose check gave no result. */
  readonly report?: (failure: MacDiscoveryFailure) => void;
}

export class MacAppLauncher implements MacApps {
  /**
   * At startup: the signature, the Info.plist that it seals and the approved
   * signer, but not the other files of the bundle. Both apps take about 40 ms.
   */
  private static readonly quickCheck = ["--strict", "--ignore-resources"];
  /** Before each open: the whole bundle. */
  private static readonly fullCheck = ["--strict"];

  readonly #installed: readonly Installation[];
  readonly #tools: MacTools;
  readonly offered: MacApps["offered"];

  private constructor(installed: readonly Installation[], tools: MacTools) {
    this.#installed = installed;
    this.#tools = tools;
    this.offered = installed.map(({ id, name, icon }) => ({ id, name, icon }));
  }

  static async discover(identities: readonly MacAppIdentity[], options: DiscoveryOptions = {}): Promise<MacApps> {
    const { folders = ["/Applications", join(homedir(), "Applications")], tools = new MacToolRunner(), report } = options;
    const matches = await Promise.all(identities.map(async (identity) => {
      try {
        return await MacAppLauncher.findInstallation(identity, folders, tools);
      } catch {
        // Each app settles alone. An app whose check gave no result is not offered in this run,
        // and its next folder is not checked, because the folder that failed comes first.
        report?.({ id: identity.id, reason: "discovery-failed" });
        return undefined;
      }
    }));
    return new MacAppLauncher(matches.filter((app) => app !== undefined), tools);
  }

  async open(id: string): Promise<MacLaunchResult> {
    const app = this.#installed.find((entry) => entry.id === id);
    if (!app) return "unavailable";
    try {
      if (!await MacAppLauncher.verify(app, this.#tools, MacAppLauncher.fullCheck)) return "unavailable";
      const exitCode = await this.#tools.run("/usr/bin/open", [app.path]);
      return exitCode === 0 ? "opened" : "failed";
    } catch {
      return "failed";
    }
  }

  /** The bundle in the first folder that has the app. Throws when a check gives no result. */
  private static async findInstallation(
    identity: MacAppIdentity,
    folders: readonly string[],
    tools: MacTools,
  ): Promise<Installation | undefined> {
    const { name } = identity;
    if (name !== basename(name)) return undefined;
    for (const folder of folders) {
      if (!isAbsolute(folder)) continue;
      const app = { ...identity, path: join(folder, name + ".app") };
      if (await MacAppLauncher.verify(app, tools, MacAppLauncher.quickCheck)) return app;
    }
    return undefined;
  }

  /**
   * True when the bundle passes `check` with the full requirement of the
   * catalog. False when it is not a real folder, or codesign finds invalid
   * code or an unmet requirement. Throws when the check gives no result.
   */
  private static async verify(app: Installation, tools: MacTools, check: readonly string[]): Promise<boolean> {
    if (!await MacAppLauncher.isBundle(app.path)) return false;
    const exitCode = await tools.run("/usr/bin/codesign", ["--verify", ...check, "-R=" + MacAppLauncher.requirementOf(app), app.path]);
    // codesign returns 1 for invalid code and 3 for an unmet requirement.
    if (exitCode === 1 || exitCode === 3) return false;
    if (exitCode !== 0) throw new Error("Could not verify the Mac app.");
    return true;
  }

  /**
   * The requirement of both checks. The signed identifier and the Info.plist
   * ID must be the same approved ID. The signed name and the signer must be
   * those of the catalog.
   */
  private static requirementOf({ bundleIds, name, requirement }: MacAppIdentity): string {
    const approved = bundleIds.map((id) => `(identifier "${id}" and info[CFBundleIdentifier] = "${id}")`);
    return `(${approved.join(" or ")}) and info[CFBundleName] = "${name}" and (${requirement})`;
  }

  /** True when the folder and the bundle are real folders, not symbolic links. */
  private static async isBundle(path: string): Promise<boolean> {
    try {
      return (await lstat(dirname(path))).isDirectory() && (await lstat(path)).isDirectory();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
      throw new Error("Could not inspect the Mac app folder.");
    }
  }

}
