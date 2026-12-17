import type { LineWriter } from "./line-writer.ts";

/** Sets the user of the next lines to the email of one response: see `AccountOrder.request()`. An empty email gives "unknown". */
export type UserChange = (email: string) => void;

/**
 * The order of the account requests of a reader, and its confirmed
 * sign-outs (ticket ER06). Each account request takes a number at its
 * request event, in the order of the request events. Its response sets the
 * user of the next lines only if no account request that started after it
 * set the user before, and no confirmed sign-out came after its request
 * event. Thus a late response of an earlier request does not undo a
 * sign-out or a change of account. A confirmed sign-out always sets
 * "unknown": no account response can stop it. An account request that
 * starts after it sets the user as usual. A response that does not set the
 * user changes nothing: for example a body that the reader cannot read, a
 * failure, a lost body or a failed sign-out. Each reader has its own order,
 * because each page shows its own account.
 */
export class AccountOrder {
  /** The number of the last account request. */
  private requested = 0;
  /** A response of an account request with this number or a lower number does not set the user. */
  private stale = 0;

  constructor(private readonly lines: LineWriter) {}

  /** Takes the next number, at the request event of an account request. Gives the change of the user of its response. */
  request(): UserChange {
    this.requested += 1;
    const number = this.requested;
    return (email) => {
      if (number <= this.stale) return;
      this.stale = number;
      this.lines.setUser(email);
    };
  }

  /** A confirmed sign-out, for example a successful response of the sign-out: the user is "unknown", and each account request that started before now is stale. */
  signedOut(): void {
    this.stale = this.requested;
    this.lines.setUser("");
  }
}
