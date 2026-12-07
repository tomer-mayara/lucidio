import type { TrafficLine, TrafficSink } from "../../src/lucidio-app/traffic-record/traffic-line.ts";

/** Keeps the lines that a traffic recorder writes, in their order, instead of a file. */
export class RecordingTrafficSink implements TrafficSink {
  readonly lines: TrafficLine[] = [];

  write(line: TrafficLine): void {
    this.lines.push(line);
  }
}
