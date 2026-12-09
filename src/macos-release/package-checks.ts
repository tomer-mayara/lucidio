import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { BundleEntries } from "./bundle-entries.ts";
import { CheckResult } from "./check-result.ts";
import type { Commands } from "./command-runner.ts";
import { type Component, InstallerPackage } from "./installer-package.ts";
import { PolicyFolderScript } from "./policy-folder-script.ts";

/** One line of `lsbom -p fm/`: an entry of the payload of a component package. */
interface PayloadEntry {
  /** The path in the payload, for example `./Lucidio.app/Contents`. The entry `.` is the install location. */
  readonly path: string;
  /** The mode in octal, as lsbom gives it. For example `40755` for a folder, and `100644` for a file. */
  readonly mode: string;
  /** The user ID of the owner. */
  readonly owner: string;
  /** The group ID. */
  readonly group: string;
}

/**
 * The checks of `Lucidio-<version>.pkg` (rules 9 and 16 of the macOS plan),
 * with `pkgutil` and `lsbom`. In stage A, the package has no signature. Only
 * the policy folder component has a script, the `postinstall` of
 * `PolicyFolderScript` (decision I19). The checks open a copy of the package
 * in a temporary folder, and delete it at the end.
 *
 * `pkgbuild` keeps the extended attributes of each file in an entry
 * `._<name>` of the payload, for example `com.apple.provenance`, and the
 * signatures that osx-sign gives to the files that are not Mach-O
 * (`com.apple.cs.*`). The check of the app payload does not fail for these
 * entries, but it gives their number in a note. The installer puts them back
 * as extended attributes (fact M15). `pkgbuild` also puts the extended
 * attributes of the script in the file `._postinstall` of the scripts. The
 * check of the scripts gives a note for it.
 */
export class PackageChecks {
  /** The owner and the group of each entry of a payload: `root` (0) and `wheel` (0). */
  private static readonly root = "0";
  /** The write bits of the group and of the others. */
  private static readonly groupOrOthersWrite = 0o022;
  /** The scripts in the `PackageInfo` of the policy folder component, with no space between the tags, as `pkgbuild` writes them for one `postinstall` script. */
  private static readonly postinstallOnly = '<scripts><postinstall file="./postinstall" timeout="600"/></scripts>';

  constructor(private readonly commands: Commands) {}

  /** Runs each check on the package at `packagePath`, whose app component has `app` of `version`. Throws when pkgutil cannot open the package. */
  async run(packagePath: string, app: string, version: string): Promise<CheckResult[]> {
    const signature = await this.signature(packagePath);
    const folder = mkdtempSync(join(tmpdir(), "lucidio-package-checks-"));
    try {
      const expanded = join(folder, "expanded");
      const result = await this.commands.run("pkgutil", ["--expand", packagePath, expanded]);
      if (result.exitCode !== 0) throw new Error(`pkgutil --expand stopped with the exit code ${result.exitCode}. ${result.stderr.trim()}`);
      return [
        signature,
        PackageChecks.components(expanded),
        await this.appComponent(expanded, app, version),
        await this.policyFolderComponent(expanded, version),
        PackageChecks.scripts(expanded),
      ];
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  /** The package has no signature (stage A). Stage B signs it with the Developer ID Installer identity (item 7). */
  private async signature(packagePath: string): Promise<CheckResult> {
    const result = await this.commands.run("pkgutil", ["--check-signature", packagePath]);
    const status = /^\s*Status: (.*)$/m.exec(result.stdout)?.[1].trim();
    const problems: string[] = [];
    if (status === undefined) problems.push(`pkgutil --check-signature gives no status. It ended with the exit code ${result.exitCode}. ${result.stderr.trim()}`);
    else if (status !== "no signature") problems.push(`pkgutil --check-signature gives "Status: ${status}". A package of stage A has no signature.`);
    return new CheckResult("the package has no signature (stage A, rule 16)", problems);
  }

  /** The package has the distribution file and the two component packages, and no other file. */
  private static components(expanded: string): CheckResult {
    const components = [InstallerPackage.app, InstallerPackage.policyFolder];
    const names = readdirSync(expanded).sort();
    const expected = ["Distribution", ...components.map((component) => component.file)];
    const problems: string[] = [];
    for (const name of names) {
      if (!expected.includes(name)) problems.push(`The package has ${name}, which rule 9 does not have.`);
    }
    if (!names.includes("Distribution")) problems.push("The package does not have the Distribution file.");
    for (const component of components) {
      if (!names.includes(component.file)) problems.push(PackageChecks.missing(component));
    }
    return new CheckResult("the package has the two component packages of rule 9", problems);
  }

  /** The app component: its properties, and a payload with each entry of the app, owned by root and wheel, with no write for the group or the others. */
  private async appComponent(expanded: string, app: string, version: string): Promise<CheckResult> {
    const name = "the app component has the properties and the payload of rule 9";
    const component = InstallerPackage.app;
    const packageInfo = PackageChecks.packageInfoOf(expanded, component);
    if (packageInfo === undefined) return new CheckResult(name, [PackageChecks.missing(component)]);
    const problems = [
      ...PackageChecks.packageInfo(component, packageInfo, version, []),
      ...PackageChecks.bundle(packageInfo, version),
      ...PackageChecks.bundleProperties(packageInfo),
    ];
    const payload = await this.payload(join(expanded, component.file));
    problems.push(...PackageChecks.appPayload(payload), ...PackageChecks.appFiles(payload, app));
    const appleDouble = payload.filter((entry) => PackageChecks.isAppleDouble(entry.path));
    const notes =
      appleDouble.length === 0
        ? []
        : [
            `The payload has ${appleDouble.length} entries ._<name>, for example ${appleDouble[0].path}. pkgbuild puts the extended attributes of a file in them, for example com.apple.provenance, and the signatures that osx-sign gives to the files that are not Mach-O. The check does not fail for them. The installer puts them back as extended attributes (fact M15).`,
          ];
    return new CheckResult(name, problems, notes);
  }

  /** The policy folder component: its properties, and a payload with only the folder, with `root`, `wheel` and `755` (fact M10). */
  private async policyFolderComponent(expanded: string, version: string): Promise<CheckResult> {
    const name = "the policy folder component has the properties and the payload of rule 9";
    const component = InstallerPackage.policyFolder;
    const packageInfo = PackageChecks.packageInfoOf(expanded, component);
    if (packageInfo === undefined) return new CheckResult(name, [PackageChecks.missing(component)]);
    // The installer gives the owner and the mode of the payload to a folder that is already there (fact M10).
    const problems = PackageChecks.packageInfo(component, packageInfo, version, [["overwrite-permissions", "true"]]);
    for (const entry of await this.payload(join(expanded, component.file))) {
      if (entry.path !== ".") problems.push(`The payload has ${entry.path}. The policy folder component installs only the folder.`);
      else if (entry.mode !== "40755" || entry.owner !== PackageChecks.root || entry.group !== PackageChecks.root) {
        problems.push(`The payload gives the policy folder the mode ${entry.mode}, the owner ${entry.owner} and the group ${entry.group}. Rule 9 needs the mode 40755, root (0) and wheel (0).`);
      }
    }
    return new CheckResult(name, problems);
  }

  /** The `PackageInfo` of the component in the opened package, or undefined when the package does not have the component. */
  private static packageInfoOf(expanded: string, component: Component): string | undefined {
    const folder = join(expanded, component.file);
    return existsSync(folder) ? readFileSync(join(folder, "PackageInfo"), "utf8") : undefined;
  }

  /**
   * The attributes of `<pkg-info>` that do not have the values of rule 9.
   * Each component has its identifier, the version, its install location, the
   * attributes `more`, not relocatable, the authorization of root and no
   * action after the install.
   */
  private static packageInfo(component: Component, packageInfo: string, version: string, more: ReadonlyArray<readonly [string, string]>): string[] {
    const expected: ReadonlyArray<readonly [string, string]> = [
      ["identifier", component.identifier],
      ["version", version],
      ["install-location", component.installLocation],
      ...more,
      ["relocatable", "false"],
      ["auth", "root"],
      ["postinstall-action", "none"],
    ];
    const attributes = PackageChecks.attributesOf(/<pkg-info\b([^>]*)>/.exec(packageInfo)?.[1] ?? "");
    const problems: string[] = [];
    for (const [key, value] of expected) {
      const actual = attributes.get(key);
      if (actual === undefined) problems.push(`The PackageInfo of ${component.file} does not have ${key}. Rule 9 needs "${value}".`);
      else if (actual !== value) problems.push(`The PackageInfo of ${component.file} has ${key}="${actual}". Rule 9 needs "${value}".`);
    }
    return problems;
  }

  /**
   * Only the policy folder component has a script: `postinstall`, with the
   * text of `PolicyFolderScript` and its mode, and its `PackageInfo` names
   * only that script (rule 9, decision I19). The check reads the mode of the
   * script that `pkgutil --expand` wrote: it is the mode in the package, also
   * with another umask.
   */
  private static scripts(expanded: string): CheckResult {
    const name = "only the policy folder component has a script, postinstall, with the text of PolicyFolderScript and the mode 755 (rule 9, decision I19)";
    const policyFolder = PackageChecks.policyFolderScript(expanded);
    return new CheckResult(name, [...PackageChecks.appScripts(expanded), ...policyFolder.problems], policyFolder.notes);
  }

  /** The problems of the app component with scripts. It has none (rule 9). */
  private static appScripts(expanded: string): string[] {
    const { app, policyFolder } = InstallerPackage;
    const packageInfo = PackageChecks.packageInfoOf(expanded, app);
    if (packageInfo === undefined) return [PackageChecks.missing(app)];
    const reason = `Rule 9 gives a script only to ${policyFolder.file}.`;
    const problems: string[] = [];
    if (existsSync(join(expanded, app.file, "Scripts"))) problems.push(`The component package ${app.file} has scripts. ${reason}`);
    if (/<scripts\b/.test(packageInfo)) problems.push(`The PackageInfo of ${app.file} has scripts. ${reason}`);
    return problems;
  }

  /** The problems and the notes of the scripts of the policy folder component: only `postinstall`, with the text and the mode of `PolicyFolderScript`. */
  private static policyFolderScript(expanded: string): { problems: string[]; notes: string[] } {
    const component = InstallerPackage.policyFolder;
    const packageInfo = PackageChecks.packageInfoOf(expanded, component);
    if (packageInfo === undefined) return { problems: [PackageChecks.missing(component)], notes: [] };
    const script = PolicyFolderScript.fileName;
    const folder = join(expanded, component.file, "Scripts");
    const names = existsSync(folder) ? readdirSync(folder).sort() : [];
    const problems: string[] = [];
    const notes: string[] = [];
    for (const name of names) {
      if (name === `._${script}`) {
        notes.push(
          `The scripts of ${component.file} also have ${name}. pkgbuild puts the extended attributes of the script in this file, for example com.apple.provenance. The installer runs only preinstall and postinstall (man pkgbuild). Thus the check does not fail for this file.`,
        );
      } else if (name !== script) problems.push(`The scripts of ${component.file} have ${name}. Rule 9 gives the component only the script ${script}.`);
    }
    if (!names.includes(script)) problems.push(`The component package ${component.file} does not have the script ${script} (decision I19).`);
    else {
      const path = join(folder, script);
      if (readFileSync(path, "utf8") !== PolicyFolderScript.text) problems.push(`The script ${script} of ${component.file} does not have the text of PolicyFolderScript.`);
      const mode = statSync(path).mode & 0o7777;
      if (mode !== PolicyFolderScript.mode) problems.push(`The script ${script} of ${component.file} has the mode ${mode.toString(8)}. Rule 9 needs ${PolicyFolderScript.mode.toString(8)}.`);
    }
    const inPackageInfo = PackageChecks.scriptsOf(packageInfo);
    if (inPackageInfo !== PackageChecks.postinstallOnly) {
      problems.push(`The PackageInfo of ${component.file} has ${inPackageInfo === "" ? "no scripts" : inPackageInfo}. Rule 9 needs ${PackageChecks.postinstallOnly}.`);
    }
    return { problems, notes };
  }

  /** Each `<scripts>` element of a `PackageInfo`, with no space between the tags, or "" when it has none. */
  private static scriptsOf(packageInfo: string): string {
    const elements = packageInfo.match(/<scripts\b[^>]*\/>|<scripts\b[\s\S]*?<\/scripts>/g) ?? [];
    return elements.map((element) => element.replace(/>\s+</g, "><")).join("");
  }

  /** The bundle of the app component: `Lucidio.app`, with the bundle ID and the two versions. */
  private static bundle(packageInfo: string, version: string): string[] {
    const keys = ["path", "id", "CFBundleShortVersionString", "CFBundleVersion"];
    const text = (attributes: ReadonlyMap<string, string>): string => keys.map((key) => `${key}="${attributes.get(key) ?? ""}"`).join(" ");
    const expected = text(new Map([["path", "./Lucidio.app"], ["id", InstallerPackage.bundleId], ["CFBundleShortVersionString", version], ["CFBundleVersion", version]]));
    const bundles = [...packageInfo.matchAll(/<bundle\b([^>]*)>/g)].map((match) => PackageChecks.attributesOf(match[1])).filter((attributes) => attributes.has("path"));
    if (bundles.length === 1 && text(bundles[0]) === expected) return [];
    const actual = bundles.length === 0 ? "no bundle" : bundles.map((attributes) => `the bundle ${text(attributes)}`).join(" and ");
    return [`The PackageInfo of ${InstallerPackage.app.file} has ${actual}. Rule 9 needs ${expected}.`];
  }

  /** The four component properties of rule 9, as `pkgbuild` writes them in the `PackageInfo`. */
  private static bundleProperties(packageInfo: string): string[] {
    const id = InstallerPackage.bundleId;
    const problems: string[] = [];
    if (PackageChecks.lists(packageInfo, "bundle-version")) problems.push(`The app component checks the version of ${id}. Rule 9 needs BundleIsVersionChecked false.`);
    if (PackageChecks.lists(packageInfo, "relocate")) problems.push(`The app component can move ${id} to where the person put the app. Rule 9 needs BundleIsRelocatable false.`);
    if (!PackageChecks.lists(packageInfo, "strict-identifier")) problems.push(`The app component does not need the bundle ID ${id} at its path. Rule 9 needs BundleHasStrictIdentifier true.`);
    if (!PackageChecks.lists(packageInfo, "upgrade-bundle")) problems.push(`The app component does not replace ${id} with upgrade. Rule 9 needs BundleOverwriteAction upgrade.`);
    return problems;
  }

  /** True when the element `element` of the `PackageInfo` has the bundle of the app. */
  private static lists(packageInfo: string, element: string): boolean {
    const content = new RegExp(`<${element}>([\\s\\S]*?)</${element}>`).exec(packageInfo)?.[1] ?? "";
    return content.includes(`<bundle id="${InstallerPackage.bundleId}"/>`);
  }

  /**
   * The owners, the modes and the paths of the app payload. The entry `.` is
   * `/Applications`. It must have the mode 0, as `pkgbuild --component` gives
   * it, so that the installer does not change `/Applications`.
   */
  private static appPayload(payload: readonly PayloadEntry[]): string[] {
    const problems: string[] = [];
    for (const entry of payload) {
      if (entry.path === ".") {
        if (entry.mode !== "0") {
          problems.push(
            `The payload gives /Applications the mode ${entry.mode}, the owner ${entry.owner} and the group ${entry.group}. /Applications has root, admin and 775 on a Mac, and the package says overwrite-permissions. Make the app component with pkgbuild --component.`,
          );
        }
        continue;
      }
      if (entry.path !== "./Lucidio.app" && entry.path !== "./._Lucidio.app" && !entry.path.startsWith("./Lucidio.app/")) {
        problems.push(`The payload has ${entry.path}, which is not in Lucidio.app.`);
        continue;
      }
      if (entry.owner !== PackageChecks.root || entry.group !== PackageChecks.root) {
        problems.push(`${entry.path} has the owner ${entry.owner} and the group ${entry.group}, not root (0) and wheel (0).`);
      }
      if ((Number.parseInt(entry.mode, 8) & PackageChecks.groupOrOthersWrite) !== 0) problems.push(`${entry.path} has the mode ${entry.mode}: the group or the others can write.`);
    }
    return problems;
  }

  /** The entries of the app payload are the folders, the files and the links of `app` on the disk. The entries `._<name>` are not. */
  private static appFiles(payload: readonly PayloadEntry[], app: string): string[] {
    const top = `./${basename(app)}`;
    const onDisk = [top, ...BundleEntries.list(app).map((entry) => `${top}/${entry.path}`)];
    const inApp = new Set(onDisk);
    const inPayload = new Set(payload.map((entry) => entry.path));
    const problems: string[] = [];
    for (const entry of payload) {
      if ((entry.path === top || entry.path.startsWith(`${top}/`)) && !PackageChecks.isAppleDouble(entry.path) && !inApp.has(entry.path)) {
        problems.push(`The payload has ${entry.path}, which the app does not have.`);
      }
    }
    for (const path of onDisk) {
      if (!inPayload.has(path)) problems.push(`The payload does not have ${path} of the app.`);
    }
    return problems;
  }

  /** The entries of the payload of the component package in `folder`, from `lsbom -p fm/` on its `Bom`. */
  private async payload(folder: string): Promise<PayloadEntry[]> {
    const result = await this.commands.run("lsbom", ["-p", "fm/", join(folder, "Bom")]);
    if (result.exitCode !== 0) throw new Error(`lsbom stopped with the exit code ${result.exitCode}. ${result.stderr.trim()}`);
    return result.stdout
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [path, mode, owners] = line.split("\t");
        const [owner, group] = (owners ?? "").split("/");
        return { path, mode: mode ?? "", owner: owner ?? "", group: group ?? "" };
      });
  }

  /** The attributes in the text of a start tag, for example `id="ai.lucidio.app"`. */
  private static attributesOf(tag: string): Map<string, string> {
    return new Map([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((match): [string, string] => [match[1], match[2]]));
  }

  /** True when the last name of `path` starts with `._`: the extended attributes of a file. */
  private static isAppleDouble(path: string): boolean {
    return /(^|\/)\._[^/]*$/.test(path);
  }

  private static missing(component: Component): string {
    return `The package does not have the component package ${component.file}.`;
  }
}
