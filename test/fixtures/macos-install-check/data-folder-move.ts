import type { CheckConsole } from "../otel-collector/check-report.ts";
import type { AppProcesses } from "./app-processes.ts";
import type { InstallCheckFiles } from "./install-check-files.ts";
import type { InstallCheckPaths } from "./install-check-paths.ts";
import { InstallCheckRecord } from "./install-check-record.ts";

/** What `DataFolderMove` uses. */
export interface DataFolderMoveParts {
  readonly files: InstallCheckFiles;
  readonly processes: AppProcesses;
  readonly paths: InstallCheckPaths;
  readonly console: CheckConsole;
  readonly now: () => Date;
}

/**
 * Moves the data folder of the employee aside before the install check, and
 * back after it (rule 22 of the macOS plan, work item 5). The data folder has
 * the sign-in and the lines that the app did not send yet. Thus the helper
 * only renames it, and never deletes it. `aside` renames the folder, and
 * then writes the record. When it cannot write the record, it renames the
 * folder back. `back` removes the record only after the renames. Each
 * command refuses, and changes nothing, when Lucidio runs, or when a name
 * that it needs has an entry.
 */
export class DataFolderMove {
  private readonly record: InstallCheckRecord;

  constructor(private readonly parts: DataFolderMoveParts) {
    this.record = new InstallCheckRecord(parts.files, parts.paths.record);
  }

  /** Renames the data folder to the name of `asideFolder`, and writes it in the record. Gives the exit code. */
  async aside(): Promise<number> {
    const { files, paths } = this.parts;
    const data = this.record.read();
    const running = await this.parts.processes.runningReason();
    if (running !== undefined) return this.refuse(running);
    if (data.dataFolder !== undefined) return this.refuse(`The data folder is already aside: ${data.dataFolder.to ?? "there was no data folder"}. Run back first.`);
    const facts = files.facts(paths.dataFolder);
    if (facts === undefined) {
      this.record.write({ ...data, dataFolder: { from: paths.dataFolder, to: null, inode: null } });
      this.parts.console.line(`There is no data folder at ${paths.dataFolder}. The record tells that. At the end, back moves only the data folder of the check away.`);
      return 0;
    }
    if (files.facts(paths.asideFolder) !== undefined) return this.refuse(`There is already an entry at ${paths.asideFolder}. The helper does not replace it. Tell the manager.`);
    files.rename(paths.dataFolder, paths.asideFolder);
    try {
      this.record.write({ ...data, dataFolder: { from: paths.dataFolder, to: paths.asideFolder, inode: facts.inode } });
    } catch (error) {
      files.rename(paths.asideFolder, paths.dataFolder);
      throw error;
    }
    this.parts.console.line(`Moved the data folder ${paths.dataFolder} to ${paths.asideFolder}. The record is ${paths.record}.`);
    return 0;
  }

  /**
   * Renames the data folder of the check to a name with the time, renames
   * the data folder of the employee back, and removes the record. Gives the
   * exit code.
   */
  async back(): Promise<number> {
    const { files, paths } = this.parts;
    const moved = this.record.read().dataFolder;
    const running = await this.parts.processes.runningReason();
    if (running !== undefined) return this.refuse(running);
    if (moved === undefined) return this.refuse(`There is no record of a data folder that is aside. The record is ${paths.record}.`);
    if (moved.to !== null && files.facts(moved.to)?.inode !== moved.inode) {
      return this.refuse(`The folder ${moved.to} is not there, or it is another folder. The helper changes nothing. Tell the manager.`);
    }
    const checkFolder = paths.checkDataFolder(this.parts.now().toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "-"));
    const hasCheckFolder = files.facts(moved.from) !== undefined;
    if (hasCheckFolder && files.facts(checkFolder) !== undefined) return this.refuse(`There is already an entry at ${checkFolder}. The helper does not replace it. Tell the manager.`);
    if (hasCheckFolder) {
      files.rename(moved.from, checkFolder);
      this.parts.console.line(`Moved the data folder of the check to ${checkFolder}. It has the sign-in of the check. Move it to the Trash when you do not need it.`);
    }
    if (moved.to === null) {
      this.parts.console.line("There was no data folder before the check.");
    } else {
      files.rename(moved.to, moved.from);
      this.parts.console.line(`Moved the data folder back to ${moved.from}.`);
    }
    this.record.write({});
    return 0;
  }

  private refuse(reason: string): number {
    this.parts.console.line(reason);
    return 1;
  }
}
