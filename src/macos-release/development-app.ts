import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { Commands } from "./command-runner.ts";
import { InstalledElectron } from "./installed-electron.ts";

/** The Electron of `node_modules`: the port of `InstalledElectron`. */
interface ElectronProgram {
  /** The version of Electron, for example 45.5.0. */
  readonly version: string;
  /** The path of the Electron program. On a Mac, it is in the app bundle `Electron.app`: `Electron.app/Contents/MacOS/Electron`. */
  readonly program: string;
}

/** What `DevelopmentApp` uses. The tests give a fake Electron.app, a temporary folder and fake commands. */
interface DevelopmentAppParts {
  readonly electron: ElectronProgram;
  /** The folder of the copies: `node_modules/.cache/lucidio-development` of the repository. */
  readonly cacheFolder: string;
  /** The system, as `process.platform` gives it. */
  readonly platform: NodeJS.Platform;
  /** Runs `plutil`. */
  readonly commands: Commands;
  /** Writes a line to the console of the developer. */
  readonly log: (line: string) => void;
}

/**
 * The program that `bun run app` starts (rule 25 of the macOS plan, work
 * item 10). macOS takes the name of an app in the menu bar from the
 * `Info.plist` of the bundle that runs. Thus, on a Mac, the program is in a
 * copy of the `Electron.app` of `node_modules`, in which `CFBundleName` and
 * `CFBundleDisplayName` are "Lucidio". Nothing else changes: the executable
 * keeps the name `Electron`, so the app is still not packaged and reads the
 * development settings. The bundle ID, the helpers, the fuses and the
 * signature stay the same. The signature does not cover `Info.plist` (fact
 * M20). The `Electron.app` of `node_modules` does not change.
 *
 * The copy is `<cache folder>/<Electron version>/Electron.app`. A copy in its
 * place is complete: `DevelopmentApp` makes it in a temporary folder next to
 * the folder of the version, sets the names, and then renames the temporary
 * folder. On APFS, the copy is a clone, which uses almost no space. On Linux
 * and Windows, the program is the Electron of `node_modules`.
 */
export class DevelopmentApp {
  /** The name of the app in the copy. */
  private static readonly appName = "Lucidio";
  /** The keys of `Info.plist` that get the name. */
  private static readonly nameKeys = ["CFBundleName", "CFBundleDisplayName"] as const;

  constructor(private readonly parts: DevelopmentAppParts) {}

  /** The development app of the repository: the Electron of its `node_modules`, and the copies in `node_modules/.cache/lucidio-development`. */
  static of(repository: string, commands: Commands, log: (line: string) => void): DevelopmentApp {
    return new DevelopmentApp({
      electron: InstalledElectron.read(repository),
      cacheFolder: join(repository, "node_modules", ".cache", "lucidio-development"),
      platform: process.platform,
      commands,
      log,
    });
  }

  /**
   * The path of the program that starts the app. On a Mac, it makes the
   * copy first when the folder of the Electron version is not there, and
   * writes one line to the console. Throws when it cannot make the copy.
   * Then `bun run app` does not start the app with the name "Electron".
   */
  async program(): Promise<string> {
    const { electron, platform, cacheFolder } = this.parts;
    if (platform !== "darwin") return electron.program;
    const bundle = DevelopmentApp.bundleOf(electron.program);
    const folder = join(cacheFolder, electron.version);
    if (!existsSync(folder)) await this.makeCopy(bundle, folder);
    return join(folder, basename(bundle), relative(bundle, electron.program));
  }

  /** Makes the copy of `bundle` in `folder`. An error names the folder of the copy and the cause. */
  private async makeCopy(bundle: string, folder: string): Promise<void> {
    try {
      await this.copyWithName(bundle, folder);
    } catch (error) {
      throw new Error(`Could not make the copy of Electron with the name "${DevelopmentApp.appName}" in ${folder}. ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  }

  /**
   * Copies `bundle` to a temporary folder next to `folder`, sets the name in
   * the copy, and then renames the temporary folder to `folder`. When another
   * start renamed its copy to `folder` first, it uses that copy, and writes no
   * line. In each case, the temporary folder goes.
   */
  private async copyWithName(bundle: string, folder: string): Promise<void> {
    mkdirSync(this.parts.cacheFolder, { recursive: true });
    const temporary = mkdtempSync(join(this.parts.cacheFolder, `.making-${basename(folder)}-`));
    try {
      const copy = join(temporary, basename(bundle));
      cpSync(bundle, copy, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
      for (const key of DevelopmentApp.nameKeys) await this.setName(join(copy, "Contents", "Info.plist"), key);
      if (DevelopmentApp.rename(temporary, folder)) {
        this.parts.log(`Made a copy of Electron with the name "${DevelopmentApp.appName}" for bun run app: ${join(folder, basename(bundle))}`);
      }
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }

  /** Sets the value of `key` in the property list `plist` to the name of the app. */
  private async setName(plist: string, key: string): Promise<void> {
    const result = await this.parts.commands.run("plutil", ["-replace", key, "-string", DevelopmentApp.appName, plist]);
    if (result.exitCode !== 0) throw new Error(`plutil -replace ${key} ended with the exit code ${result.exitCode}. ${result.stderr.trim()}`);
  }

  /**
   * Renames `temporary` to `folder`, and gives true. Gives false when
   * another start made `folder` first: `rename(2)` does not replace a folder
   * that has files. Throws for each other error.
   */
  private static rename(temporary: string, folder: string): boolean {
    try {
      renameSync(temporary, folder);
      return true;
    } catch (error) {
      if (existsSync(folder)) return false;
      throw error;
    }
  }

  /** The app bundle of the Electron program on a Mac. The program is `<name>.app/Contents/MacOS/<program>`. */
  private static bundleOf(program: string): string {
    const macOS = dirname(program);
    const contents = dirname(macOS);
    const bundle = dirname(contents);
    if (basename(macOS) !== "MacOS" || basename(contents) !== "Contents" || !bundle.endsWith(".app")) {
      throw new Error(`The Electron program ${program} is not in an app bundle: <name>.app/Contents/MacOS/<program>.`);
    }
    return bundle;
  }
}
