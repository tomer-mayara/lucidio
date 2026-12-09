import type { OtlpRecord } from "./otlp-logs-json.ts";

/**
 * Finds a text in an OTLP record that a test receiver got. It looks only in
 * the text fields of the record, and not in `timeUnixNano` or
 * `severityNumber`. The exporter writes `timeUnixNano` as the time in ms and
 * six zeros (rule 10). Thus a time in ms that ends in 5 has "5000".
 *
 * The body has numbers and IDs too, for example `seq` and `threadId`. Thus
 * a test must look for a text with words, for example the full text of the
 * prompt, and not for a number.
 */
export class OtlpRecordText {
  /** True when a text field of the record has `text`. */
  static has(record: OtlpRecord, text: string): boolean {
    return OtlpRecordText.fields(record).some((field) => field.includes(text));
  }

  /** The body, the severity text, each key and value of the attributes and of the resource attributes, and the name and the version of the scope. */
  private static fields(record: OtlpRecord): string[] {
    const { body, severityText, attributes, resource, scope } = record;
    return [body, severityText, ...Object.entries(attributes).flat(), ...Object.entries(resource).flat(), scope.name, scope.version].filter(
      (field) => field !== undefined,
    );
  }
}
