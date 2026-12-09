import { join } from "node:path";
import type { Commands } from "../../../src/macos-release/command-runner.ts";
import type { CheckConsole } from "../otel-collector/check-report.ts";
import { AppProcesses } from "./app-processes.ts";
import { EntryDescription } from "./entry-description.ts";
import { EventLogRuns } from "./event-log-runs.ts";
import type { EntryFacts, InstallCheckFiles } from "./install-check-files.ts";
import { InstallCheckPaths } from "./install-check-paths.ts";
import { InstalledAppChecks, type ToolRun } from "./installed-app-checks.ts";
import { ToolOutputs } from "./tool-outputs.ts";

/** The account that runs the check. */
export interface Account {
  readonly uid: number;
  /** The group IDs of the account. 80 is admin. */
  readonly groups: readonly number[];
}

/** What `MacState` uses. */
export interface MacStateParts {
  readonly files: InstallCheckFiles;
  readonly commands: Commands;
  readonly paths: InstallCheckPaths;
  readonly console: CheckConsole;
  readonly now: () => Date;
  readonly account: Account;
}

/** The counts of the entries of the app that tell if only root can change the app. */
interface BundleCounts {
  entries: number;
  notRoot: number;
  notWheel: number;
  groupOrOtherWrite: number;
  links: number;
  appleDouble: string[];
}

/**
 * The command `state` of the install check (work item 5 of the macOS plan).
 * It writes what the steps record: the owner, the group, the mode and the
 * ACL of /Applications, of the installed app and of the policy folder, the
 * `._` entries and the extended attributes of the app, the checks of
 * `macos-install.md`, the version, the receipts, the keychain item, the
 * processes of Lucidio, the data folders, and the files of the bundle ID in
 * the home folder. It changes nothing. It does not read the keychain item,
 * a cookie or a line of the event log.
 */
export class MacState {
  private static readonly groupAdmin = 80;
  /** The most names of `._` entries that the state gives as examples. */
  private static readonly mostExamples = 3;
  private readonly checks: InstalledAppChecks;
  private readonly processes: AppProcesses;

  constructor(private readonly parts: MacStateParts) {
    this.checks = new InstalledAppChecks(parts.commands);
    this.processes = new AppProcesses(parts.commands);
  }

  async print(): Promise<void> {
    const { console, now, account } = this.parts;
    console.line(`State of the install check at ${now().toISOString()}.`);
    console.line(`The helper runs as uid ${account.uid}, ${account.uid === 0 ? "as root" : "not as root"}. The account is in the group admin: ${account.groups.includes(MacState.groupAdmin) ? "yes" : "no"}.`);
    await this.entry(InstallCheckPaths.applications);
    await this.app();
    await this.receipts();
    await this.policyFolder();
    const entries = this.parts.files.names(InstallCheckPaths.systemSupport).filter((name) => /^(\._)?Lucidio/.test(name));
    console.line(`Entries of ${InstallCheckPaths.systemSupport} with a name that starts with Lucidio or ._Lucidio: ${entries.length === 0 ? "none" : entries.join(", ")}.`);
    await this.keychain();
    await this.processLines();
    this.dataFolders();
    for (const path of this.parts.paths.bundleIdFiles) this.line(path, this.parts.files.facts(path));
  }

  /** Writes the facts and the ACL of an entry of the system, and gives its facts. */
  private async entry(path: string): Promise<EntryFacts | undefined> {
    const facts = this.parts.files.facts(path);
    if (facts === undefined) {
      this.parts.console.line(`${path}: not there.`);
      return undefined;
    }
    const acl = ToolOutputs.aclEntries((await this.parts.commands.run("ls", ["-led", path])).stdout);
    this.parts.console.line(`${path}: ${EntryDescription.of(facts, this.parts.account.uid)}, ${acl.length === 0 ? "no ACL" : `ACL ${acl.join("; ")}`}.`);
    return facts;
  }

  private async app(): Promise<void> {
    const app = InstallCheckPaths.app;
    if ((await this.entry(app)) === undefined) return;
    const counts = this.count(app, "", { entries: 0, notRoot: 0, notWheel: 0, groupOrOtherWrite: 0, links: 0, appleDouble: [] });
    const { console, commands } = this.parts;
    console.line(`  Entries in the app: ${counts.entries}. Owner not root: ${counts.notRoot}. Group not wheel: ${counts.notWheel}. Write for the group or the others: ${counts.groupOrOtherWrite}. Links: ${counts.links}.`);
    const examples = counts.appleDouble.length === 0 ? "" : `, for example ${counts.appleDouble.slice(0, MacState.mostExamples).join(", ")}`;
    console.line(`  Names that start with ._: ${counts.appleDouble.length}${examples}.`);
    console.line(`  ACL entries in the app (ls -leR): ${ToolOutputs.aclEntryCount((await commands.run("ls", ["-leR", app])).stdout)}.`);
    const attributes = [...ToolOutputs.attributeCounts((await commands.run("xattr", ["-r", app])).stdout)].sort(([a], [b]) => a.localeCompare(b));
    console.line(`  Extended attributes (xattr -r): ${attributes.length === 0 ? "none" : attributes.map(([name, count]) => `${name} ${count}`).join(", ")}.`);
    this.toolRun(await this.checks.verify(app), "  ");
    this.toolRun(await this.checks.assess(app), "  ");
    this.toolRun(await this.checks.details(app), "  ");
    const inventory = await this.checks.inventory(app);
    console.line(`  The check of the MDM inventory of macos-install.md, with the Team ID ${InstalledAppChecks.exampleTeamId}: ${inventory.exitCode === 0 ? "valid" : "not valid"} (exit ${inventory.exitCode}).`);
    // The keychain trusts the code hash of an ad hoc app (the risk of the keychain in the plan). Thus the state shows it.
    const codeHash = (await this.checks.codeHash(app)) ?? "not found";
    console.line(`  The code hash (codesign -dvvv): ${codeHash}. Each ad hoc version has another one.`);
    this.toolRun(await this.checks.version(app), "  ");
  }

  /** Counts the entries in the folder of the app, and in each folder in it. `relative` is the path of the folder in the app. */
  private count(folder: string, relative: string, counts: BundleCounts): BundleCounts {
    for (const name of this.parts.files.names(folder)) {
      const facts = this.parts.files.facts(join(folder, name));
      if (facts === undefined) continue;
      const path = relative === "" ? name : `${relative}/${name}`;
      counts.entries += 1;
      if (facts.owner !== 0) counts.notRoot += 1;
      if (facts.group !== 0) counts.notWheel += 1;
      if (facts.kind !== "link" && (facts.mode & 0o022) !== 0) counts.groupOrOtherWrite += 1;
      if (facts.kind === "link") counts.links += 1;
      if (name.startsWith("._")) counts.appleDouble.push(path);
      if (facts.kind === "folder") this.count(join(folder, name), path, counts);
    }
    return counts;
  }

  private async receipts(): Promise<void> {
    for (const id of InstallCheckPaths.packageIds) {
      const result = await this.parts.commands.run("pkgutil", ["--pkg-info", id]);
      const lines = `${result.stdout}\n${result.stderr}`.split("\n").filter((line) => line.trim() !== "");
      this.parts.console.line(`pkgutil --pkg-info ${id}: exit ${result.exitCode}`);
      for (const line of lines) {
        const seconds = /^install-time: (\d+)$/.exec(line)?.[1];
        this.parts.console.line(`  ${line}${seconds === undefined ? "" : ` (${new Date(Number(seconds) * 1000).toISOString()})`}`);
      }
    }
  }

  private async policyFolder(): Promise<void> {
    const { files, console } = this.parts;
    if ((await this.entry(InstallCheckPaths.policyFolder)) === undefined) return;
    const names = files.names(InstallCheckPaths.policyFolder);
    if (names.length === 0) console.line("  The folder is empty.");
    for (const name of names) {
      const path = join(InstallCheckPaths.policyFolder, name);
      const facts = files.facts(path);
      if (facts === undefined) continue;
      console.line(`  ${name}: ${EntryDescription.of(facts, this.parts.account.uid)}, ${facts.size} bytes, inode ${facts.inode}, changed ${new Date(facts.changedMs).toISOString()}${facts.kind === "file" ? `, SHA-256 ${this.sha256(path)}` : ""}.`);
    }
  }

  private sha256(path: string): string {
    try {
      return this.parts.files.sha256(path);
    } catch (error) {
      return `not readable (${(error as NodeJS.ErrnoException).code ?? "error"})`;
    }
  }

  /** Only tells if the item is there: `security` with no `-g` and no `-w` does not read the key, and its output is not shown. */
  private async keychain(): Promise<void> {
    const result = await this.parts.commands.run("security", ["find-generic-password", "-s", InstallCheckPaths.keychainItem]);
    const state = result.exitCode === 0 ? "there. The helper does not read it" : result.exitCode === 44 ? "not there" : `not known (security exit ${result.exitCode})`;
    this.parts.console.line(`The keychain item "${InstallCheckPaths.keychainItem}": ${state}.`);
  }

  private async processLines(): Promise<void> {
    const now = this.parts.now().getTime();
    const running = (await this.processes.list()).map((process) => `PID ${process.pid}, started ${Math.floor(process.seconds / 60)} min ago (${new Date(now - process.seconds * 1000).toISOString()}), ${process.path}`);
    this.parts.console.line(`Lucidio processes: ${running.length === 0 ? "none" : running.join("; ")}.`);
  }

  private dataFolders(): void {
    const { files, paths, console } = this.parts;
    this.line(paths.dataFolder, files.facts(paths.dataFolder));
    for (const line of new EventLogRuns(files).linesOfTheCheck(paths)) console.line(`  ${line}`);
    this.line(paths.asideFolder, files.facts(paths.asideFolder));
  }

  /** Writes the facts of an entry in the home folder, with the size of a file. */
  private line(path: string, facts: EntryFacts | undefined): void {
    const size = facts?.kind === "file" ? `, ${facts.size} bytes` : "";
    this.parts.console.line(`${path}: ${facts === undefined ? "not there" : `${EntryDescription.of(facts, this.parts.account.uid)}${size}`}.`);
  }

  private toolRun(run: ToolRun, indent: string): void {
    this.parts.console.line(`${indent}${run.command}: exit ${run.exitCode}`);
    for (const line of run.lines) this.parts.console.line(`${indent}  ${line}`);
  }
}
