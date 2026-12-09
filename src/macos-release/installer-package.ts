import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Commands } from "./command-runner.ts";
import { PolicyFolderScript } from "./policy-folder-script.ts";

/** A component package of `Lucidio-<version>.pkg` (rule 9 of the macOS plan). */
export interface Component {
  /** The package identifier, for example for `pkgutil --forget`. */
  readonly identifier: string;
  /** The name of the component package in the product archive. */
  readonly file: string;
  /** The folder that the payload goes in. The entry `.` of the payload is this folder. */
  readonly installLocation: string;
}

/**
 * Makes `Lucidio-<version>.pkg` from the signed app (rule 9 of the macOS
 * plan, work items 4 and 9): a product archive with a distribution file, two
 * component packages, one script and no signature (stage A). Only the policy
 * folder component has a script, the `postinstall` of `PolicyFolderScript`
 * (decision I19). It runs `pkgbuild`, `pkgutil` and `productbuild` with a
 * `Commands`.
 *
 * The app component comes from `pkgbuild --component`. In that mode, the
 * payload does not give an owner or a mode to `/Applications`: its entry `.`
 * has the mode 0. With `--root`, the entry `.` has the owner, the group and
 * the mode of the root folder, `root`, `wheel` and `755`, but `/Applications`
 * has `root`, `admin` and `775`. The package says
 * `overwrite-permissions="true"`, so the installer can then change
 * `/Applications`. But only `--root` accepts a component property list. Thus
 * InstallerPackage gives the properties of rule 9 in another way: it opens the
 * component package with `pkgutil --expand`, turns off the version check in
 * its `PackageInfo`, and closes it with `pkgutil --flatten`. `pkgbuild` sets
 * the other three properties of rule 9 itself: not relocatable, a strict
 * bundle ID, and "upgrade".
 *
 * The policy folder component comes from `pkgbuild --root` with an empty root
 * folder with the mode `755`. Its payload has one entry: the folder itself,
 * with `root`, `wheel` and `755` (fact M10). The installer does not give this
 * owner and mode to a folder that is already there (fact M17). Thus
 * `pkgbuild --scripts` also gets a folder with the `postinstall` script of
 * `PolicyFolderScript`, which repairs the folder.
 */
export class InstallerPackage {
  /** The bundle ID of the app (decision I3). */
  static readonly bundleId = "ai.lucidio.app";
  /** The app, in `/Applications`. */
  static readonly app: Component = { identifier: "ai.lucidio.app.pkg.app", file: "app.pkg", installLocation: "/Applications" };
  /** The folder of the policy file. The package makes the folder, and never puts a file in it. */
  static readonly policyFolder: Component = {
    identifier: "ai.lucidio.app.pkg.policy-folder",
    file: "policy-folder.pkg",
    installLocation: "/Library/Application Support/Lucidio",
  };

  /** The version check of the bundle in the `PackageInfo` of `pkgbuild --component`. */
  private static readonly versionCheck = /<bundle-version>\s*<bundle id="ai\.lucidio\.app"\/>\s*<\/bundle-version>/;

  constructor(private readonly commands: Commands) {}

  /** The name of the package of a version, for example `Lucidio-0.2.0.pkg`. */
  static fileName(version: string): string {
    return `Lucidio-${version}.pkg`;
  }

  /**
   * The distribution file of the package: the product with the bundle ID and
   * the version, so that the install log shows the version (fact M15), and
   * the two component packages of the version. Only on the system volume,
   * with no choices and no JavaScript (`require-scripts="false"` is about the
   * JavaScript of the distribution file, not about the script of a component,
   * fact A19), for Apple silicon (decision I2) and macOS 13.0 or later
   * (decision I15). An interactive install asks the person to quit the app
   * (`must-close`).
   */
  static distribution(version: string): string {
    const { app, policyFolder } = InstallerPackage;
    return `<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="1">
    <title>Lucidio</title>
    <product id="${InstallerPackage.bundleId}" version="${version}"/>
    <options customize="never" require-scripts="false" hostArchitectures="arm64"/>
    <domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>
    <volume-check>
        <allowed-os-versions>
            <os-version min="13.0"/>
        </allowed-os-versions>
    </volume-check>
    <choices-outline>
        <line choice="default">
            <line choice="${app.identifier}"/>
            <line choice="${policyFolder.identifier}"/>
        </line>
    </choices-outline>
    <choice id="default"/>
    <choice id="${app.identifier}" visible="false">
        <pkg-ref id="${app.identifier}"/>
    </choice>
    <pkg-ref id="${app.identifier}" version="${version}" onConclusion="none">${app.file}</pkg-ref>
    <pkg-ref id="${app.identifier}">
        <must-close>
            <app id="${InstallerPackage.bundleId}"/>
        </must-close>
    </pkg-ref>
    <choice id="${policyFolder.identifier}" visible="false">
        <pkg-ref id="${policyFolder.identifier}"/>
    </choice>
    <pkg-ref id="${policyFolder.identifier}" version="${version}" onConclusion="none">${policyFolder.file}</pkg-ref>
</installer-gui-script>
`;
  }

  /**
   * The `PackageInfo` of the app component with no version check of the
   * bundle: `BundleIsVersionChecked` false of rule 9. Thus the installer also
   * replaces a later version, and IT can go back (rule 11, fact M4). Throws
   * when `pkgbuild` wrote the check in a form that this class does not know.
   */
  static withoutVersionCheck(packageInfo: string): string {
    if (!InstallerPackage.versionCheck.test(packageInfo)) {
      throw new Error(
        `The PackageInfo of pkgbuild does not check the version of the bundle ${InstallerPackage.bundleId} in one known form. Thus InstallerPackage cannot turn the check off.`,
      );
    }
    return packageInfo.replace(InstallerPackage.versionCheck, "<bundle-version/>");
  }

  /**
   * Makes `Lucidio-<version>.pkg` in the folder `out` from the signed app at
   * `app`, and gives its path. Replaces a package of the same version in
   * `out`. Throws when a tool fails.
   */
  async make(app: string, version: string, out: string): Promise<string> {
    const work = mkdtempSync(join(tmpdir(), "lucidio-installer-"));
    try {
      const components = join(work, "components");
      mkdirSync(components);
      await this.makeAppComponent(app, version, work, join(components, InstallerPackage.app.file));
      await this.makePolicyFolderComponent(version, work, join(components, InstallerPackage.policyFolder.file));
      const distribution = join(work, "distribution.xml");
      writeFileSync(distribution, InstallerPackage.distribution(version));
      const path = join(out, InstallerPackage.fileName(version));
      rmSync(path, { force: true });
      await this.runTool("productbuild", ["--distribution", distribution, "--package-path", components, path]);
      return path;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  /** Makes the component package of the app at `path`, with the properties of rule 9. */
  private async makeAppComponent(app: string, version: string, work: string, path: string): Promise<void> {
    const { identifier, installLocation } = InstallerPackage.app;
    const fromPkgbuild = join(work, "app-from-pkgbuild.pkg");
    await this.runTool("pkgbuild", ["--component", app, "--identifier", identifier, "--version", version, "--install-location", installLocation, fromPkgbuild]);
    const expanded = join(work, "app-expanded");
    await this.runTool("pkgutil", ["--expand", fromPkgbuild, expanded]);
    const packageInfo = join(expanded, "PackageInfo");
    writeFileSync(packageInfo, InstallerPackage.withoutVersionCheck(readFileSync(packageInfo, "utf8")));
    await this.runTool("pkgutil", ["--flatten", expanded, path]);
  }

  /**
   * Makes the component package of the policy folder at `path`, from an empty
   * root folder with the mode 755, and a scripts folder with the
   * `postinstall` script of `PolicyFolderScript` (decision I19).
   */
  private async makePolicyFolderComponent(version: string, work: string, path: string): Promise<void> {
    const { identifier, installLocation } = InstallerPackage.policyFolder;
    const root = join(work, "policy-folder-root");
    mkdirSync(root);
    chmodSync(root, 0o755);
    const scripts = join(work, "policy-folder-scripts");
    mkdirSync(scripts);
    const script = join(scripts, PolicyFolderScript.fileName);
    writeFileSync(script, PolicyFolderScript.text);
    // pkgbuild keeps the mode of the file. writeFileSync uses the umask, and chmodSync does not.
    chmodSync(script, PolicyFolderScript.mode);
    await this.runTool("pkgbuild", ["--root", root, "--scripts", scripts, "--identifier", identifier, "--version", version, "--install-location", installLocation, path]);
  }

  /** Runs a tool, and throws when it ends with an exit code that is not 0. */
  private async runTool(program: string, args: readonly string[]): Promise<void> {
    const result = await this.commands.run(program, args);
    if (result.exitCode !== 0) throw new Error(`${program} stopped with the exit code ${result.exitCode}. ${result.stderr.trim()}`);
  }
}
