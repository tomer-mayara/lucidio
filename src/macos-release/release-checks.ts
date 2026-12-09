import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { AppFuses, type FuseState } from "./app-fuses.ts";
import type { AsarEntry } from "./asar-archive.ts";
import { CheckResult } from "./check-result.ts";
import { CodeSigner } from "./code-signer.ts";
import type { Commands } from "./command-runner.ts";
import { DownloadPageAddress } from "./download-page-address.ts";
import { InstallerPackage } from "./installer-package.ts";
import { PackageChecks } from "./package-checks.ts";
import { SignatureChecks } from "./signature-checks.ts";

/** The files in `app.asar`: the port of `AsarArchive`. */
export interface AsarContent {
  /** Each file and each link in the archive, sorted by the path. */
  entries(): AsarEntry[];
  /** The content of the file at `path` in the archive. Throws for a link. */
  read(path: string): Uint8Array;
  /** The SHA-256 of the header of the archive, in hexadecimal. */
  headerSha256(): string;
}

/** The fuses of the Electron binary of the app: the port of `AppFuses`. */
export interface FuseWire {
  /** The state of each fuse, by the name of the fuse. */
  read(): Promise<ReadonlyMap<string, FuseState>>;
}

/** What the release checks look at. */
export interface ReleaseBuild {
  /** The path of the signed `Lucidio.app`. */
  readonly app: string;
  /** The path of `Lucidio-<version>.pkg`. */
  readonly packagePath: string;
  /** The version of the app: the version of package.json (rule 1). */
  readonly version: string;
  /** The files of the staged app (rule 2). */
  readonly stagedFiles: readonly string[];
}

/**
 * The release checks of the built app and of its package (rule 16 of the
 * macOS plan): the checks of the column "In test:macos". Each check gives a
 * result that a test can read. `SignatureChecks` and `PackageChecks` have the
 * checks of the signature and of the package. They run the tools of macOS
 * with a `Commands`.
 */
export class ReleaseChecks {
  /** The minimum macOS: the minimum of Electron 45 (decision I15). */
  private static readonly minimumMacOS = "13.0";

  constructor(
    /** The files in `app.asar` of the app. */
    private readonly archive: AsarContent,
    /** The fuses of the Electron binary of the app. */
    private readonly fuses: FuseWire,
    /** Runs `plutil`, `codesign`, `pkgutil` and `lsbom`. */
    private readonly commands: Commands,
  ) {}

  /**
   * Runs each check. The check of the hardened runtime runs only when
   * `CodeSigner.hardenedRuntime` is on: not in stage A (decision I18).
   * Throws when a tool cannot open the package.
   */
  async run(build: ReleaseBuild): Promise<CheckResult[]> {
    return [
      await this.infoPlist(build.app, build.version),
      this.asarFiles(build.stagedFiles),
      await this.fuseValues(),
      this.noDownloadPage(),
      ...(await new SignatureChecks(this.commands, CodeSigner.hardenedRuntime).run(build.app)),
      ...(await new PackageChecks(this.commands).run(build.packagePath, build.app, build.version)),
    ];
  }

  /**
   * `Info.plist` of the app has the bundle ID (decision I3), the two versions
   * (rule 1), the minimum macOS (decision I15), and the hash of the header of
   * `app.asar` (rule 3, fact A15).
   */
  async infoPlist(app: string, version: string): Promise<CheckResult> {
    const name = "Info.plist has the bundle ID, the versions, the minimum macOS and the hash of app.asar (rule 16)";
    const result = await this.commands.run("plutil", ["-convert", "json", "-o", "-", join(app, "Contents", "Info.plist")]);
    const plist: unknown = result.exitCode === 0 ? JSON.parse(result.stdout) : undefined;
    if (typeof plist !== "object" || plist === null) return new CheckResult(name, [`plutil cannot read Info.plist: ${result.stderr.trim()}`]);
    const values = new Map(Object.entries(plist));
    const expected: ReadonlyArray<readonly [string, unknown]> = [
      ["CFBundleIdentifier", InstallerPackage.bundleId],
      ["CFBundleShortVersionString", version],
      ["CFBundleVersion", version],
      ["LSMinimumSystemVersion", ReleaseChecks.minimumMacOS],
      ["ElectronAsarIntegrity", { "Resources/app.asar": { algorithm: "SHA256", hash: this.archive.headerSha256() } }],
    ];
    const problems: string[] = [];
    for (const [key, value] of expected) {
      if (!values.has(key)) problems.push(`Info.plist does not have ${key}. The app needs ${JSON.stringify(value)}.`);
      else if (!isDeepStrictEqual(values.get(key), value)) problems.push(`Info.plist has ${key} ${JSON.stringify(values.get(key))}. The app needs ${JSON.stringify(value)}.`);
    }
    return new CheckResult(name, problems);
  }

  /**
   * Rule 2: `app.asar` has each file of the staged app, and no other file.
   * The content of each file is in `app.asar`, not in `app.asar.unpacked/`,
   * and no file is a link.
   */
  asarFiles(stagedFiles: readonly string[]): CheckResult {
    const staged = new Set(stagedFiles);
    const entries = this.archive.entries();
    const problems: string[] = [];
    for (const entry of entries) {
      if (!staged.has(entry.path)) problems.push(`app.asar has ${entry.path}, which is not a file of the staged app.`);
      else if (entry.type === "link") problems.push(`${entry.path} in app.asar is a link.`);
      else if (entry.unpacked) problems.push(`${entry.path} is not in app.asar: its content is in app.asar.unpacked/.`);
    }
    const inArchive = new Set(entries.map((entry) => entry.path));
    for (const file of stagedFiles) {
      if (!inArchive.has(file)) problems.push(`app.asar does not have ${file} of the staged app.`);
    }
    return new CheckResult("app.asar has only the files of the staged app (rule 2)", problems);
  }

  /** Rule 3: each fuse of the Electron binary has its value of rule 3, and the binary has no other fuse. */
  async fuseValues(): Promise<CheckResult> {
    const fuses = await this.fuses.read();
    const problems: string[] = [];
    for (const [name, value] of AppFuses.values) {
      const state = fuses.get(name);
      if (state === undefined) problems.push(`The Electron binary does not have the fuse ${name}.`);
      else if (state !== value) problems.push(`The fuse ${name} is ${state}. Rule 3 sets it ${value}.`);
    }
    for (const name of fuses.keys()) {
      if (!AppFuses.values.has(name)) problems.push(`The Electron binary has the fuse ${name}, which rule 3 does not set.`);
    }
    return new CheckResult("each fuse has its value of rule 3", problems);
  }

  /**
   * Rule 5: no file in `app.asar` has an address of the download page. The
   * check reads each byte as one character. Thus it also finds an address in
   * a file that is not text, for example an icon.
   */
  noDownloadPage(): CheckResult {
    const problems: string[] = [];
    for (const entry of this.archive.entries()) {
      if (entry.type !== "file") continue;
      const content = this.archive.read(entry.path);
      const text = Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString("latin1");
      for (const address of DownloadPageAddress.find(text)) problems.push(`${entry.path} has the address ${address} of the download page.`);
    }
    return new CheckResult("app.asar has no address of the download page (rule 5)", problems);
  }
}
