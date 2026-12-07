import type { TestRecords } from "./test-records.ts";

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

/**
 * The test tools (plan of Phase 0 task 6, rule 6 and decision D4). They read
 * only the test records in memory. Each tool refuses an input that its input
 * schema refuses, and each result agrees with its output schema. Item 1 has
 * only `lookup_record`.
 */
export class TestTools {
  /** `lookup_record`: gives the title and the status of a record. A read, with the marks of a read. */
  private static readonly lookupRecord: TestTool = {
    name: "lookup_record",
    title: "Look up a test record",
    description: "Gives the title and the status of one test record. The records are R-1 to R-20, and they are test data.",
    inputSchema: {
      type: "object",
      properties: { recordId: { type: "string", description: "The ID of the record, for example R-1." } },
      required: ["recordId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        recordId: { type: "string", description: "The ID of the record." },
        title: { type: "string", description: "The title of the record." },
        status: { type: "string", description: "The status of the record, for example open." },
      },
      required: ["recordId", "title", "status"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  };

  /** The tools, in the same order for each `tools/list`. */
  readonly list: readonly TestTool[] = [TestTools.lookupRecord];

  constructor(private readonly records: TestRecords) {}

  /** The result of a call of the tool `name` with this input, or undefined when no tool has this name. */
  call(name: string, input: JsonObject): TestToolResult | undefined {
    return name === TestTools.lookupRecord.name ? this.lookupRecord(input) : undefined;
  }

  /** `lookup_record`. As its input schema, it accepts only `recordId`, a string. */
  private lookupRecord(input: JsonObject): TestToolResult {
    const { recordId } = input;
    if (typeof recordId !== "string" || Object.keys(input).length !== 1) return { error: 'The input must have only "recordId", a string such as "R-1".' };
    const record = this.records.lookup(recordId);
    if (record === undefined) return { error: "No record has this ID. The records are R-1 to R-20." };
    return { data: { recordId: record.recordId, title: record.title, status: record.status } };
  }
}
