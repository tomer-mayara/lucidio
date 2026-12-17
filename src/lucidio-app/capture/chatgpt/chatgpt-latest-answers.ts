import type { LineWriter } from "../line-writer.ts";

/**
 * The user-stopped error line of one answer (browser plan, rule 12). A stop
 * request of the page writes it, with the time of the stop request, the
 * thread of the answer and the endpoint of its prompt request. The line
 * names the user at the stop request.
 *
 * This is all that the reader keeps of an answer that ended with no
 * completion, for a stop that comes after the end (ticket ER17): the
 * thread, the endpoint, and whether the stop wrote the line.
 */
export class UserStop {
  private isWritten = false;

  constructor(
    private readonly lines: LineWriter,
    /** The thread of the answer. */
    readonly threadId: string,
    /** The method, the origin and the path of the prompt request of the answer. */
    private readonly endpoint: string,
  ) {}

  /** True after a stop wrote the line. */
  get written(): boolean {
    return this.isWritten;
  }

  /** The employee stopped the answer at `time`: writes the line. */
  write(time: string): void {
    this.isWritten = true;
    this.lines.write({ ...this.lines.stamp(time), type: "error", threadId: this.threadId, category: "user-stopped", endpoint: this.endpoint });
  }
}

/**
 * The latest answer of each thread that a stop can still stop (browser
 * plan, rule 12). The stop request of the page names only the thread of the
 * answer that the employee stopped. The answer can stop before or after its
 * request ends, and after a hand-off while its topic runs. Thus a thread
 * keeps the `UserStop` of its latest answer, from the prompt line of the
 * answer until one of these comes:
 * - a stop: an answer gives at most one user-stopped error line;
 * - the end of the answer, complete or cut off: then a stop gives no line;
 * - a new answer of the thread: it replaces the answer before.
 *
 * An answer that ended with no completion keeps its item, because the stop
 * can come after the end, as with ChatGPT's Stop button. The end of an
 * answer removes the item only when the item is still of that answer (ticket
 * ER17). An answer in a thread that the reader made, `new:` and the message
 * ID, has no item: a stop request names only a conversation ID of the AI
 * product.
 */
export class LatestAnswers {
  private readonly stops = new Map<string, UserStop>();

  /** The number of threads whose latest answer a stop can still stop. */
  get size(): number {
    return this.stops.size;
  }

  /** The answer of `stop` is the latest answer of its thread. It replaces the answer before. */
  set(stop: UserStop): void {
    this.stops.set(stop.threadId, stop);
  }

  /**
   * The answer of `stop` ended, complete or cut off, so a stop gives no line
   * now. Its thread forgets it, if it is still the latest answer of the
   * thread.
   */
  forget(stop: UserStop): void {
    if (this.stops.get(stop.threadId) === stop) this.stops.delete(stop.threadId);
  }

  /**
   * The employee stopped the latest answer of the thread at `time`. The
   * answer writes its line, and the thread forgets it. Does nothing for a
   * thread with no answer that a stop can stop.
   */
  stop(threadId: string, time: string): void {
    const stop = this.stops.get(threadId);
    if (stop === undefined) return;
    this.stops.delete(threadId);
    stop.write(time);
  }
}
