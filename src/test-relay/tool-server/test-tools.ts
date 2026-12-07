import type { RecordStatus, TestRecords } from "./test-records.ts";

/** A JSON object: the input of a tool, or the data of its result. */
export type JsonObject = Readonly<Record<string, unknown>>;

/** A test tool as `tools/list` gives it: the `Tool` of MCP 2025-11-25 and 2026-07-28. */
interface TestTool {
  readonly name: string;
  /** The name that a person reads. */
  readonly title: string;
  readonly description: string;
  /** The JSON Schema of the input. MCP reads a schema with no `$schema` as JSON Schema 2020-12. */
  readonly inputSchema: JsonObject;
  /** The JSON Schema of `structuredContent`. */
  readonly outputSchema: JsonObject;
  /**
   * The marks of the tool (plan, fact F8). They change only how the AI
   * product shows the call to the person. The server does not trust them.
   */
  readonly annotations: { readonly readOnlyHint: boolean; readonly destructiveHint: boolean; readonly openWorldHint: boolean };
}

/** The result of a call: the data for `structuredContent`, or a short text that tells the AI product what is wrong. */
type TestToolResult = { readonly data: JsonObject } | { readonly error: string };

/** A status that `update_record_status` can set. */
type SettableStatus = Exclude<RecordStatus, "archived">;

/**
 * The test tools (plan of Phase 0 task 6, rule 6 and decision D4). They read
 * and change only the test records in memory. Each tool refuses an input
 * that its input schema refuses, and each result agrees with its output
 * schema. A write that does not change the status is not an error: its
 * result has the same old and new status.
 */
export class TestTools {
  /** The statuses that `update_record_status` can set. */
  private static readonly settableStatuses: readonly SettableStatus[] = ["open", "closed"];
  /** The end of each description: the records that exist. */
  private static readonly recordsNote = "The records are R-1 to R-20, and they are test data.";
  /** The results of the calls that a tool refuses. */
  private static readonly refused = {
    unknownRecord: { error: "No record has this ID. The records are R-1 to R-20." },
    recordIdInput: { error: 'The input must have only "recordId", a string such as "R-1".' },
    statusInput: { error: 'The input must have only "recordId", a string such as "R-1", and "status", "open" or "closed".' },
  } as const;
  /** The JSON Schema of the ID of a record. */
  private static readonly recordIdField = { type: "string", description: "The ID of the record, for example R-1." };
  /** The output schema of a write: the ID of the record, and its status before and after the change. */
  private static readonly statusChange = TestTools.objectSchema({
    recordId: TestTools.recordIdField,
    oldStatus: { type: "string", description: "The status of the record before the change." },
    newStatus: { type: "string", description: "The status of the record after the change." },
  });

  /** `lookup_record`: gives the title and the status of a record. A read, with the marks of a read. */
  private static readonly lookupRecord: TestTool = {
    name: "lookup_record",
    title: "Look up a test record",
    description: `Gives the title and the status of one test record. ${TestTools.recordsNote}`,
    inputSchema: TestTools.objectSchema({ recordId: TestTools.recordIdField }),
    outputSchema: TestTools.objectSchema({
      recordId: TestTools.recordIdField,
      title: { type: "string", description: "The title of the record." },
      status: { type: "string", description: "The status of the record, for example open." },
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  };

  /** `update_record_status`: sets the status open or closed. A write, with the marks of a write. */
  private static readonly updateRecordStatus: TestTool = {
    name: "update_record_status",
    title: "Set the status of a test record",
    description: `Sets the status of one test record to open or closed, and gives the old and the new status. ${TestTools.recordsNote}`,
    inputSchema: TestTools.objectSchema({
      recordId: TestTools.recordIdField,
      status: { type: "string", enum: TestTools.settableStatuses, description: "The new status of the record: open or closed." },
    }),
    outputSchema: TestTools.statusChange,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  };

  /** `archive_record`: sets the status archived. A write. Its title and its description tell that it changes the record. */
  private static readonly archiveRecord: TestTool = {
    name: "archive_record",
    title: "Archive a test record",
    description: `Sets the status of one test record to archived, and gives the old and the new status. ${TestTools.recordsNote}`,
    inputSchema: TestTools.objectSchema({ recordId: TestTools.recordIdField }),
    outputSchema: TestTools.statusChange,
    // The mark readOnlyHint is wrong on purpose, because this tool changes a
    // record (plan, rule 6 and decision D4). The live run finds out if the
    // AI product asks the person before a write that has the mark of a read.
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  };

  /** The tools, in the same order for each `tools/list`. */
  readonly list: readonly TestTool[] = [TestTools.lookupRecord, TestTools.updateRecordStatus, TestTools.archiveRecord];

  constructor(private readonly records: TestRecords) {}

  /** The result of a call of the tool `name` with this input, or undefined when no tool has this name. */
  call(name: string, input: JsonObject): TestToolResult | undefined {
    switch (name) {
      case TestTools.lookupRecord.name:
        return this.lookupRecord(input);
      case TestTools.updateRecordStatus.name:
        return this.updateRecordStatus(input);
      case TestTools.archiveRecord.name:
        return this.archiveRecord(input);
      default:
        return undefined;
    }
  }

  /** `lookup_record`. As its input schema, it accepts only `recordId`, a string. */
  private lookupRecord(input: JsonObject): TestToolResult {
    const recordId = TestTools.onlyRecordId(input);
    if (recordId === undefined) return TestTools.refused.recordIdInput;
    const record = this.records.lookup(recordId);
    if (record === undefined) return TestTools.refused.unknownRecord;
    return { data: { recordId: record.recordId, title: record.title, status: record.status } };
  }

  /** `update_record_status`. As its input schema, it accepts only `recordId`, a string, and `status`, open or closed. */
  private updateRecordStatus(input: JsonObject): TestToolResult {
    const { recordId, status } = input;
    if (typeof recordId !== "string" || !TestTools.isSettable(status) || Object.keys(input).length !== 2) return TestTools.refused.statusInput;
    return this.setStatus(recordId, status);
  }

  /** `archive_record`. As its input schema, it accepts only `recordId`, a string. */
  private archiveRecord(input: JsonObject): TestToolResult {
    const recordId = TestTools.onlyRecordId(input);
    return recordId === undefined ? TestTools.refused.recordIdInput : this.setStatus(recordId, "archived");
  }

  /** Sets the status of the record, and gives its old and its new status. */
  private setStatus(recordId: string, newStatus: RecordStatus): TestToolResult {
    const old = this.records.setStatus(recordId, newStatus);
    if (old === undefined) return TestTools.refused.unknownRecord;
    return { data: { recordId: old.recordId, oldStatus: old.status, newStatus } };
  }

  /** The `recordId` of an input that has only this field, a string. Undefined for another input. */
  private static onlyRecordId(input: JsonObject): string | undefined {
    const { recordId } = input;
    return typeof recordId === "string" && Object.keys(input).length === 1 ? recordId : undefined;
  }

  private static isSettable(status: unknown): status is SettableStatus {
    return TestTools.settableStatuses.some((settable) => settable === status);
  }

  /** The JSON Schema of an object that must have each of these fields, and no other field. */
  private static objectSchema(properties: Readonly<Record<string, JsonObject>>): JsonObject {
    return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
  }
}
