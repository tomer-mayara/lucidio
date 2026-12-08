import type { CaptureRecord, RecordSink } from "./capture-record.ts";

/**
 * The parent of each event log. An event log sends the lines to one place,
 * for example the send buffer, a local folder of small files
 * (`BufferedEventLog`).
 *
 * Each event log follows these rules:
 *
 * - It sends the lines in the order that it gets them.
 * - When `close()` starts, it refuses each line.
 * - `close()` closes the file or the connection once. Each call resolves
 *   when the log has sent the lines that it holds.
 */
export abstract class EventLog implements RecordSink {
  /** The result of the first `close()`. Undefined until `close()` starts. */
  private closing: Promise<void> | undefined;

  /** Sends the record as one line. Throws when `close()` has started. */
  write(record: CaptureRecord): void {
    this.checkOpen();
    this.send(record);
  }

  /** Throws when `close()` has started. A child calls it before it writes a line of its own. */
  protected checkOpen(): void {
    if (this.closing !== undefined) throw new Error("The event log is closed.");
  }

  /** Closes the log. A second call gives the result of the first call. */
  close(): Promise<void> {
    // The log is closing before release() starts. If release() throws, the promise rejects.
    this.closing ??= Promise.resolve().then(() => this.release());
    return this.closing;
  }

  /** Sends one line to the place of the log. The parent never calls it after `close()` starts. */
  protected abstract send(record: CaptureRecord): void;

  /**
   * Sends the lines that the log holds, and closes the file or the
   * connection. The parent calls it once.
   */
  protected abstract release(): void | Promise<void>;
}
