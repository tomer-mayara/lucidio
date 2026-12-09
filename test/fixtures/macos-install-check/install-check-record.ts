import type { InstallCheckFiles } from "./install-check-files.ts";

/** Where the data folder of the employee went: `to` is null when there was no data folder before the check. */
export interface MovedFolder {
  readonly from: string;
  readonly to: string | null;
  /** The inode of the folder, to find out that the folder at `to` is still that folder. Null with no folder. */
  readonly inode: number | null;
}

/** What the record of the install check keeps between two commands of the helper. */
export interface RecordData {
  readonly dataFolder?: MovedFolder;
  /** The size of the install log at the last command `install-log`: the next command shows the lines after it. */
  readonly installLogOffset?: number;
}

/**
 * The record of the install check (work item 5 of the macOS plan): a JSON
 * file in the home folder of the employee, with the mode 600. It keeps the
 * new name of the data folder until the command `back`, and the mark in the
 * install log.
 */
export class InstallCheckRecord {
  constructor(
    private readonly files: InstallCheckFiles,
    private readonly path: string,
  ) {}

  /** The data of the record, or no data when there is no record. Throws when the file is not a record of the check. */
  read(): RecordData {
    if (this.files.facts(this.path) === undefined) return {};
    let data: unknown;
    try {
      data = JSON.parse(this.files.readText(this.path));
    } catch {
      data = undefined;
    }
    if (!InstallCheckRecord.isRecord(data)) throw new Error(`The record ${this.path} is not a record of the install check. Tell the manager.`);
    return data;
  }

  /** Writes the data in place of the record. With no data, removes the record. */
  write(data: RecordData): void {
    if (data.dataFolder === undefined && data.installLogOffset === undefined) {
      if (this.files.facts(this.path) !== undefined) this.files.removeFile(this.path);
      return;
    }
    this.files.replaceText(this.path, `${JSON.stringify(data, undefined, 2)}\n`);
  }

  private static isRecord(data: unknown): data is RecordData {
    if (typeof data !== "object" || data === null || Array.isArray(data)) return false;
    const { dataFolder, installLogOffset } = data as Record<string, unknown>;
    if (installLogOffset !== undefined && !(Number.isSafeInteger(installLogOffset) && (installLogOffset as number) >= 0)) return false;
    if (dataFolder === undefined) return true;
    if (typeof dataFolder !== "object" || dataFolder === null) return false;
    const { from, to, inode } = dataFolder as Record<string, unknown>;
    return typeof from === "string" && (to === null ? inode === null : typeof to === "string" && Number.isSafeInteger(inode));
  }
}
