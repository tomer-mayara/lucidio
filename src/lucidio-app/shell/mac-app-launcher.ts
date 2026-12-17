import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { MacApps, MacLaunchResult } from "./mac-app-launch.ts";

/** Trusted catalog entry. The requirement identifies the approved signer. */
export interface MacAppIdentity {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly bundleId: string;
  readonly requirement: string;
}

interface Installation extends MacAppIdentity {
  readonly path: string;
}

export class MacAppLauncher implements MacApps {
  private static readonly run = promisify(execFile);
  private static readonly limits = { timeout: 5_000, maxBuffer: 16_384 };

  readonly #installed: readonly Installation[];
  readonly offered: MacApps["offered"];

  private constructor(installed: readonly Installation[]) {
    this.#installed = installed;
    this.offered = installed.map(({ id, name, icon }) => ({ id, name, icon }));
  }

  static async discover(
    identities: readonly MacAppIdentity[],
    folders: readonly string[] = ["/Applications", join(homedir(), "Applications")],
  ): Promise<MacApps> {
    const matches = await Promise.all(identities.map((identity) => MacAppLauncher.findInstallation(identity, folders)));
    return new MacAppLauncher(matches.filter((app) => app !== undefined));
  }

  async open(id: string): Promise<MacLaunchResult> {
    const app = this.#installed.find((entry) => entry.id === id);
    if (!app) return "unavailable";
    try {
      if (!await MacAppLauncher.matches(app)) return "unavailable";
      await MacAppLauncher.run("/usr/bin/open", [app.path], MacAppLauncher.limits);
      return "opened";
    } catch {
      return "failed";
    }
  }

  private static async findInstallation(identity: MacAppIdentity, folders: readonly string[]): Promise<Installation | undefined> {
    const { name } = identity;
    if (name !== basename(name)) return undefined;
    for (const folder of folders) {
      if (!isAbsolute(folder)) continue;
      const app = { ...identity, path: join(folder, name + ".app") };
      if (await MacAppLauncher.matches(app)) return app;
    }
    return undefined;
  }

  private static async matches({ path, bundleId, name, requirement }: Installation): Promise<boolean> {
    try {
      if (!(await lstat(dirname(path))).isDirectory() || !(await lstat(path)).isDirectory()) return false;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
      throw new Error("Could not inspect the Mac app folder.");
    }
    const match = `identifier "${bundleId}" and info[CFBundleIdentifier] = "${bundleId}"` +
      ` and info[CFBundleName] = "${name}" and (${requirement})`;
    try {
      await MacAppLauncher.run("/usr/bin/codesign", [
        "--verify", "--strict", "-R=" + match, path,
      ], MacAppLauncher.limits);
      return true;
    } catch (error) {
      // codesign returns 1 for invalid code and 3 for an unmet requirement.
      if (error instanceof Error && "code" in error && (error.code === 1 || error.code === 3)) return false;
      throw new Error("Could not verify the Mac app.");
    }
  }
}
