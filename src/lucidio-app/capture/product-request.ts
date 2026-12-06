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
   */
  get(address: string): Promise<ProductResponse>;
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
   */
  readonly reason: "no-sign-in" | "not-allowed";
}
