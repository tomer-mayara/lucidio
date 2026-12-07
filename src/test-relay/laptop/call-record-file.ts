import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import type { CallLine, CallSink } from "../call-record/call-line.ts";

/**
 * The call record of one start of the laptop part: a local JSON Lines file
 * in UTF-8 (plan of Phase 0 task 6, rule 7). `write()` adds each line to the
 * file at once, so that each line stays when the laptop part stops with no
 * clean stop. The approach is that of the traffic file of the app (browser
 * capture plan, item 12).
 *
 * The lines have the bodies of the calls. Thus the file has mode 0600, and
 * each folder that `create()` makes has mode 0700: only the account of the
 * person who runs the test can read the file or open these folders. After a
 * person writes the result, that person deletes the file (rule 8).
 *
 * Each start writes a new file, `calls-<start time>.jsonl`. The time has "-"
 * in the place of each ":", because some systems, for example Windows, do
 * not accept ":" in a file name.
 */
export class CallRecordFile implements CallSink {
  /** The mode of each folder that `create()` makes, and the mode of the file. */
  private static readonly modes = { folder: 0o700, file: 0o600 } as const;

  private closed = false;

  private constructor(
    /** The path of the file: the folder and the name. */
    readonly path: string,
    /** The file descriptor. Do not use it after close, because the system can give the number to another file. */
    private readonly descriptor: number,
  ) {}

  /**
   * Makes the file for the start of the laptop part at `start`, in `folder`.
   * Makes the folder and its missing parents with mode 0700, and does not
   * change a folder that exists. Throws when a file with the same name
   * exists. Thus the laptop part never adds lines to the record of an earlier
   * start.
   */
  static create(folder: string, start: Date): CallRecordFile {
    mkdirSync(folder, { recursive: true, mode: CallRecordFile.modes.folder });
    const path = join(folder, `calls-${start.toISOString().replaceAll(":", "-")}.jsonl`);
    // The flag "ax" makes a new file to add lines to, and fails when the file exists.
    return new CallRecordFile(path, openSync(path, "ax", CallRecordFile.modes.file));
  }

  /** Writes the line at the end of the file at once. Throws after close. */
  write(line: CallLine): void {
    if (this.closed) throw new Error("The call record is closed.");
    appendFileSync(this.descriptor, `${JSON.stringify(line)}\n`);
  }

  /** Closes the file. A second call does nothing. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    closeSync(this.descriptor);
  }
}
