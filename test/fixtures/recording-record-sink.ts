import type { CaptureRecord, RecordSink } from "../../src/lucidio-app/audit-log/capture-record.ts";

/** Keeps the lines that a reader writes, in their order, instead of a file. */
export class RecordingRecordSink implements RecordSink {
  readonly records: CaptureRecord[] = [];

  write(record: CaptureRecord): void {
    this.records.push(record);
  }

  /** The line types, in the order of writing. */
  types(): string[] {
    return this.records.map((record) => record.type);
  }
}
