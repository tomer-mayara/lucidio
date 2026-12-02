import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import type { CaptureRecord, RecordSink } from "../capture/capture-record.ts";

/**
 * The event log: a JSON Lines file, in UTF-8. It adds one line for each
 * record at the end of the file, and never changes a line. It writes each
 * line at once, so a line that it has taken is in the file also when the
 * app stops later without a clean quit.
 */
export class EventLog implements RecordSink {
  /** The name of the file in the data folder of the app. */
  static readonly fileName = "event-log.jsonl";
  /** Only the employee's account can read and write the file. */
  private static readonly fileMode = 0o600;

  /** The file descriptor, or undefined after close(). */
  private file: number | undefined;

  private constructor(file: number) {
    this.file = file;
  }

  /** Opens the log at `path` to add lines. Makes the file with mode 0600, and the folders that are missing. */
  static open(path: string): EventLog {
    mkdirSync(dirname(path), { recursive: true });
    return new EventLog(openSync(path, "a", EventLog.fileMode));
  }

  /** Adds the record as one line. Throws after close(), because the system can give the closed file number to another file. */
  write(record: CaptureRecord): void {
    if (this.file === undefined) throw new Error("The event log is closed.");
    appendFileSync(this.file, `${JSON.stringify(record)}\n`);
  }

  close(): void {
    if (this.file === undefined) return;
    closeSync(this.file);
    this.file = undefined;
  }
}
