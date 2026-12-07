import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** A line of a traffic recording, as a test reads it (plan, item 12, decision 5). */
export interface RecordedLine {
  readonly kind: string;
  readonly time: string;
  readonly [field: string]: unknown;
}

/**
 * A traffic recording of the app, as a test reads it: the one file in the
 * folder of the recordings (plan, item 12). Read it after the app quits,
 * because the app writes the lines of the open requests at the quit.
 */
export class TrafficRecordFile {
  private constructor(
    /** The text of the file. */
    readonly text: string,
    /** The lines of the file, in their order. */
    readonly lines: readonly RecordedLine[],
  ) {}

  /**
   * Reads the one file in the folder. Rejects when the folder does not have
   * one file, or when a line is not a JSON object with a kind and a time.
   */
  static async read(folder: string): Promise<TrafficRecordFile> {
    const names = await readdir(folder);
    const [name, ...others] = names;
    if (name === undefined || others.length > 0) throw new Error(`The folder of the traffic recordings has ${names.length} files, not one.`);
    const text = await readFile(join(folder, name), "utf8");
    const lines = text.split("\n").filter((line) => line !== "");
    return new TrafficRecordFile(
      text,
      lines.map((line) => TrafficRecordFile.parse(line)),
    );
  }

  private static parse(text: string): RecordedLine {
    const line: unknown = JSON.parse(text);
    if (!TrafficRecordFile.isRecordedLine(line)) throw new Error(`The traffic file has a line without kind or time: ${text}`);
    return line;
  }

  private static isRecordedLine(value: unknown): value is RecordedLine {
    if (typeof value !== "object" || value === null) return false;
    return "kind" in value && typeof value.kind === "string" && "time" in value && typeof value.time === "string";
  }
}
