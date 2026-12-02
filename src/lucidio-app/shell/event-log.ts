import type { CaptureRecord, RecordSink } from "../capture/capture-record.ts";

/**
 * The parent of each event log. An event log sends the lines to one place,
 * for example a local file (`LocalFileEventLog`). A later log sends them to
 * the customer's OTEL collector.
 *
 * Each event log follows these rules:
 *
 * - It sends the lines in the order that it gets them.
 * - After `close()`, it refuses each line.
 * - `close()` frees the place once. It resolves when the log has sent the
 *   lines that it holds.
 */
export abstract class EventLog implements RecordSink {
  private closed = false;

  /** Sends the record as one line. Throws after `close()`. */
  write(record: CaptureRecord): void {
    if (this.closed) throw new Error("The event log is closed.");
    this.send(record);
  }

  /** Closes the log. A second call does nothing. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.release();
  }

  /** Sends one line to the place of the log. The parent never calls it after `close()`. */
  protected abstract send(record: CaptureRecord): void;

  /** Sends the lines that the log holds, and frees the place, for example a file. The parent calls it once. */
  protected abstract release(): void | Promise<void>;
}
