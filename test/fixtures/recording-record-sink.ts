import type { CaptureRecord, RecordSink } from "../../src/lucidio-app/audit-log/capture-record.ts";

/** Keeps the lines that a reader writes, in their order, instead of a file. */
export class RecordingRecordSink implements RecordSink {
  readonly records: CaptureRecord[] = [];
  /** The error that each write throws, after `failWith()`. */
  private failure: Error | undefined;

  write(record: CaptureRecord): void {
    if (this.failure !== undefined) throw this.failure;
    this.records.push(record);
  }

  /** After this call, each write throws `error`, as the event log does when it is closed. */
  failWith(error: Error): void {
    this.failure = error;
  }

  /** The line types, in the order of writing. */
  types(): string[] {
    return this.records.map((record) => record.type);
  }

  /** The lines sorted by time, and then by seq, as the log structure tells users to sort them. */
  inLogOrder(): CaptureRecord[] {
    return this.records.toSorted((first, second) => {
      if (first.time !== second.time) return first.time < second.time ? -1 : 1;
      return first.seq - second.seq;
    });
  }
}
