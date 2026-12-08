import type { OtlpRecord } from "../otlp-logs-json.ts";

/** The run that wrote the lines: the `service.instance.id` and the app version of the records. */
interface RunIdentity {
  readonly id: string;
  readonly appVersion: string;
}

/** The fields of the record of one line, as rule 10 gives them. */
interface ExpectedRecord {
  readonly timeUnixNano: string;
  readonly severityNumber: number;
  readonly severityText: string;
  readonly attributes: Readonly<Record<string, string>>;
}

/** Gives the problem of record `number` against the record of its line, or undefined when there is none. */
type RecordCheck = (record: OtlpRecord, expected: ExpectedRecord, line: string, number: number) => string | undefined;

/**
 * The records that the Collector must have for the lines of the send buffer,
 * by rule 10 of the plan of the policy file and the OTEL records. Each method
 * compares one part of the records with the lines, and gives each problem,
 * or no problem. Record n is the record of line n.
 */
export class ExpectedRecords {
  /** The `service.name` and the scope name of each record. */
  private static readonly serviceName = "lucidio-app";
  /** The line types with the severity WARN. */
  private static readonly warnTypes: ReadonlySet<unknown> = new Set(["error", "gap"]);

  private readonly expected: readonly ExpectedRecord[];

  constructor(
    /** The lines of the send buffer, in their order, with no line end. */
    private readonly lines: readonly string[],
    private readonly run: RunIdentity,
  ) {
    this.expected = lines.map((line) => ExpectedRecords.recordOf(line));
  }

  /** One record for each line, in the order of the lines, with the line as it is as the body. */
  bodies(records: readonly OtlpRecord[]): string[] {
    const count = records.length === this.lines.length ? [] : [`the Collector has ${ExpectedRecords.plural(records.length, "record")} for ${ExpectedRecords.plural(this.lines.length, "line")}`];
    // The problem names the line, so that it has no text of a line.
    return [...count, ...this.each(records, (record, _expected, line, number) => (record.body === line ? undefined : `the body is not line ${number} of the send buffer`))];
  }

  /** `timeUnixNano`: the time of the line in ns, as a decimal string. */
  times(records: readonly OtlpRecord[]): string[] {
    return this.each(records, ({ timeUnixNano }, expected) => (timeUnixNano === expected.timeUnixNano ? undefined : `timeUnixNano is ${timeUnixNano ?? "absent"}, not ${expected.timeUnixNano}`));
  }

  /** 13 WARN for error and gap lines, 9 INFO for the other lines. */
  severities(records: readonly OtlpRecord[]): string[] {
    return this.each(records, ({ severityNumber, severityText }, expected) =>
      severityNumber === expected.severityNumber && severityText === expected.severityText
        ? undefined
        : `the severity is ${severityNumber ?? "absent"} ${severityText ?? "absent"}, not ${expected.severityNumber} ${expected.severityText}`,
    );
  }

  /** The attributes `lucidio.type`, `user.email` and `lucidio.product`, with no `user.email` for the user `unknown`, and no other attribute. Their order is not a rule. */
  attributes(records: readonly OtlpRecord[]): string[] {
    return this.each(records, (record, expected) =>
      ExpectedRecords.same(record.attributes, expected.attributes) ? undefined : `the attributes are ${JSON.stringify(record.attributes)}, not ${JSON.stringify(expected.attributes)}`,
    );
  }

  /** The resource of the run: `service.name`, `service.version` and `service.instance.id`, and no other attribute. */
  resources(records: readonly OtlpRecord[]): string[] {
    const resource = { "service.name": ExpectedRecords.serviceName, "service.version": this.run.appVersion, "service.instance.id": this.run.id };
    return this.each(records, (record) => (ExpectedRecords.same(record.resource, resource) ? undefined : `the resource is ${JSON.stringify(record.resource)}, not ${JSON.stringify(resource)}`));
  }

  /** The scope with the name `lucidio-app` and the version of the app. */
  scopes(records: readonly OtlpRecord[]): string[] {
    const { appVersion } = this.run;
    return this.each(records, ({ scope }) =>
      scope.name === ExpectedRecords.serviceName && scope.version === appVersion
        ? undefined
        : `the scope is ${scope.name ?? "absent"} ${scope.version ?? "absent"}, not ${ExpectedRecords.serviceName} ${appVersion}`,
    );
  }

  /** The problem of each record that has a line, with the number of the record. */
  private each(records: readonly OtlpRecord[], check: RecordCheck): string[] {
    return records.flatMap((record, index) => {
      const [expected, line] = [this.expected[index], this.lines[index]];
      const problem = expected === undefined || line === undefined ? undefined : check(record, expected, line, index + 1);
      return problem === undefined ? [] : [`record ${index + 1}: ${problem}`];
    });
  }

  /** The record of the line by rule 10. */
  private static recordOf(line: string): ExpectedRecord {
    const fields: Readonly<Record<string, unknown>> = JSON.parse(line);
    const warn = ExpectedRecords.warnTypes.has(fields["type"]);
    const user = String(fields["user"]);
    return {
      timeUnixNano: (BigInt(Date.parse(String(fields["time"]))) * 1_000_000n).toString(),
      severityNumber: warn ? 13 : 9,
      severityText: warn ? "WARN" : "INFO",
      attributes: {
        "lucidio.type": String(fields["type"]),
        ...(user === "unknown" ? {} : { "user.email": user }),
        "lucidio.product": String(fields["product"]),
      },
    };
  }

  /** True when both have the same keys with the same values, in any order. */
  private static same(actual: Readonly<Record<string, string>>, expected: Readonly<Record<string, string>>): boolean {
    const keys = Object.keys(expected);
    return Object.keys(actual).length === keys.length && keys.every((key) => actual[key] === expected[key]);
  }

  /** `1 record`, or `<n> records`. */
  private static plural(count: number, noun: string): string {
    return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
  }
}
