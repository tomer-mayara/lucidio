import type { CaptureRecord, RecordSink } from "../audit-log/capture-record.ts";
import type { Policy } from "./policy.ts";

/** What the observe mode uses of a policy: check 2, and the text setting of the records (rule 7). */
export interface ObservedPolicy extends Pick<Policy, "checkModel"> {
  readonly records: Pick<Policy["records"], "text">;
}

/**
 * The checks of the policy in observe mode (plan of the policy file and the
 * OTEL records, rules 5 to 7). It stands between the reader and the event
 * log: it takes each line of the reader, adds what the policy would decide,
 * removes the text when the policy turns it off, and gives the line to the
 * event log at once. It holds no line, so it adds no delay.
 *
 * - Each prompt line gets the field `policy`, with the result of check 2
 *   for its AI product and its model. No other line type gets it.
 * - When the policy turns off the text (`records.text` is false), each line
 *   loses its text before it goes to the event log. Thus the text never goes
 *   to the disk. See `withoutText()`.
 * - With no policy, each line goes to the event log as it is, with its text
 *   (rule 5).
 * - The app can give it a new policy at any time. The new policy applies
 *   from the next line. It does not change the lines before it.
 *
 * The app does not block: it permits each request, also when the policy
 * would block it.
 */
export class ObserveModePolicy implements RecordSink {
  /** The policy of the next lines, or undefined until the app has a policy. */
  private policy: ObservedPolicy | undefined;

  constructor(
    /** The event log, which gets each line. */
    private readonly next: RecordSink,
  ) {}

  /** Uses `policy` for the next lines. */
  use(policy: ObservedPolicy): void {
    this.policy = policy;
  }

  /**
   * Gives the line to the event log, with the policy field when it is a
   * prompt line, and with no text when the policy turns off the text. The
   * line of the reader does not change. Throws when the event log throws.
   */
  write(record: CaptureRecord): void {
    const { policy } = this;
    if (policy === undefined) {
      this.next.write(record);
      return;
    }
    const checked = record.type === "prompt" ? { ...record, policy: policy.checkModel(record.product, record.model) } : record;
    this.next.write(policy.records.text ? checked : ObserveModePolicy.withoutText(checked));
  }

  /**
   * The line with no text from the traffic (rule 7): no `text` of a prompt,
   * response or thinking line, no `input` of a tool-call line, and no
   * `output` of a tool-response line. A line that lost such a field gets
   * `textRemoved: true`, also when the text was empty. A line with no such
   * field does not change. Other fields stay, for example the model, and the
   * names, sizes and media types of files. Error and gap lines have no text
   * from the traffic, so they do not change.
   */
  private static withoutText(record: CaptureRecord): CaptureRecord {
    switch (record.type) {
      case "prompt":
      case "response":
      case "thinking": {
        const { text, ...line } = record;
        return text === undefined ? record : { ...line, textRemoved: true };
      }
      case "tool-call": {
        const { input, ...line } = record;
        return input === undefined ? record : { ...line, textRemoved: true };
      }
      case "tool-response": {
        const { output, ...line } = record;
        return output === undefined ? record : { ...line, textRemoved: true };
      }
      default:
        return record;
    }
  }
}
