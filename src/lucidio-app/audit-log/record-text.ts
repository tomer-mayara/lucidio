import type { CaptureRecord } from "./capture-record.ts";

/** A field of a line that can have text from the traffic. */
type TextField = "text" | "input" | "output";

/**
 * The text field of each line type, or undefined when the type has no text
 * from the traffic. The compiler checks it against `CaptureRecord`:
 *
 * - each line type must have an entry, also a new type;
 * - a type with `textRemoved` must name its text field, as the contract
 *   has it;
 * - a type with a text field must have `textRemoved`. Else the policy
 *   cannot say that it removed the text, and the type has no valid entry.
 */
type TextFieldOfType = {
  readonly [Line in CaptureRecord as Line["type"]]: "textRemoved" extends keyof Line
    ? Extract<keyof Line, TextField>
    : [Extract<keyof Line, TextField>] extends [never]
      ? undefined
      : never;
};

/** The text field of each line type (rule 7). */
const textFieldOfType: TextFieldOfType = {
  prompt: "text",
  attachment: undefined,
  response: "text",
  "tool-call": "input",
  "tool-response": "output",
  thinking: "text",
  "file-upload": undefined,
  error: undefined,
  gap: undefined,
};

/**
 * Removes the text from the traffic from a line, when the policy turns off
 * the text (plan of the policy file and the OTEL records, rule 7, and
 * decision P12). The text is `text` of a prompt, response or thinking line,
 * `input` of a tool-call line, and `output` of a tool-response line. A line
 * that lost such a field gets `textRemoved: true` as its last field, also
 * when the text was empty. A line with no such field does not change. Other
 * fields stay, for example the model, the policy decision, and the names,
 * sizes and media types of files. Error and gap lines have no text from the
 * traffic, so they do not change.
 *
 * `ObserveModePolicy` uses it before a line goes to the send buffer, and
 * `OtelSender` uses it before a line of the buffer goes to OTEL. Thus a line
 * from before the policy goes to OTEL as the app writes it with the policy,
 * but with no policy decision.
 */
export class RecordText {
  /** The field with the text from the traffic, for each line type that has one. A line of the buffer can have any type, so the key is unknown. */
  private static readonly fields: ReadonlyMap<unknown, TextField> = new Map(
    Object.entries(textFieldOfType).flatMap(([type, field]): [string, TextField][] => (field === undefined ? [] : [[type, field]])),
  );

  /** The line with no text from the traffic. The same line when it has no text field. The line of the caller does not change. */
  static removedFrom(record: CaptureRecord): CaptureRecord {
    return RecordText.without(record) ?? record;
  }

  /**
   * A line of the send buffer, as JSON with no line end, with no text from
   * the traffic: byte for byte the JSON of `removedFrom()` for the same line.
   * The same text when the line has no text field, and when it is not a JSON
   * object.
   */
  static removedFromLine(line: string): string {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      return line;
    }
    const removed = typeof value === "object" && value !== null && !Array.isArray(value) ? RecordText.without(value) : undefined;
    return removed === undefined ? line : JSON.stringify(removed);
  }

  /**
   * A copy of the line with no text field, and with `textRemoved: true`
   * last, or undefined when the line has no text field for its type. The
   * copy keeps the type of a `CaptureRecord`: each text field is optional,
   * and each line type with a text field has `textRemoved`. A rest pattern
   * with a computed key cannot keep the type, so the copy loses the field
   * through `Reflect`.
   */
  private static without<Line extends object>(line: Line): Line | undefined {
    const field = RecordText.fields.get(RecordText.field(line, "type"));
    if (field === undefined || RecordText.field(line, field) === undefined) return undefined;
    const copy = { ...line };
    Reflect.deleteProperty(copy, field);
    return Object.assign(copy, { textRemoved: true });
  }

  /** The value of an own field of the line, never of its prototype. */
  private static field(line: object, name: string): unknown {
    return Object.hasOwn(line, name) ? Reflect.get(line, name) : undefined;
  }
}
