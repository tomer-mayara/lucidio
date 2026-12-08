import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ContractSchema } from "./contract-schema.ts";
import { Poll } from "./poll.ts";

/** A line of the event log, as a test reads it. */
export interface LogLine {
  readonly type: string;
  readonly time: string;
  readonly seq: number;
  readonly [field: string]: unknown;
}

/**
 * Reads the event log of the app, in a test. The event log is the send
 * buffer: a folder with the line files of each start of the app, and a run
 * file for each start. The names of the line files sort in the order of the
 * lines (plan of the policy file and the OTEL records, rule 8). Each complete
 * line must match the JSON Schema of the contract, so each scenario that
 * reads the log also checks the contract.
 */
export class EventLogFile {
  /** The JSON Schema of a line. Undefined until the first line, so that a test that reads no line needs no schema. */
  private static schema: ContractSchema | undefined;

  constructor(
    /** The folder of the event log. */
    private readonly folder: string,
  ) {}

  /**
   * The text of the line files, one after the other in the order of their
   * names, also of a line that is not complete. Empty when the app has not
   * made the folder yet.
   */
  async text(): Promise<string> {
    return (await this.fileTexts()).join("");
  }

  /** True when the app made the folder of the log, also when the folder has no line file. */
  exists(): Promise<boolean> {
    return EventLogFile.orMissing(
      stat(this.folder).then(() => true),
      false,
    );
  }

  /**
   * The complete lines of the log, sorted by time and then by seq. Empty when
   * the app has not made the folder yet. A line with no line end yet is not
   * complete, because the app can still write it. Rejects when a complete
   * line does not match the JSON Schema of the contract.
   */
  async lines(): Promise<LogLine[]> {
    const complete = (await this.fileTexts()).map((text) => text.slice(0, text.lastIndexOf("\n") + 1));
    const lines = complete.flatMap((text) => text.split("\n")).filter((line) => line !== "");
    return lines.map((line) => EventLogFile.parse(line)).sort(EventLogFile.compare);
  }

  /**
   * Waits until the log has lines of these types, in this order. Other lines
   * can come between them. Resolves with these lines.
   */
  waitForTypes(types: readonly string[]): Promise<LogLine[]> {
    const matches = types.map((type) => (line: LogLine) => line.type === type);
    return this.waitForLines(`${types.join(", ")} lines in this order`, matches);
  }

  /**
   * Waits until the log has lines that match these tests, in this order: the
   * first line that matches the first test, then the first line after it
   * that matches the second test, and so on. Other lines can come between
   * them. Resolves with these lines. `wanted` names the lines for the error
   * message.
   */
  async waitForLines(wanted: string, matches: readonly ((line: LogLine) => boolean)[]): Promise<LogLine[]> {
    try {
      return await Poll.until(wanted, async () => EventLogFile.find(await this.lines(), matches));
    } catch (error) {
      const actual = (await this.lines()).map((line) => line.type).join(", ") || "no lines";
      throw new Error(`The event log has no ${wanted}. It has: ${actual}.`, { cause: error });
    }
  }

  /** The first lines that match these tests, in this order, or undefined. */
  private static find(lines: readonly LogLine[], matches: readonly ((line: LogLine) => boolean)[]): LogLine[] | undefined {
    const found: LogLine[] = [];
    for (const line of lines) {
      const match = matches[found.length];
      if (match !== undefined && match(line)) found.push(line);
    }
    return found.length === matches.length ? found : undefined;
  }

  private static parse(text: string): LogLine {
    const line: unknown = JSON.parse(text);
    EventLogFile.schema ??= ContractSchema.load("CaptureRecord.json");
    const errors = EventLogFile.schema.errors(line);
    if (errors !== undefined) throw new Error(`The event log has a line that does not match the JSON Schema of the contract (${errors}): ${text}`);
    if (!EventLogFile.isLogLine(line)) throw new Error(`The event log has a line without type, time or seq: ${text}`);
    return line;
  }

  private static isLogLine(value: unknown): value is LogLine {
    if (typeof value !== "object" || value === null) return false;
    return "type" in value && typeof value.type === "string" && "time" in value && typeof value.time === "string" && "seq" in value && typeof value.seq === "number";
  }

  private static compare(first: LogLine, second: LogLine): number {
    if (first.time !== second.time) return first.time < second.time ? -1 : 1;
    return first.seq - second.seq;
  }

  /**
   * The text of each line file of the folder, in the order of the names.
   * Empty when the app has not made the folder yet. A file that goes away
   * before the read has no text.
   */
  private async fileTexts(): Promise<string[]> {
    const names = await EventLogFile.orMissing(readdir(this.folder), []);
    const lineFiles = names.filter((name) => name.endsWith(".jsonl")).sort();
    return Promise.all(lineFiles.map((name) => EventLogFile.orMissing(readFile(join(this.folder, name), "utf8"), "")));
  }

  /** The result of `read`, or `missing` when the file or the folder does not exist. */
  private static async orMissing<T>(read: Promise<T>, missing: T): Promise<T> {
    try {
      return await read;
    } catch (error) {
      if (EventLogFile.isMissingFile(error)) return missing;
      throw error;
    }
  }

  private static isMissingFile(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
  }
}
