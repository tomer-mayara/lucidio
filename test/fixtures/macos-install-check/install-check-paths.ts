import { join } from "node:path";

/**
 * The paths of the install check (work item 5 of the macOS plan). The paths
 * of the system are fixed. The paths in the home folder of the employee come
 * from `home`, so that a test can use a temporary folder.
 */
export class InstallCheckPaths {
  static readonly applications = "/Applications";
  static readonly app = "/Applications/Lucidio.app";
  /** The folder of the system with the policy folder in it. Its owner is root, and the group admin cannot write to it. */
  static readonly systemSupport = "/Library/Application Support";
  static readonly policyFolder = "/Library/Application Support/Lucidio";
  static readonly policyFile = "/Library/Application Support/Lucidio/policy.json";
  /** The log of the installer of macOS. Each account can read it. */
  static readonly installLog = "/var/log/install.log";
  static readonly bundleId = "ai.lucidio.app";
  /** The identifiers of the two component packages, for `pkgutil` (rule 9). */
  static readonly packageIds = ["ai.lucidio.app.pkg.app", "ai.lucidio.app.pkg.policy-folder"] as const;
  /** The item of the key of the cookies in the keychain, if Electron uses the name of the app. Not verified. */
  static readonly keychainItem = "Lucidio Safe Storage";

  constructor(
    /** The home folder of the employee. */
    readonly home: string,
  ) {}

  private get support(): string {
    return join(this.home, "Library", "Application Support");
  }

  /** The data folder of the installed app: the sign-in, the event log and the single-instance lock (rule 7). */
  get dataFolder(): string {
    return join(this.support, "Lucidio");
  }

  /** The name of the data folder of the employee while the check runs (rule 22). */
  get asideFolder(): string {
    return join(this.support, "Lucidio (before the install check)");
  }

  /** The name of the data folder of the check after the check. `stamp` is the time, for example `2026-12-09T10-15-00Z`. */
  checkDataFolder(stamp: string): string {
    return join(this.support, `Lucidio (install check ${stamp})`);
  }

  /** The record of the check: the folder that is aside, and the mark in the install log. It is not in a folder that the check moves. */
  get record(): string {
    return join(this.support, "Lucidio install check.json");
  }

  /** The files that macOS can make for the bundle ID of the app in the home folder. Rule 22 does not name them. */
  get bundleIdFiles(): string[] {
    const library = join(this.home, "Library");
    return [
      join(library, "Preferences", `${InstallCheckPaths.bundleId}.plist`),
      join(library, "Saved Application State", `${InstallCheckPaths.bundleId}.savedState`),
      join(library, "Caches", InstallCheckPaths.bundleId),
      join(library, "HTTPStorages", InstallCheckPaths.bundleId),
    ];
  }
}
