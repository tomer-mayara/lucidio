import { existsSync } from "node:fs";
import { join } from "node:path";
import { packager } from "@electron/packager";

/** The options that `AppPackager` gives to `packager()` of `@electron/packager`. Each one is an option of that function. */
export interface PackagerOptions {
  /** The folder of the staged app. */
  readonly dir: string;
  /** The folder in which the packager makes the folder of the app. */
  readonly out: string;
  /** The name of the app, of its executable and of its bundle `<name>.app`. */
  readonly name: string;
  readonly platform: "darwin";
  readonly arch: "arm64";
  readonly electronVersion: string;
  /** `CFBundleIdentifier` in `Info.plist`. */
  readonly appBundleId: string;
  /** `CFBundleShortVersionString` in `Info.plist`. */
  readonly appVersion: string;
  /** `CFBundleVersion` in `Info.plist`. */
  readonly buildVersion: string;
  /** The icon of the bundle: a `.icns` file. */
  readonly icon: string;
  /** More keys for `Info.plist`. */
  readonly extendInfo: { readonly LSMinimumSystemVersion: string };
  /** Put all of the app in `app.asar`, and its hash in `Info.plist` (`ElectronAsarIntegrity`). */
  readonly asar: true;
  /**
   * Write the digest of `ElectronAsarIntegrity` into the Electron Framework
   * (Electron 41 and later). Then Electron refuses an `Info.plist` with
   * another hash of `app.asar`, also when a program changes `app.asar` and
   * `Info.plist` together and signs the app again ad hoc (work item 4). The
   * packager then signs the framework ad hoc. `CodeSigner` signs it again.
   */
  readonly asarIntegrityDigest: true;
  /** Do not remove packages: the staged app has none. */
  readonly prune: false;
  /** Do not remove files: the staged app has only the files of rule 2. */
  readonly junk: false;
  /** Replace the folder of an earlier app. */
  readonly overwrite: true;
  /** The checksums of the Electron ZIP files, for `@electron/get`. */
  readonly download: { readonly checksums: Readonly<Record<string, string>> };
}

/** Makes the folders of the apps from the options: the port of `packager()` of `@electron/packager`. */
export interface AppMaker {
  /** Makes one folder for each platform and architecture, and gives the paths of the folders. */
  make(options: PackagerOptions): Promise<string[]>;
}

/** The files of the staged app: the port of `StagedApp`. */
interface StagedFolder {
  /** The folder of the staged app. */
  readonly folder: string;
  /** The version of the app: three numbers (rule 1). */
  readonly version: string;
}

/** The version of Electron and the checksums of its ZIP files: the port of `InstalledElectron`. */
interface ElectronVersion {
  readonly version: string;
  readonly checksums: Readonly<Record<string, string>>;
}

/**
 * Makes `Lucidio.app` from the staged app, with no signature (work item 2 of
 * the macOS plan). This class wraps `@electron/packager`, and is the only
 * file that imports it (decision I1). The app is for macOS on Apple silicon
 * (decision I2). Its name in Finder, the Dock and the menu is "Lucidio", and
 * its two versions are the version of package.json (rule 1). Its bundle ID
 * is `ai.lucidio.app` (decision I3), and its minimum macOS is 13.0 (decision
 * I15). All of the app is in `app.asar` (rule 2).
 *
 * The packager uses the version of `node_modules/electron/`, and the Electron
 * ZIP file that the install of that package put in the cache of
 * `@electron/get`. With the checksums of the package, it does not download
 * the list of checksums. When the cache does not have the ZIP file, the
 * packager downloads it from GitHub.
 */
export class AppPackager {
  /** The name of the app (rule 1). */
  private static readonly appName = "Lucidio";
  /** The bundle ID (decision I3). */
  private static readonly bundleId = "ai.lucidio.app";
  /** The minimum macOS: the minimum of Electron 45 (decision I15, M6). */
  private static readonly minimumMacOS = "13.0";
  /** `packager()` of `@electron/packager`. */
  private static readonly electronPackager: AppMaker = { make: (options) => packager(options) };

  constructor(private readonly maker: AppMaker = AppPackager.electronPackager) {}

  /**
   * Makes the app from the staged app in a new folder in `out`, and gives the
   * path of `Lucidio.app`. Replaces the folder of an earlier app in `out`.
   * Throws when the staged app has no icon for the bundle.
   */
  async package(app: StagedFolder, electron: ElectronVersion, out: string): Promise<string> {
    const icon = join(app.folder, "assets", "icons", "lucidio.icns");
    if (!existsSync(icon)) throw new Error("The staged app has no assets/icons/lucidio.icns.");
    const folders = await this.maker.make({
      dir: app.folder,
      out,
      name: AppPackager.appName,
      platform: "darwin",
      arch: "arm64",
      electronVersion: electron.version,
      appBundleId: AppPackager.bundleId,
      appVersion: app.version,
      buildVersion: app.version,
      icon,
      extendInfo: { LSMinimumSystemVersion: AppPackager.minimumMacOS },
      asar: true,
      asarIntegrityDigest: true,
      prune: false,
      junk: false,
      overwrite: true,
      download: { checksums: electron.checksums },
    });
    if (folders.length !== 1) throw new Error(`@electron/packager made ${folders.length} app folders. AppPackager makes only one: macOS on Apple silicon.`);
    const path = join(folders[0], `${AppPackager.appName}.app`);
    if (!existsSync(path)) throw new Error(`${folders[0]} has no ${AppPackager.appName}.app.`);
    return path;
  }
}
