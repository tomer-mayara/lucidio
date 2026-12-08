import { readFileSync } from "node:fs";
import { OtlpLogsJson, type OtlpRecord } from "../otlp-logs-json.ts";

/** What the file of the Collector has. */
export interface CollectorOutput {
  /** The number of exports: the lines of the file. */
  readonly exports: number;
  /** The records of each export, in the order of the file. */
  readonly records: readonly OtlpRecord[];
  /** Each problem of an export against the OTLP rules of the test receiver, with the number of the export. */
  readonly problems: readonly string[];
  /** The name of each field of the records of the file, sorted. Thus the check shows a field that the Collector added. */
  readonly recordFields: readonly string[];
}

/**
 * Reads the file of the file exporter of the OpenTelemetry Collector, in the
 * format `json`: one `ExportLogsServiceRequest` in OTLP JSON on each line, for
 * each export. The reader of the test receiver, `OtlpLogsJson`, reads each
 * export. Thus a problem shows a difference between the Collector and our
 * reading of OTLP.
 */
export class CollectorFile {
  /** Reads the exports of the text. `firstExport` is the number of the first export in the file, for the problems. */
  static read(text: string, firstExport = 1): CollectorOutput {
    const exports = text.split("\n").filter((line) => line.trim() !== "");
    const records: OtlpRecord[] = [];
    const problems: string[] = [];
    const fields = new Set<string>();
    exports.forEach((line, index) => {
      const number = firstExport + index;
      let json: unknown;
      try {
        json = JSON.parse(line);
      } catch {
        problems.push(`export ${number} is not JSON`);
        return;
      }
      const logs = OtlpLogsJson.read(json);
      records.push(...logs.records);
      problems.push(...logs.problems.map((problem) => `export ${number}: ${problem}`));
      for (const name of CollectorFile.recordFieldNames(json)) fields.add(name);
    });
    return { exports: exports.length, records, problems, recordFields: [...fields].sort() };
  }

  /** The name of each field of each log record of an export. */
  private static recordFieldNames(json: unknown): string[] {
    const records = CollectorFile.items(json, "resourceLogs")
      .flatMap((resourceLogs) => CollectorFile.items(resourceLogs, "scopeLogs"))
      .flatMap((scopeLogs) => CollectorFile.items(scopeLogs, "logRecords"));
    return records.flatMap((record) => (typeof record === "object" && record !== null ? Object.keys(record) : []));
  }

  /** The items of the list in the field `name` of the value, or no item when it is not a list. */
  private static items(value: unknown, name: string): unknown[] {
    const list: unknown = typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;
    return Array.isArray(list) ? list : [];
  }
}

/**
 * Reads the exports that the Collector wrote since the last read, from new
 * copies of its file (plan of the policy file and the OTEL records, item 8).
 * The file only grows while the Collector runs. The Collector can be in the
 * middle of a line, so the tail reads only complete lines. A Collector that
 * starts again begins a new file: then the tail reads the new file from its
 * start.
 */
export class CollectorFileTail {
  private static readonly lineEnd = 0x0a;

  /** The bytes of the file that the tail read. */
  private offset = 0;
  /** The exports that the tail read. */
  private exports = 0;

  /** The complete exports of the copy at `path` that the tail did not read yet. */
  readNew(path: string): CollectorOutput {
    const bytes = readFileSync(path);
    // A file that is shorter than the part that the tail read is a new file.
    if (bytes.length < this.offset) this.restart();
    const end = Math.max(this.offset, bytes.lastIndexOf(CollectorFileTail.lineEnd) + 1);
    const output = CollectorFile.read(bytes.subarray(this.offset, end).toString("utf8"), this.exports + 1);
    this.offset = end;
    this.exports += output.exports;
    return output;
  }

  /** The Collector started again, with a new file: the next read starts at the start of the file. */
  restart(): void {
    this.offset = 0;
    this.exports = 0;
  }
}
