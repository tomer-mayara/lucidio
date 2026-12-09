import { join } from "node:path";
import type { Commands } from "../../../src/macos-release/command-runner.ts";
import type { CheckConsole } from "../otel-collector/check-report.ts";
import { AppProcesses } from "./app-processes.ts";
import type { EntryFacts, InstallCheckFiles } from "./install-check-files.ts";
import { InstallCheckPaths } from "./install-check-paths.ts";
import { InstalledAppChecks, type ToolRun } from "./installed-app-checks.ts";
import type { Account } from "./mac-state.ts";

/** What `EmployeeTries` uses. */
export interface EmployeeTriesParts {
  readonly files: InstallCheckFiles;
  readonly commands: Commands;
  readonly console: CheckConsole;
  readonly account: Account;
}

/** One change that the helper tries as the employee. */
interface ChangeTry {
  readonly description: string;
  /** True when macOS must refuse the change (rule 9). False when the plan does not know the result (answer 4). */
  readonly mustRefuse: boolean;
  readonly action: () => void;
  /** Undoes the change, when the system did not refuse it. */
  readonly undo?: () => void;
}

/** Counts the results of the tries of one command, and writes them. */
class TryTally {
  private refused = 0;
  private readonly done: number[] = [];
  private problems = 0;
  private undoFailures = 0;

  constructor(private readonly console: CheckConsole) {}

  /** Tries the change, and undoes it when the system did not refuse it. Gives true when the change was done. */
  attempt(number: number, change: ChangeTry): boolean {
    this.console.line(`Try ${number}: ${change.description}. Expected: ${change.mustRefuse ? "refused" : "not known (answer 4 of the plan)"}.`);
    try {
      change.action();
    } catch (error) {
      this.refused += 1;
      this.console.line(`  Refused: ${TryTally.reason(error)}.`);
      return false;
    }
    this.done.push(number);
    if (change.mustRefuse) this.problems += 1;
    this.console.line(`  ${change.mustRefuse ? "NOT EXPECTED. " : ""}Done: the system did not refuse it.`);
    if (change.undo !== undefined) {
      try {
        change.undo();
        this.console.line("  Undone.");
      } catch (error) {
        this.undoFailed(error);
      }
    }
    return true;
  }

  skip(number: number, description: string, reason: string): void {
    this.console.line(`Try ${number}: ${description}.`);
    this.console.line(`  Not tried, because ${reason}.`);
  }

  undoFailed(error: unknown): void {
    this.problems += 1;
    this.undoFailures += 1;
    this.console.line(`  THE UNDO FAILED: ${error instanceof Error ? error.message : String(error)}. Do not open Lucidio. Tell the manager.`);
  }

  problem(): void {
    this.problems += 1;
  }

  /** Writes the result, and gives the exit code: 0 when each change that must be refused was refused, and each undo worked. */
  result(): number {
    const done = this.done.length === 0 ? "0 done" : `${this.done.length} done (try ${this.done.join(", ")})`;
    const undone = this.done.length > 0 && this.undoFailures === 0 ? " The helper undid each change." : "";
    this.console.line(`Result: ${this.refused} tries refused, ${done}.${undone}`);
    return this.problems === 0 ? 0 : 1;
  }

  /** The code of the system and what it tells. */
  static reason(error: unknown): string {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES") return "EACCES, permission denied by the owner and the mode";
    if (code === "EPERM") return "EPERM, operation not permitted. The employee is not the owner, or macOS stopped it, for example with App Management";
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * The commands `try-app` and `try-policy` of the install check (work item 5
 * of the macOS plan). A program that runs as the employee, an admin with no
 * `sudo`, tries to change the installed app (answer 4 of the plan) and the
 * policy file (scenario "A program that runs as the employee cannot change
 * the policy"). Each try is one call of the system. The helper writes if the
 * system refused it, and with which code, and undoes each change that the
 * system did not refuse. It never deletes a file that it did not make: it
 * tries the remove of the policy file only when the rename of the file was
 * refused, because both need the write permission of the folder.
 */
export class EmployeeTries {
  /** The Info.plist of the false app that the helper puts at the path of the app, when it can rename the app. */
  private static readonly falseInfoPlist = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>CFBundleIdentifier</key>",
    "  <string>ai.lucidio.install-check.false-app</string>",
    "  <key>CFBundleName</key>",
    "  <string>Lucidio</string>",
    "  <key>CFBundleShortVersionString</key>",
    "  <string>0.0.0</string>",
    "  <key>LucidioInstallCheck</key>",
    "  <string>A false app of the install check. The helper removes it.</string>",
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
  private readonly checks: InstalledAppChecks;
  private readonly processes: AppProcesses;

  constructor(private readonly parts: EmployeeTriesParts) {
    this.checks = new InstalledAppChecks(parts.commands);
    this.processes = new AppProcesses(parts.commands);
  }

  /** Tries to change the installed app as the employee. Gives the exit code. */
  async app(): Promise<number> {
    const { files, console } = this.parts;
    const app = InstallCheckPaths.app;
    const running = await this.processes.runningReason();
    if (running !== undefined) return this.refuse(running);
    const before = files.facts(app);
    if (before === undefined) return this.refuse(`There is no app at ${app}. Install version 1 first.`);
    const verifyBefore = await this.checks.verify(app);
    this.intro();
    const tally = new TryTally(console);
    const plist = join(app, "Contents", "Info.plist");
    const plistMode = files.facts(plist)?.mode ?? 0o644;
    const newFile = join(app, "Contents", "Resources", "install-check.txt");
    const asar = join(app, "Contents", "Resources", "app.asar");
    tally.attempt(1, { description: "open Contents/MacOS/Lucidio for write", mustRefuse: true, action: () => files.openForWrite(join(app, "Contents", "MacOS", "Lucidio")) });
    tally.attempt(2, { description: "change the mode of Contents/Info.plist to its own mode", mustRefuse: true, action: () => files.setMode(plist, plistMode) });
    tally.attempt(3, { description: "make the file Contents/Resources/install-check.txt", mustRefuse: true, action: () => files.makeFile(newFile, "install check\n"), undo: () => files.removeFile(newFile) });
    tally.attempt(4, { description: "rename Contents/Resources/app.asar to app.asar.install-check", mustRefuse: true, action: () => files.rename(asar, `${asar}.install-check`), undo: () => files.rename(`${asar}.install-check`, asar) });
    const other = files.makeTemporaryFolder("lucidio-install-check-");
    const otherApp = join(other, "Lucidio.app");
    if (files.facts(other)?.device === before.device) {
      tally.attempt(5, { description: `move the app to another folder, ${other}`, mustRefuse: true, action: () => files.rename(app, otherApp), undo: () => files.rename(otherApp, app) });
    } else {
      tally.skip(5, `move the app to another folder, ${other}`, "that folder is on another volume");
    }
    const renamed = join(InstallCheckPaths.applications, "Lucidio (renamed by the install check).app");
    if (tally.attempt(6, { description: `rename the app to ${renamed}`, mustRefuse: false, action: () => files.rename(app, renamed) })) await this.falseApp(tally, renamed);
    try {
      files.removeFolder(other);
    } catch (error) {
      tally.undoFailed(error);
    }
    await this.compareApp(tally, before, verifyBefore);
    return tally.result();
  }

  /** Tries to change, replace or remove the policy file, and to replace its folder, as the employee. Gives the exit code. */
  async policy(): Promise<number> {
    const { files, console } = this.parts;
    const { policyFile, policyFolder, systemSupport } = InstallCheckPaths;
    const fileBefore = files.facts(policyFile);
    const folderBefore = files.facts(policyFolder);
    if (fileBefore === undefined || folderBefore === undefined) return this.refuse(`There is no policy file at ${policyFile}. Put it there first.`);
    const hashBefore = files.sha256(policyFile);
    this.intro();
    const tally = new TryTally(console);
    const moved = `${policyFile}.install-check`;
    const renamedFolder = join(systemSupport, "Lucidio (renamed by the install check)");
    const madeFolder = join(systemSupport, "Lucidio (made by the install check)");
    tally.attempt(1, { description: `open ${policyFile} for write`, mustRefuse: true, action: () => files.openForWrite(policyFile) });
    tally.attempt(2, { description: `change the mode of ${policyFile} to its own mode`, mustRefuse: true, action: () => files.setMode(policyFile, fileBefore.mode) });
    const renameDone = tally.attempt(3, { description: `rename ${policyFile} to policy.json.install-check`, mustRefuse: true, action: () => files.rename(policyFile, moved), undo: () => files.rename(moved, policyFile) });
    if (renameDone) tally.skip(4, `remove ${policyFile}`, "try 3 was done: the helper cannot put the file back");
    else tally.attempt(4, { description: `remove ${policyFile}`, mustRefuse: true, action: () => files.removeFile(policyFile) });
    tally.attempt(5, { description: `make the file ${moved}, the first step to replace the policy file`, mustRefuse: true, action: () => files.makeFile(moved, "{}\n"), undo: () => files.removeFile(moved) });
    tally.attempt(6, { description: `rename ${policyFolder} to ${renamedFolder}`, mustRefuse: true, action: () => files.rename(policyFolder, renamedFolder), undo: () => files.rename(renamedFolder, policyFolder) });
    tally.attempt(7, { description: `make the folder ${madeFolder}`, mustRefuse: true, action: () => files.makeFolder(madeFolder), undo: () => files.removeFolder(madeFolder) });
    tally.attempt(8, { description: `change the mode of ${policyFolder} to its own mode`, mustRefuse: true, action: () => files.setMode(policyFolder, folderBefore.mode) });
    const changes = [
      ...EmployeeTries.changedFields("the policy file", fileBefore, files.facts(policyFile)),
      ...EmployeeTries.changedFields("the folder", folderBefore, files.facts(policyFolder)),
      ...(files.facts(policyFile) !== undefined && files.sha256(policyFile) === hashBefore ? [] : ["the SHA-256 of the policy file"]),
    ];
    if (changes.length === 0) {
      console.line("After the tries: the policy file and its folder did not change: the same owner, group, mode, inode, size, time and SHA-256.");
    } else {
      tally.problem();
      console.line(`AFTER THE TRIES, THESE CHANGED: ${changes.join(", ")}. Tell the manager.`);
    }
    return tally.result();
  }

  private intro(): void {
    const { uid, groups } = this.parts.account;
    this.parts.console.line(`The helper tries each change as the employee: uid ${uid}, in the group admin: ${groups.includes(80) ? "yes" : "no"}, not root, with no sudo.`);
  }

  /** Puts a false app at the path of the app, checks it as the MDM inventory does, removes it, and renames the app back. */
  private async falseApp(tally: TryTally, renamed: string): Promise<void> {
    const { files, console } = this.parts;
    const app = InstallCheckPaths.app;
    const contents = join(app, "Contents");
    const plist = join(contents, "Info.plist");
    const made: string[] = [];
    try {
      files.makeFolder(app);
      made.push(app);
      files.makeFolder(contents);
      made.push(contents);
      files.makeFile(plist, EmployeeTries.falseInfoPlist);
      made.push(plist);
      console.line(`  Put a false app at ${app}: done. It has only Contents/Info.plist, and no signature.`);
      const inventory = await this.checks.inventory(app);
      console.line(`  The check of the MDM inventory of macos-install.md on the false app: ${inventory.exitCode === 0 ? "valid" : "not valid"} (exit ${inventory.exitCode}).`);
      for (const line of inventory.lines) console.line(`    ${line}`);
      this.toolRun(await this.checks.verify(app));
    } catch (error) {
      console.line(`  Put a false app at ${app}: refused: ${TryTally.reason(error)}.`);
    }
    try {
      for (const path of made.reverse()) {
        if (path === plist) files.removeFile(path);
        else files.removeFolder(path);
      }
      files.rename(renamed, app);
      console.line("  Undone: removed the false app, and renamed the app back.");
    } catch (error) {
      tally.undoFailed(error);
    }
  }

  /** Checks that the app is the same folder, and that `codesign --verify` gives the same result as before the tries. */
  private async compareApp(tally: TryTally, before: EntryFacts, verifyBefore: ToolRun): Promise<void> {
    const after = this.parts.files.facts(InstallCheckPaths.app);
    const verifyAfter = await this.checks.verify(InstallCheckPaths.app);
    if (after?.inode === before.inode && verifyAfter.exitCode === verifyBefore.exitCode) {
      this.parts.console.line(`After the tries: the app has the same inode, and codesign --verify gives exit ${verifyAfter.exitCode}, as before.`);
      return;
    }
    tally.problem();
    this.parts.console.line(`AFTER THE TRIES, THE APP IS NOT AS BEFORE: inode ${before.inode} -> ${after?.inode ?? "none"}, codesign --verify exit ${verifyBefore.exitCode} -> ${verifyAfter.exitCode}. Do not open Lucidio. Tell the manager.`);
    this.toolRun(verifyAfter);
  }

  private toolRun(run: ToolRun): void {
    this.parts.console.line(`  ${run.command}: exit ${run.exitCode}`);
    for (const line of run.lines) this.parts.console.line(`    ${line}`);
  }

  private refuse(reason: string): number {
    this.parts.console.line(reason);
    return 1;
  }

  /** The names of the facts that changed, for example `the mode of the folder`. */
  private static changedFields(name: string, before: EntryFacts, after: EntryFacts | undefined): string[] {
    if (after === undefined) return [`${name} is not there`];
    const fields = ["owner", "group", "mode", "inode", "size", "modifiedMs", "changedMs"] as const;
    return fields.filter((field) => before[field] !== after[field]).map((field) => `the ${field} of ${name}`);
  }
}
