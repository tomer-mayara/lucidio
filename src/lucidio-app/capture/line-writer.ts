import type { CaptureRecord, Product, RecordBase, RecordSink, SeqCounter } from "../audit-log/capture-record.ts";

/**
 * The user of a piece of work: the user that the reader knew at the event
 * that started the work (ticket ER07). Each line of the work names this
 * user, also when the reader writes the line after a change of the account
 * or a sign-out. See `LineWriter.actor()`.
 */
export interface Actor {
  /** The email of the account, or "unknown". */
  readonly user: string;
  /** The count of the changes of the account of the page before the work started (see `LineWriter.setUser()`). */
  readonly account: number;
}

/**
 * Gives each line its time, seq, product and user when its event occurs, and
 * writes the lines. The seq comes from `sequence`, the counter of the app.
 * The reader gives the ID of its product, as a value (plan of more AI
 * products, "The parts").
 *
 * A line names the user that the reader knew when the work of the line
 * started (ticket ER07): for example the prompt of a turn for each line of
 * its answer, or the request event of a request for its error line. The
 * reader takes the actor of the work with `actor()` at the event that starts
 * the work, and gives it to `stamp()` for each line of the work. A line of
 * work whose start the reader did not see names the user at the event of the
 * line.
 */
export class LineWriter {
  private static readonly unknownUser = "unknown";

  private user = LineWriter.unknownUser;
  /** The count of the changes of the account of the page. */
  private account = 0;
  /** True after the first account or the first sign-out of the page. */
  private accountKnown = false;

  constructor(
    private readonly sink: RecordSink,
    private readonly sequence: SeqCounter,
    /** The ID of the AI product on each line. */
    private readonly product: Product,
  ) {}

  /**
   * The email of the account. An empty email is a sign-out: the page shows
   * no account, and the user is "unknown". Gives true when the account of
   * the page changes: when the user changes, but not at the first account of
   * the page (owner's decision of 17 December 2026). A sign-out is always a
   * change, also when the user is already "unknown", for example before the
   * first account of the page (review of PR 124). The user "unknown" before
   * the first account or sign-out only means that the reader does not know
   * the account yet. A sign-in after a sign-out is a change, also of the same
   * account, because the page showed an account or a sign-out before.
   */
  setUser(email: string): boolean {
    const user = email === "" ? LineWriter.unknownUser : email;
    const changed = email === "" || (user !== this.user && this.accountKnown);
    if (changed) this.account += 1;
    this.accountKnown = true;
    this.user = user;
    return changed;
  }

  /** The actor of work that starts now: the user that the reader knows now. A later change of the user does not change it. */
  actor(): Actor {
    return { user: this.user, account: this.account };
  }

  /** True when the account of the page did not change after the start of the work of `actor`. */
  isCurrent(actor: Actor): boolean {
    return actor.account === this.account;
  }

  /**
   * The fields of a line whose event occurs now, at `time`. The line takes
   * the next seq of the counter now (rule 6 of the browser capture plan). It
   * names the user of `actor`: the user at the start of the work of the
   * line. With no actor, the work starts now, and the line names the user
   * that the reader knows now.
   */
  stamp(time: string, actor: Actor = this.actor()): RecordBase {
    return { formatVersion: 2, time, seq: this.sequence.next(), product: this.product, source: "browser", user: actor.user };
  }

  write(record: CaptureRecord): void {
    this.sink.write(record);
  }
}
