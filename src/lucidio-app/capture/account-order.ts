import type { LineWriter } from "./line-writer.ts";

/** Sets the user of the next lines to the email of one response: see `AccountOrder.request()`. An empty email gives "unknown". */
export type UserChange = (email: string) => void;

/**
 * The order of the requests of a reader that tell who is signed in: the
 * account requests and the sign-outs (ticket ER06). Each such request takes
 * a number at its request event, in the order of the request events. Its
 * response sets the user of the next lines only if its number is newer than
 * the number of the last request that set the user. Thus a late response of
 * an earlier request does not undo a sign-out or a change of account. A
 * response that does not set the user changes nothing: for example a body
 * that the reader cannot read, a failure or a lost body. Each reader has its
 * own order, because each page shows its own account.
 */
export class AccountOrder {
  /** The number of the last request. */
  private requested = 0;
  /** The number of the last request that set the user, or 0. */
  private applied = 0;

  constructor(private readonly lines: LineWriter) {}

  /** Takes the next number, at the request event of an account request or of a sign-out. Gives the change of the user of its response. */
  request(): UserChange {
    this.requested += 1;
    const number = this.requested;
    return (email) => {
      if (number <= this.applied) return;
      this.applied = number;
      this.lines.setUser(email);
    };
  }
}
