import { setTimeout as delay } from "node:timers/promises";

/** Asks again and again until a test condition is true. */
export class Poll {
  private static readonly interval = 20;

  /**
   * Resolves with the first value of `find` that is not undefined. Rejects
   * after `timeout` ms with a message that names `what`.
   */
  static async until<T>(what: string, find: () => T | undefined | Promise<T | undefined>, timeout = 10_000): Promise<T> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const found = await find();
      if (found !== undefined) return found;
      if (Date.now() > deadline) throw new Error(`No ${what} in ${timeout} ms.`);
      await delay(Poll.interval);
    }
  }
}
