import type { SeqCounter } from "./capture-record.ts";

/**
 * The counter of seq for one start of the app. The reader takes the seq of
 * each line from it. Later, the event log also takes the seq of its own gap
 * lines from it (plan of the policy file and the OTEL records, rule 9). Thus
 * seq goes up by one for each line of the app. Make one counter at each
 * start of the app: the first seq is 1.
 */
export class RecordSequence implements SeqCounter {
  /** The last seq that the counter gave. 0 before the first call. */
  private last = 0;

  next(): number {
    this.last += 1;
    return this.last;
  }
}
