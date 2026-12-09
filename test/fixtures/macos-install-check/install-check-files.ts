import { createHash } from "node:crypto";
import { chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The kind of an entry of the file system. A link is not followed. */
export type EntryKind = "folder" | "file" | "link" | "other";

/** What the install check reads of an entry: the data of `lstat`. */
export interface EntryFacts {
  readonly kind: EntryKind;
  /** The user ID of the owner. 0 is root. */
  readonly owner: number;
  /** The group ID. 0 is wheel, 20 is staff and 80 is admin on macOS. */
  readonly group: number;
  /** The permission bits, with setuid, setgid and sticky: for example 0o755. */
  readonly mode: number;
  /** The ID of the volume. A rename between two volumes fails. */
  readonly device: number;
  readonly inode: number;
  /** The size in bytes. */
  readonly size: number;
  /** The time of the last change of the data, in ms. */
  readonly modifiedMs: number;
  /** The time of the last change of the data or of the owner, the mode or the name, in ms. */
  readonly changedMs: number;
}

/** The text of a file from an offset, and the size of the file when it was read. */
export interface TextFrom {
  readonly text: string;
  /** The offset after the last byte that the read gave. */
  readonly end: number;
}

/**
 * The file system of the install check (work item 5 of the macOS plan): the
 * port of `NodeInstallCheckFiles`. The unit tests give a fake. Each change is
 * one call of the system, so that the check can tell which call the system
 * refused. A refused call throws an error with the `code` of the system, for
 * example `EACCES` or `EPERM`.
 */
export interface InstallCheckFiles {
  /** The facts of the entry, or undefined when there is no entry at the path. */
  facts(path: string): EntryFacts | undefined;
  /** The names of the entries of a folder, sorted. */
  names(folder: string): string[];
  rename(from: string, to: string): void;
  /** Opens a file for write, writes nothing, and closes it. */
  openForWrite(path: string): void;
  setMode(path: string, mode: number): void;
  /** Makes a new file with the mode 600. Throws `EEXIST` when there is an entry at the path. */
  makeFile(path: string, text: string): void;
  /** Makes a new folder with the mode 700. Throws `EEXIST` when there is an entry at the path. */
  makeFolder(path: string): void;
  removeFile(path: string): void;
  /** Removes an empty folder. Throws `ENOTEMPTY` when the folder has an entry. */
  removeFolder(path: string): void;
  readText(path: string): string;
  /** The SHA-256 of the bytes of a file, in hex. */
  sha256(path: string): string;
  /** Writes the whole text in place of the file, with the mode 600: first to a new file, which then takes the place of the file. */
  replaceText(path: string, text: string): void;
  /** The text from the byte `offset` to the end of the file. */
  readFrom(path: string, offset: number): TextFrom;
  /** Makes a new empty folder with the mode 700 in the temporary folder of the system. Its name starts with `prefix`. */
  makeTemporaryFolder(prefix: string): string;
}

/** The file system of the install check, with the calls of Node. See `InstallCheckFiles`. */
export class NodeInstallCheckFiles implements InstallCheckFiles {
  /** The mode of each file and folder that the check makes: only the employee's account can read it. */
  private static readonly fileMode = 0o600;
  private static readonly folderMode = 0o700;

  facts(path: string): EntryFacts | undefined {
    try {
      const stats = lstatSync(path);
      const kind = stats.isDirectory() ? "folder" : stats.isFile() ? "file" : stats.isSymbolicLink() ? "link" : "other";
      return {
        kind,
        owner: stats.uid,
        group: stats.gid,
        mode: stats.mode & 0o7777,
        device: stats.dev,
        inode: stats.ino,
        size: stats.size,
        modifiedMs: stats.mtimeMs,
        changedMs: stats.ctimeMs,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  names(folder: string): string[] {
    return readdirSync(folder).sort();
  }

  rename(from: string, to: string): void {
    renameSync(from, to);
  }

  openForWrite(path: string): void {
    closeSync(openSync(path, "r+"));
  }

  setMode(path: string, mode: number): void {
    chmodSync(path, mode);
  }

  makeFile(path: string, text: string): void {
    // The flag "wx" makes a new file, and fails when the path has an entry.
    writeFileSync(path, text, { flag: "wx", mode: NodeInstallCheckFiles.fileMode });
  }

  makeFolder(path: string): void {
    mkdirSync(path, { mode: NodeInstallCheckFiles.folderMode });
  }

  removeFile(path: string): void {
    unlinkSync(path);
  }

  removeFolder(path: string): void {
    rmdirSync(path);
  }

  readText(path: string): string {
    return readFileSync(path, "utf8");
  }

  sha256(path: string): string {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  }

  replaceText(path: string, text: string): void {
    const next = `${path}.new`;
    writeFileSync(next, text, { mode: NodeInstallCheckFiles.fileMode });
    renameSync(next, path);
  }

  readFrom(path: string, offset: number): TextFrom {
    const descriptor = openSync(path, "r");
    try {
      const chunks: Buffer[] = [];
      let position = offset;
      for (;;) {
        const chunk = Buffer.alloc(64 * 1024);
        const count = readSync(descriptor, chunk, 0, chunk.length, position);
        if (count === 0) break;
        chunks.push(chunk.subarray(0, count));
        position += count;
      }
      return { text: Buffer.concat(chunks).toString("utf8"), end: position };
    } finally {
      closeSync(descriptor);
    }
  }

  makeTemporaryFolder(prefix: string): string {
    return mkdtempSync(join(tmpdir(), prefix));
  }
}
