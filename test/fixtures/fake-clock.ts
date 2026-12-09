import type { SenderClock } from "../../src/lucidio-app/audit-log/otel-sender.ts";

/** A timer of the fake clock. */
interface FakeTimer {
  /** When the timer runs, in ms of the fake clock. */
  readonly at: number;
  /** The order of the calls: of two timers at the same time, the first call runs first. */
  readonly order: number;
  readonly callback: () => void;
}

/**
 * A clock for unit tests: its time moves only when the test calls
 * `advance()`. Then each timer runs at its time, in the order of the times.
 * After each timer, the clock lets the promises of the code settle, so that
 * the code can set the next timer.
 */
export class FakeClock implements SenderClock {
  private time = 0;
  private count = 0;
  private timers: FakeTimer[] = [];

  /** The times of the timers that wait, in ms from now, in the order that they run. */
  get waits(): number[] {
    return this.sorted().map((timer) => timer.at - this.time);
  }

  /** The time of the fake clock, in ms from its start. */
  now(): number {
    return this.time;
  }

  /** Lets the promises of the code settle: each callback of a settled promise runs before this resolves. */
  static settle(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }

  after(ms: number, callback: () => void): () => void {
    const timer: FakeTimer = { at: this.time + ms, order: this.count, callback };
    this.count += 1;
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((other) => other !== timer);
    };
  }

  /** Moves the time `ms` ms on, and runs each timer whose time comes. */
  async advance(ms: number): Promise<void> {
    const end = this.time + ms;
    await FakeClock.settle();
    for (let next = this.sorted()[0]; next !== undefined && next.at <= end; next = this.sorted()[0]) {
      const timer = next;
      this.timers = this.timers.filter((other) => other !== timer);
      this.time = timer.at;
      timer.callback();
      await FakeClock.settle();
    }
    this.time = end;
  }

  private sorted(): FakeTimer[] {
    return [...this.timers].sort((first, second) => first.at - second.at || first.order - second.order);
  }
}
