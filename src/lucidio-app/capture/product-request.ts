/**
 * The requests that the app sends itself to the AI product, with the page's
 * sign-in (plan, rules 1 and 18). It is the only way for a reader to cause a
 * request. `shell/` gives it. The shell adds the sign-in, and never gives a
 * header to the reader.
 */
export interface ProductRequests {
  /**
   * Sends `GET` to the address: the origin, the path and the query. The
   * request can wait before it goes, for example while other requests are
   * open. Resolves with the result when the request ends. Never rejects, also
   * when the request waits.
   *
   * When the capture of the page ends for good, at the close of its window
   * or at the quit (ticket ER14), a request that went ends as usual. The end
   * of the capture waits for it. It also waits for each handler that the
   * reader chains directly to the promise of this call, at once when it
   * asks, but only for the code that the handler runs before it returns or
   * before its first `await`. The end does not wait for the code after an
   * `await`, or for a later step of the chain (review of PR 209). Thus the
   * reader must write the line of the result in such a handler, with no
   * `await` before the write: then the line comes before the end. A line
   * that the reader writes later can come after the end, and at the quit it
   * can be lost. After the start of the end, no request goes.
   */
  get(address: string): Promise<ProductResponse>;

  /**
   * The reader saw a change of the account of the page (ticket ER07): an
   * account response set another user, or the page signed out. The first
   * account of the page is not a change, but a sign-out always is. Each
   * request that waits and did not go does not go: it resolves with
   * `not-sent` and the reason `account-changed`. A request that went is not
   * changed. The shell cannot tell a change of the account from a newer
   * sign-in of the same account, so only the reader starts this.
   */
  accountChanged(): void;

  /**
   * The reader starts to check the account of the page: the page sent its
   * account request (review of PR 124). The shell keeps the sign-in of the
   * request right after the reader got the request (ticket ER29), but it
   * cannot tell a newer sign-in of the same account from a sign-in of
   * another account. Thus, until each check ends, no request goes: a
   * request that waits stays in the queue, and a new request also waits.
   * The reader ends the check after it read the response, and after it told
   * a change of the account (see `accountChanged()`). Then each request that
   * still waits goes as usual, with the newest sign-in of the page.
   *
   * Gives the end of the check. The reader calls it when the account
   * request ends in any way: its response ends, it fails, it gets a
   * redirect, or the capture stops. A second call does nothing.
   */
  startAccountCheck(): () => void;

  /**
   * The capture of the page stopped (owner's decision of 17 December 2026).
   * Each request that waits and did not go does not go, also a request that
   * an account check holds: it resolves with `not-sent` and the reason
   * `capture-stopped`. A request that went is not changed. The reader calls
   * this before it ends the account checks of the page, so that no request
   * that waited goes after the stop. A request after this call goes as
   * usual, unless the capture of the page ended for good (see `get()`).
   */
  captureStopped(): void;
}

/** The end of a request that the app sends itself. */
export type ProductResponse = ProductAnswered | ProductRequestFailed | ProductRequestNotSent;

interface ProductResult {
  /** When the request ended, in UTC, with milliseconds. */
  readonly time: string;
}

/** The AI product answered. */
interface ProductAnswered extends ProductResult {
  readonly kind: "response";
  readonly status: number;
  /** The body, as text, for an HTTP status from 200 to 299. Empty for another status. */
  readonly body: string;
}

/** The request failed: the connection failed, a redirect came, or the request took too long. */
interface ProductRequestFailed extends ProductResult {
  readonly kind: "failed";
  /** The browser's error text, for example `net::ERR_CONNECTION_RESET`, or `net::ERR_TIMED_OUT` after the time limit. Never `net::ERR_ABORTED`. */
  readonly errorText: string;
}

/** The app sent no request. */
interface ProductRequestNotSent extends ProductResult {
  readonly kind: "not-sent";
  /**
   * `no-sign-in`: the app has no sign-in of the page. The page sent none
   * yet, or the AI product refused the sign-in and the page sent no new one.
   * `not-allowed`: the address is not one that the app may request.
   * `account-changed`: the request waited when the account of the page
   * changed (see `ProductRequests.accountChanged()`).
   * `capture-stopped`: the request waited when the capture of the page
   * stopped (see `ProductRequests.captureStopped()`), or the capture of the
   * page ended for good, at the close of its window or at the quit, before
   * the request went (ticket ER14).
   */
  readonly reason: "no-sign-in" | "not-allowed" | "account-changed" | "capture-stopped";
}
