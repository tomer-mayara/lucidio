import type { CallLine, CallSink } from "../../../src/test-relay/call-record/call-line.ts";

/** Keeps the lines that a call recorder writes, in their order, instead of a file. */
export class RecordingCallSink implements CallSink {
  readonly lines: CallLine[] = [];

  write(line: CallLine): void {
    this.lines.push(line);
  }
}
