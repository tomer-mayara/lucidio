import type { CaptureRecord, RecordSink } from "../audit-log/capture-record.ts";
import type { Policy } from "./policy.ts";

/**
 * The checks of the policy in observe mode (plan of the policy file and the
 * OTEL records, rules 5 and 6). It stands between the reader and the event
 * log: it takes each line of the reader, adds what the policy would decide,
 * and gives the line to the event log at once. It holds no line, so it adds
 * no delay.
 *
 * - Each prompt line gets the field `policy`, with the result of check 2
 *   for its AI product and its model. No other line type gets it.
 * - With no policy, each line goes to the event log as it is (rule 5).
 * - The app can give it a new policy at any time. The new policy applies
 *   from the next line.
 *
 * The app does not block: it permits each request, also when the policy
 * would block it.
 */
export class ObserveModePolicy implements RecordSink {
  /** The policy of the next lines, or undefined until the app has a policy. */
  private policy: Pick<Policy, "checkModel"> | undefined;

  constructor(
    /** The event log, which gets each line. */
    private readonly next: RecordSink,
  ) {}

  /** Uses `policy` for the next lines. */
  use(policy: Pick<Policy, "checkModel">): void {
    this.policy = policy;
  }

  /** Gives the line to the event log, with the policy field when it is a prompt line. Throws when the event log throws. */
  write(record: CaptureRecord): void {
    const { policy } = this;
    if (policy === undefined || record.type !== "prompt") {
      this.next.write(record);
      return;
    }
    this.next.write({ ...record, policy: policy.checkModel(record.product, record.model) });
  }
}
