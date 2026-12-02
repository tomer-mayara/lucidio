import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import type { CaptureRecord } from "./capture-record.ts";
import { EventLog } from "./event-log.ts";

/**
 * An event log in a local JSON Lines file, in UTF-8. It adds one line for
 * each record at the end of the file, and never changes a line. It writes
 * each line immediately, so a line that it has taken is in the file also when
 * the app stops later without a clean quit. Thus it holds no lines at
 * `close()`.
 */
export class LocalFileEventLog extends EventLog {
  /** The name of the file in the data folder of the app. */
  static readonly fileName = "event-log.jsonl";
  /** Only the employee's account can read and write the file. */
  private static readonly fileMode = 0o600;

  private constructor(
    /**
     * The file descriptor. Do not use it after close, because the system can
     * give the number to another file. The parent refuses lines after close.
     */
    private readonly file: number,
  ) {
    super();
  }

  /** Opens the log at `path` to add lines. Makes the file with mode 0600, and the folders that are missing. */
  static open(path: string): LocalFileEventLog {
    mkdirSync(dirname(path), { recursive: true });
    return new LocalFileEventLog(openSync(path, "a", LocalFileEventLog.fileMode));
  }

  protected send(record: CaptureRecord): void {
    appendFileSync(this.file, `${JSON.stringify(record)}\n`);
  }

  protected release(): void {
    closeSync(this.file);
  }
}
