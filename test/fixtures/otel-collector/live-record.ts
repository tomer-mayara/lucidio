import type { OtlpRecord } from "../otlp-logs-json.ts";

/**
 * What the live helper can show of one record. Each value is a short name or
 * a number, never a text of the conversations. An optional value is absent
 * when the line does not have the field.
 */
export interface RecordFacts {
  /** The `time` of the line. */
  readonly time?: string;
  /** The `service.instance.id` of the resource: the run of the app that wrote the line. */
  readonly run?: string;
  /** The `service.version` of the resource. */
  readonly appVersion?: string;
  /** The `seq` of the line: a whole number from 1, because the seq of a run starts at 1. */
  readonly seq?: number;
  readonly type?: string;
  /** The severity of the record, for example `INFO`. */
  readonly severity?: string;
  readonly model?: string;
  /** The `decision` of the `policy` field. */
  readonly decision?: string;
  /** The `rule` of the `policy` field. */
  readonly rule?: string;
  /** The `policyId` of the `policy` field. */
  readonly policyId?: string;
  /** True when the line has `textRemoved: true`. */
  readonly textRemoved: boolean;
  /** The `reason` of a gap line. */
  readonly reason?: string;
  readonly lostLines?: number;
  /** The `category` of an error line. */
  readonly category?: string;
  readonly httpStatus?: number;
  /** The name of the tool. */
  readonly tool?: string;
  /** `known` when the line has a user that is not `unknown`. Never the email. */
  readonly user?: "known" | "unknown";
  /** False when the body is not a JSON object: not a line of the app. */
  readonly isLine: boolean;
}

/** The fields of a JSON object. */
type Fields = Readonly<Record<string, unknown>>;

/**
 * One record that the Collector got, as the live helper of item 8 shows it
 * (plan of the policy file and the OTEL records, item 8). The records of the
 * live check have the real conversations of the owner. Thus the helper reads
 * only an allow list of fields of the line, and shows a value only when it is
 * a short name or a number:
 *
 * - The line has the time of the line, the run (the first 8 characters of
 *   `service.instance.id`), `seq`, the type and the severity. Then, when the
 *   line has them: `model`, the `policy` result, `textRemoved`, the gap
 *   `reason` and `lostLines`, the error `category` and `httpStatus`, the tool
 *   name, and `user: known` or `user: unknown`.
 * - It never shows a body, a `text`, an `input`, an `output`, a `detail`, a
 *   `message`, a file name, an email, an attribute or a header value.
 * - A value that is not a short name, for example a text with spaces or with
 *   control characters, shows as `[not shown]`.
 */
export class LiveRecord {
  /** What the line has in the place of a value that the helper does not show. */
  static readonly notShown = "[not shown]";
  /** What the line has in the place of a value that the record does not have. */
  private static readonly missing = "?";
  /** A short name: letters, digits and `. _ : / + -`, with no space and no `@`, from 1 to 64 characters. */
  private static readonly shortName = /^[A-Za-z0-9._:/+-]{1,64}$/;
  /** The time of a line, in UTC. */
  private static readonly lineTime = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?Z$/;
  /** The length of the run in a line. */
  private static readonly runLength = 8;
  private static readonly unknownUser = "unknown";

  private constructor(
    /** What the helper can show of the record. */
    readonly facts: RecordFacts,
  ) {}

  /** Reads the allowed fields of the record. */
  static of(record: OtlpRecord): LiveRecord {
    const line = LiveRecord.lineFields(record.body);
    const field = (name: string): unknown => LiveRecord.field(line, name);
    const policyValue = field("policy");
    const policy = LiveRecord.isObject(policyValue) ? policyValue : undefined;
    const policyField = (name: string): unknown => LiveRecord.field(policy, name);
    const user = field("user");
    const run = record.resource["service.instance.id"];
    return new LiveRecord({
      time: LiveRecord.time(field("time")),
      // A run that is not a short name is not a run: the summary cannot check its seq.
      run: run !== undefined && LiveRecord.shortName.test(run) ? run : undefined,
      appVersion: LiveRecord.name(record.resource["service.version"]),
      seq: LiveRecord.seq(field("seq")),
      type: LiveRecord.name(field("type")),
      severity: LiveRecord.name(record.severityText) ?? LiveRecord.count(record.severityNumber)?.toString(),
      model: LiveRecord.name(field("model")),
      decision: LiveRecord.name(policyField("decision")),
      rule: LiveRecord.name(policyField("rule")),
      policyId: LiveRecord.name(policyField("policyId")),
      textRemoved: field("textRemoved") === true,
      reason: LiveRecord.name(field("reason")),
      lostLines: LiveRecord.count(field("lostLines")),
      category: LiveRecord.name(field("category")),
      httpStatus: LiveRecord.count(field("httpStatus")),
      tool: LiveRecord.name(field("tool")),
      user: typeof user === "string" ? (user === LiveRecord.unknownUser ? "unknown" : "known") : undefined,
      isLine: line !== undefined,
    });
  }

  /** The run as the helper shows it: the first 8 characters of `service.instance.id`. */
  static shortRun(run: string): string {
    return run.slice(0, LiveRecord.runLength);
  }

  /** The line of the helper for the record, with two spaces between the parts. */
  line(): string {
    const facts = this.facts;
    const { missing } = LiveRecord;
    const run = facts.run === undefined ? missing : LiveRecord.shortRun(facts.run);
    const parts = [facts.time ?? missing, `run ${run}`, `seq ${facts.seq ?? missing}`, facts.type ?? missing, facts.severity ?? missing];
    const details: readonly (readonly [string, string | number | undefined])[] = [
      ["model", facts.model],
      ["decision", facts.decision],
      ["rule", facts.rule],
      ["policyId", facts.policyId],
      ["textRemoved", facts.textRemoved ? "true" : undefined],
      ["reason", facts.reason],
      ["lostLines", facts.lostLines],
      ["category", facts.category],
      ["httpStatus", facts.httpStatus],
      ["tool", facts.tool],
      ["user", facts.user],
    ];
    for (const [name, value] of details) if (value !== undefined) parts.push(`${name}: ${value}`);
    if (!facts.isLine) parts.push("the body is not a line of the app");
    return parts.join("  ");
  }

  /** The fields of the body, or undefined when the body is not a JSON object. */
  private static lineFields(body: string | undefined): Fields | undefined {
    if (body === undefined) return undefined;
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return undefined;
    }
    return LiveRecord.isObject(value) ? value : undefined;
  }

  /** The value of an own field of the object, never of its prototype. */
  private static field(fields: Fields | undefined, name: string): unknown {
    return fields !== undefined && Object.hasOwn(fields, name) ? fields[name] : undefined;
  }

  private static isObject(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /** A short name as it is, `[not shown]` for another value, or undefined when there is no value. */
  private static name(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    return typeof value === "string" && LiveRecord.shortName.test(value) ? value : LiveRecord.notShown;
  }

  /** A whole number from 0, or undefined. */
  private static count(value: unknown): number | undefined {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  }

  /** A seq of the log: a whole number from 1, or undefined. */
  private static seq(value: unknown): number | undefined {
    const seq = LiveRecord.count(value);
    return seq !== undefined && seq >= 1 ? seq : undefined;
  }

  /** The time of the line when it has the form of a time in UTC, else undefined. */
  private static time(value: unknown): string | undefined {
    return typeof value === "string" && LiveRecord.lineTime.test(value) ? value : undefined;
  }
}
