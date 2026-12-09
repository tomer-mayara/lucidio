import type { OtlpRecord } from "./otlp-logs-json.ts";

/**
 * The texts of each field of a value. The compiler checks it against the
 * type of the value: each field must have an entry, also a new field. Thus
 * the search cannot skip a new field of `OtlpRecord` with no error. A
 * number field gives no text.
 */
type FieldTexts<Value> = { readonly [Field in keyof Value]-?: (value: Value) => readonly string[] };

/**
 * Finds a text in an OTLP record that a test receiver got. It looks only in
 * the texts of the record:
 *
 * - each key and each string of the body, at each depth, when the body is
 *   JSON with an object, a list or a string. Thus a text with a quote, a
 *   backslash or a line end matches, and a number of the body does not.
 *   Else, the body as it is.
 * - the severity text, each key and value of the attributes and of the
 *   resource attributes, and the name and the version of the scope.
 *
 * It does not look in `timeUnixNano` or `severityNumber`. The body has IDs
 * too, for example `threadId`. Thus a test must look for a text with words,
 * for example the full text of the prompt, and not for a number.
 */
export class OtlpRecordText {
  /** The texts of each field of the scope of a record. */
  private static readonly scopeTexts: FieldTexts<OtlpRecord["scope"]> = {
    name: ({ name }) => OtlpRecordText.optional(name),
    version: ({ version }) => OtlpRecordText.optional(version),
  };

  /** The texts of each field of a record. */
  private static readonly recordTexts: FieldTexts<OtlpRecord> = {
    body: ({ body }) => OtlpRecordText.bodyTexts(body),
    // A number field: the exporter writes the time in ms and six zeros (rule 10). Thus a time in ms that ends in 5 has "5000".
    timeUnixNano: () => [],
    severityNumber: () => [],
    severityText: ({ severityText }) => OtlpRecordText.optional(severityText),
    attributes: ({ attributes }) => Object.entries(attributes).flat(),
    resource: ({ resource }) => Object.entries(resource).flat(),
    scope: ({ scope }) => Object.values(OtlpRecordText.scopeTexts).flatMap((texts) => texts(scope)),
  };

  /** True when a text of the record has `text`. */
  static has(record: OtlpRecord, text: string): boolean {
    return Object.values(OtlpRecordText.recordTexts).some((texts) => texts(record).some((field) => field.includes(text)));
  }

  /** The texts of the body: each key and each string of its JSON object, list or string, or the body as it is. */
  private static bodyTexts(body: string | undefined): readonly string[] {
    if (body === undefined) return [];
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return [body];
    }
    return typeof value === "string" || (typeof value === "object" && value !== null) ? OtlpRecordText.jsonTexts(value) : [body];
  }

  /** A text of a field that can be absent. */
  private static optional(text: string | undefined): readonly string[] {
    return text === undefined ? [] : [text];
  }

  /** Each key and each string of a JSON value, at each depth. */
  private static jsonTexts(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap((item: unknown) => OtlpRecordText.jsonTexts(item));
    if (typeof value === "object" && value !== null) return Object.entries(value).flatMap(([key, item]) => [key, ...OtlpRecordText.jsonTexts(item)]);
    return [];
  }
}
