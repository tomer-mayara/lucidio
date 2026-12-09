import type { RelayClock } from "../../../src/test-relay/relay/test-relay.ts";
import { FakeClock } from "../fake-clock.ts";

/**
 * A fake clock for the relay whose timers fire early, as a timer of Node on
 * Linux can (see `SystemClock` in `test-relay.ts`). Each timer fires
 * `earlyMs` ms before its time, but not before 1 ms has passed. The time
 * moves only when the test calls `advance()`.
 */
export class EarlyTimerClock extends FakeClock implements RelayClock {
  constructor(private readonly earlyMs: number) {
    super();
  }

  override after(ms: number, callback: () => void): () => void {
    return super.after(Math.max(ms - this.earlyMs, 1), callback);
  }
}
