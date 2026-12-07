import type { LaptopConsole } from "../../../src/test-relay/laptop/laptop-part.ts";
import type { RelayConsole } from "../../../src/test-relay/relay/relay-log.ts";

/** Keeps the console lines of a part of the test relay, in their order, instead of the console of the process. */
export class RecordingConsole implements RelayConsole, LaptopConsole {
  readonly lines: string[] = [];

  line(text: string): void {
    this.lines.push(text);
  }
}
