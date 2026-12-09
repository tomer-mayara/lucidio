import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppFuses } from "./app-fuses.ts";
import { AppPackager } from "./app-packager.ts";
import { AsarArchive } from "./asar-archive.ts";
import type { CheckResult } from "./check-result.ts";
import { CodeSigner } from "./code-signer.ts";
import { CommandRunner, type Commands } from "./command-runner.ts";
import { InstalledElectron } from "./installed-electron.ts";
import { InstallerPackage } from "./installer-package.ts";
import { ReleaseChecks } from "./release-checks.ts";
import { StagedApp } from "./staged-app.ts";

/** What `PackageBuild` made, and the results of the release checks. */
export interface BuiltPackage {
  /** The path of `Lucidio.app`. */
  readonly app: string;
  /** The path of `Lucidio-<version>.pkg`. */
  readonly packagePath: string;
  /** The version of the app and of the package. */
  readonly version: string;
  /** The result of each release check. */
  readonly results: readonly CheckResult[];
}

/**
 * Makes the app and the package of stage A on a Mac, with no Apple account,
 * no key and no sudo (work item 4 of the macOS plan), and runs the release
 * checks (rule 16). `bun run package:mac` and `bun run test:macos` use it.
 * The steps: copy the files of the app (rule 2), make the app with
 * `@electron/packager`, set the fuses (rule 3), sign the app ad hoc (rule 6),
 * and make the package (rule 9). In stage A, the signature has no hardened
 * runtime (decision I18), and the package has no signature.
 */
export class PackageBuild {
  constructor(
    /** The root folder of the repository, after `bun run build`. */
    private readonly repository: string,
    /** Writes a line for the person who runs the command. */
    private readonly log: (line: string) => void,
    /** Runs the tools of macOS. */
    private readonly commands: Commands = new CommandRunner(),
  ) {}

  /**
   * Makes the app and the package in `out`, and runs the release checks.
   * Throws when a step stops with an error. `version` takes the place of the
   * version of package.json: only the manual install check of work item 5
   * gives it, for a second version of the same code (`StagedApp.copy`).
   */
  async make(out: string, version?: string): Promise<BuiltPackage> {
    const staging = mkdtempSync(join(tmpdir(), "lucidio-staged-app-"));
    try {
      const staged = StagedApp.copy(this.repository, join(staging, "app"), version);
      this.log(`Copied ${staged.files.length} files of Lucidio ${staged.version} to ${staged.folder}.`);
      const app = await new AppPackager().package(staged, InstalledElectron.read(this.repository), out);
      const fuses = new AppFuses(app);
      await fuses.set();
      this.log(`Made ${app}, and set its fuses.`);
      await new CodeSigner().sign(app);
      this.log(`Signed ${app} ad hoc, ${CodeSigner.hardenedRuntime ? "with the hardened runtime" : "with no hardened runtime (decision I18)"}.`);
      const packagePath = await new InstallerPackage(this.commands).make(app, staged.version, out);
      this.log(`Made ${packagePath}, with no signature.`);
      const archive = AsarArchive.open(join(app, "Contents", "Resources", "app.asar"));
      const results = await new ReleaseChecks(archive, fuses, this.commands).run({ app, packagePath, version: staged.version, stagedFiles: staged.files });
      return { app, packagePath, version: staged.version, results };
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
}
