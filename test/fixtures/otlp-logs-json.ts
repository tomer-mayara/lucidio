import { gunzipSync } from "node:zlib";

/** One log record of an OTLP/HTTP request, as a test reads it. The app sends only string values (plan of the policy file and the OTEL records, rule 10). */
export interface OtlpRecord {
  /** The `stringValue` of the body, or undefined when the body is not a string value. */
  readonly body: string | undefined;
  readonly timeUnixNano: string | undefined;
  readonly severityNumber: number | undefined;
  readonly severityText: string | undefined;
  /** The attributes of the record, by key. */
  readonly attributes: Readonly<Record<string, string>>;
  /** The attributes of the resource of the record, by key. */
  readonly resource: Readonly<Record<string, string>>;
  /** The name and the version of the instrumentation scope of the record. */
  readonly scope: { readonly name: string | undefined; readonly version: string | undefined };
}

/** The result of the read of a request body: its records, and each problem against the OTLP rules. */
export interface OtlpLogs {
  readonly records: readonly OtlpRecord[];
  /** Each place that breaks a rule of OTLP. A problem names the rule and the field, never a value. */
  readonly problems: readonly string[];
}

/** The known fields of each OTLP message, and the kind of each value. */
type FieldKind = "string" | "decimal" | "integer" | "anyValue" | "keyValues" | "object" | "list";
type Message = Readonly<Record<string, FieldKind>>;

/**
 * Reads the JSON of an OTLP/HTTP logs request (`ExportLogsServiceRequest`),
 * and checks it against the rules O2 and O9 of the plan of the policy file
 * and the OTEL records:
 *
 * - Each field name is a field of the OTLP message, in lowerCamelCase.
 * - A 64-bit integer, for example `timeUnixNano`, is a decimal string. An
 *   enum value, for example `severityNumber`, is an integer.
 * - A value is an `AnyValue` with one field. The app sends only strings, so
 *   the reader accepts only `stringValue`.
 * - The request has a record.
 *
 * Use one reader for one request body.
 */
export class OtlpLogsJson {
  private static readonly request: Message = { resourceLogs: "list" };
  private static readonly resourceLogs: Message = { resource: "object", scopeLogs: "list", schemaUrl: "string" };
  private static readonly resource: Message = { attributes: "keyValues", droppedAttributesCount: "integer" };
  private static readonly scopeLogs: Message = { scope: "object", logRecords: "list", schemaUrl: "string" };
  private static readonly scope: Message = { name: "string", version: "string", attributes: "keyValues", droppedAttributesCount: "integer" };
  private static readonly logRecord: Message = {
    timeUnixNano: "decimal",
    observedTimeUnixNano: "decimal",
    severityNumber: "integer",
    severityText: "string",
    body: "anyValue",
    attributes: "keyValues",
    droppedAttributesCount: "integer",
    flags: "integer",
    traceId: "string",
    spanId: "string",
    eventName: "string",
  };

  private readonly records: OtlpRecord[] = [];
  private readonly problems: string[] = [];

  private constructor() {}

  /** Reads a gzip body of JSON. A body that is not gzip or not JSON gives a problem. */
  static fromGzip(body: Uint8Array): OtlpLogs {
    let json: unknown;
    try {
      json = JSON.parse(gunzipSync(body).toString("utf8"));
    } catch {
      return { records: [], problems: ["O2, O4: the body is not JSON in gzip"] };
    }
    return OtlpLogsJson.read(json);
  }

  /** Reads the JSON value of a request body. */
  static read(json: unknown): OtlpLogs {
    const reader = new OtlpLogsJson();
    reader.readRequest(json);
    if (reader.records.length === 0) reader.problems.push("O9: the request has no log record");
    return { records: reader.records, problems: reader.problems };
  }

  private readRequest(json: unknown): void {
    const request = this.message("the body", json, OtlpLogsJson.request);
    this.list("resourceLogs", request?.["resourceLogs"]).forEach((item, index) => {
      const path = `resourceLogs[${index}]`;
      const resourceLogs = this.message(path, item, OtlpLogsJson.resourceLogs);
      const resource = this.message(`${path}.resource`, resourceLogs?.["resource"] ?? {}, OtlpLogsJson.resource);
      const resourceAttributes = this.keyValues(`${path}.resource.attributes`, resource?.["attributes"]);
      this.list(`${path}.scopeLogs`, resourceLogs?.["scopeLogs"]).forEach((scopeItem, scopeIndex) => {
        const scopePath = `${path}.scopeLogs[${scopeIndex}]`;
        const scopeLogs = this.message(scopePath, scopeItem, OtlpLogsJson.scopeLogs);
        const scope = this.message(`${scopePath}.scope`, scopeLogs?.["scope"] ?? {}, OtlpLogsJson.scope);
        this.keyValues(`${scopePath}.scope.attributes`, scope?.["attributes"]);
        const scopeName = { name: OtlpLogsJson.text(scope?.["name"]), version: OtlpLogsJson.text(scope?.["version"]) };
        this.list(`${scopePath}.logRecords`, scopeLogs?.["logRecords"]).forEach((recordItem, recordIndex) => {
          this.readRecord(`${scopePath}.logRecords[${recordIndex}]`, recordItem, resourceAttributes, scopeName);
        });
      });
    });
  }

  private readRecord(path: string, value: unknown, resource: Readonly<Record<string, string>>, scope: OtlpRecord["scope"]): void {
    const record = this.message(path, value, OtlpLogsJson.logRecord);
    if (record === undefined) return;
    const severityNumber = record["severityNumber"];
    this.records.push({
      body: this.anyValue(`${path}.body`, record["body"]),
      timeUnixNano: OtlpLogsJson.text(record["timeUnixNano"]),
      severityNumber: typeof severityNumber === "number" ? severityNumber : undefined,
      severityText: OtlpLogsJson.text(record["severityText"]),
      attributes: this.keyValues(`${path}.attributes`, record["attributes"]),
      resource,
      scope,
    });
  }

  /**
   * The fields of a JSON object, when it is an object. Adds a problem for
   * each field that the message does not have, and for each value of the
   * wrong kind.
   */
  private message(path: string, value: unknown, fields: Message): Readonly<Record<string, unknown>> | undefined {
    if (!OtlpLogsJson.isObject(value)) {
      this.problems.push(`O9: ${path} must be a JSON object`);
      return undefined;
    }
    for (const [name, field] of Object.entries(value)) {
      const kind = fields[name];
      if (kind === undefined) this.problems.push(`O2, O9: ${path}.${name} is not a field of the message in lowerCamelCase`);
      else if (!OtlpLogsJson.hasKind(field, kind)) this.problems.push(`O2: ${path}.${name} must be ${OtlpLogsJson.describe(kind)}`);
    }
    return value;
  }

  /** The items of a list. An absent list is empty. */
  private list(path: string, value: unknown): unknown[] {
    if (value === undefined) return [];
    if (Array.isArray(value)) return value;
    this.problems.push(`O9: ${path} must be a list`);
    return [];
  }

  /** The string of an `AnyValue`, or undefined with a problem when it is not a string value. */
  private anyValue(path: string, value: unknown): string | undefined {
    const fields = OtlpLogsJson.isObject(value) ? Object.entries(value) : [];
    const [only, ...others] = fields;
    if (only?.[0] === "stringValue" && typeof only[1] === "string" && others.length === 0) return only[1];
    this.problems.push(`O9: ${path} must be an AnyValue with only a stringValue`);
    return undefined;
  }

  /** The key and the string of each `KeyValue` of a list. */
  private keyValues(path: string, value: unknown): Readonly<Record<string, string>> {
    const pairs: [string, string][] = [];
    this.list(path, value).forEach((item, index) => {
      const keyValue = this.message(`${path}[${index}]`, item, { key: "string", value: "anyValue" });
      const key = keyValue?.["key"];
      const text = this.anyValue(`${path}[${index}].value`, keyValue?.["value"]);
      if (typeof key !== "string") this.problems.push(`O9: ${path}[${index}].key must be a string`);
      else if (pairs.some(([known]) => known === key)) this.problems.push(`O9: ${path} has the key ${key} two times`);
      else if (text !== undefined) pairs.push([key, text]);
    });
    return Object.fromEntries(pairs);
  }

  private static hasKind(value: unknown, kind: FieldKind): boolean {
    switch (kind) {
      case "string":
        return typeof value === "string";
      case "decimal":
        return typeof value === "string" && /^[0-9]+$/.test(value);
      case "integer":
        return typeof value === "number" && Number.isInteger(value);
      case "object":
      case "anyValue":
        return OtlpLogsJson.isObject(value);
      case "keyValues":
      case "list":
        return Array.isArray(value);
    }
  }

  private static describe(kind: FieldKind): string {
    const kinds: Readonly<Record<FieldKind, string>> = {
      string: "a string",
      decimal: "a 64-bit integer as a decimal string",
      integer: "an integer",
      object: "a JSON object",
      anyValue: "an AnyValue object",
      keyValues: "a list of KeyValue objects",
      list: "a list",
    };
    return kinds[kind];
  }

  private static text(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
  }

  private static isObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
