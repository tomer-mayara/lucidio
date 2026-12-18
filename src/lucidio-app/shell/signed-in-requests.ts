import type { Session } from "electron";
import { clearTimeout, setTimeout } from "node:timers";
import type { JsonObject } from "../capture/json-object.ts";
import type { ProductRequests, ProductResponse } from "../capture/product-request.ts";
import type { OwnRequests } from "../capture/web-product.ts";
import type { RequestDelivery, RequestObserver } from "./network-tap.ts";
import { WebAddress } from "./web-address.ts";

/** Where and how long the app may send its own requests. */
interface SignedInRequestsOptions {
  /** The start page of the AI product. The app sends its requests only to its origin. */
  readonly product: URL;
  /** The own requests that the AI product declares: the paths that the app may request, and the headers of the sign-in. Undefined when it declares none. */
  readonly ownRequests: OwnRequests | undefined;
  /** The longest time of one request, in ms, from when the request goes. The default is 30 000. */
  readonly timeLimit?: number;
}

/** A sign-in of the page. */
interface SignIn {
  /** The sign-in headers of a request of the page, with names in lower case. An own request sends them. */
  readonly headers: Readonly<Record<string, string>>;
  /**
   * The values of the token header and of the other sign-in headers that the
   * product names, in one text (review of PR 218). The app compares two
   * sign-ins by this key. It has no header whose name only starts as the
   * product declares: such a header can change from one request to the next.
   */
  readonly key: string;
}

/** The sign-in of a request of the page that CDP gave, until the end of the turn of its event (see `RequestObserver`). */
interface ArrivedSignIn {
  readonly signIn: SignIn;
  /** True for a request to the path of the account check (`OwnRequests.accountCheckPath`). */
  readonly accountCheck: boolean;
}

/** Why the app sent no request. */
type NotSentReason = Extract<ProductResponse, { kind: "not-sent" }>["reason"];

/** Why a request that waits in the queue does not go. */
type CancelReason = Extract<NotSentReason, "account-changed" | "capture-stopped">;

/**
 * The own requests of one page, as the shell keeps them: the port of the
 * reader, the request observer of the `NetworkTap` of the page (ticket ER29
 * and the review of PR 218), and their stop when the capture of the page ends
 * for good (ticket ER14).
 * `ProductSession` owns them.
 */
export interface PageRequests extends ProductRequests, RequestObserver {
  /**
   * The capture of the page ends for good: its window closes, or the app
   * quits (ticket ER14, owner's decision 8 of 17 December 2026). From this
   * call, no request goes:
   *
   * - Each request that waits does not go, also a request that an account
   *   check holds: it resolves with `not-sent` and the reason
   *   `capture-stopped`.
   * - Each new request does not go: it resolves at once with `not-sent` and
   *   the reason `capture-stopped`.
   * - The app forgets the sign-in of the page, and keeps no new one.
   *
   * A request that went is not aborted: it ends as usual, at the latest at
   * its time limit. Resolves when each request that went has ended, and
   * each handler that the caller chained directly to its result, at once
   * when it asked, has run to its return or to its first `await`. Does not
   * wait for the code after an `await` in such a handler, or for a later
   * step of the chain: a line that the reader writes there can come after
   * the stop, and at the quit it can be lost (see `ProductRequests.get()`).
   * Never rejects. A second call resolves when the requests that are still
   * open end.
   */
  stop(): Promise<void>;
}

/** A request in the queue. */
interface QueuedRequest {
  /** Starts the request now. */
  readonly go: () => void;
  /** Ends the request with no start, for this reason. */
  readonly cancel: (reason: CancelReason) => void;
}

/**
 * Lets only a set number of requests be open at the same time. The other
 * requests wait in a queue. When a request ends, the first request in the
 * queue goes. The requests that wait can be cancelled.
 *
 * A request leaves the queue only when it starts, in the same call (review
 * of PR 124). Thus a request that waits stays in the queue until the moment
 * that it starts, and `cancelWaiting()` cancels it at each time before that
 * moment. While a hold did not end, no request starts (see `hold()`).
 */
class RequestQueue {
  /** The number of open requests. */
  private open = 0;
  /** The number of holds that did not end. */
  private holds = 0;
  /** The requests that wait, first in, first out. */
  private readonly waiting: QueuedRequest[] = [];

  /** `most` is the number of requests that can be open at the same time. */
  constructor(private readonly most: number) {}

  /**
   * Sends the request when fewer than `most` requests are open. Resolves
   * with its result, or rejects with its error. A request that waits and is
   * cancelled (see `cancelWaiting()`) does not go: it resolves with the
   * result of `cancelled` for the reason of the cancel.
   */
  send<T>(request: () => Promise<T>, cancelled: (reason: CancelReason) => T): Promise<T> {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    const go = (): void => {
      this.open += 1;
      // The executor calls `request` at once, and makes an error that it throws a rejection.
      new Promise<T>((start) => start(request()))
        .finally(() => {
          this.open -= 1;
          this.startNext();
        })
        .then(resolve, reject);
    };
    this.waiting.push({ go, cancel: (reason) => resolve(cancelled(reason)) });
    this.startNext();
    return promise;
  }

  /** Cancels each request that waits, for this reason. An open request is not changed. */
  cancelWaiting(reason: CancelReason): void {
    for (const { cancel } of this.waiting.splice(0)) cancel(reason);
  }

  /**
   * Holds the queue: no request starts until the hold ends. Each request
   * waits, also when fewer than `most` requests are open. An open request is
   * not changed. Gives the end of the hold. When the last hold ends, the
   * requests that wait start as usual. A second call of the end does nothing.
   */
  hold(): () => void {
    this.holds += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.holds -= 1;
      this.startNext();
    };
  }

  /** Starts the requests that wait, in their order, while no hold is on and fewer than `most` requests are open. */
  private startNext(): void {
    while (this.holds === 0 && this.open < this.most) {
      const next = this.waiting.shift();
      if (next === undefined) return;
      next.go();
    }
  }
}

/**
 * Sends the app's own requests to the AI product, with the sign-in of the
 * page (plan, rules 1 and 18, the security review of item 5b, and the review
 * of 6 December 2026). It wraps `fetch` of the session of the page. It reads
 * the request of each CDP event `Network.requestWillBeSent`, which
 * `NetworkTap` gives it (see `RequestObserver`). It is the only code that
 * reads the sign-in headers of a request of the page. The app reads one
 * other header of such a request: `NetworkTap` reads `Content-Encoding`, only
 * when the reader reads the bodies of the request as bytes (plan of more AI
 * products, rule 14).
 * The AI product declares its paths and the names of its headers
 * (`OwnRequests`, plan of more AI products, rule 2):
 *
 * - It does not listen to the debugger of the page. `NetworkTap` gives it
 *   each request of the page when CDP gives it, and the start and the end of
 *   the turn of its event in the queue of the tap (ticket ER29 and the review
 *   of PR 218). It keeps the sign-in of a request only at the end of that
 *   turn, after the reader got the request (see `requestTurnEnded()`). Thus
 *   it never sends a request with a sign-in that the reader did not get yet.
 *   The page sends its sign-in on its requests to the API of the AI product.
 *   These requests go to the origin of the AI product, to a path that starts
 *   with the API path that the product declares. For each such request with
 *   a Bearer token in the token header, it keeps the token header, the other
 *   sign-in headers that the product names, and each header whose name
 *   starts as the product declares. It compares the names in lower case. It
 *   keeps no other header. Each such request replaces all of the kept
 *   headers, unless its turn keeps nothing (see `requestTurnEnded()`). It
 *   compares two sign-ins by the values of the token header and of the
 *   other sign-in headers that the product names. It never reads a
 *   response, a cookie or another CDP event. After the stop, it keeps no
 *   sign-in.
 * - A Bearer token is `Bearer `, and then a token with no white space. A
 *   request with another value in the token header does not replace the
 *   kept headers. An example is `Bearer ` with no token.
 * - It forgets the kept headers when the AI product answers an own request
 *   with HTTP 401 or 403, and the kept headers have the sign-in of that
 *   request. Headers with a newer sign-in of the page stay. Until the page
 *   sends a Bearer token again, the result of each request is `no-sign-in`.
 *   A request of the page that CDP gave before the refusal, with the refused
 *   sign-in, does not make the sign-in usable again (review of PR 218). A
 *   request that CDP gave after the refusal can.
 * - It keeps the headers in memory only, in an ECMAScript private field.
 *   Only the members with a `#` name touch them. It gives them only to its
 *   own `fetch`. No result, error, log, event or file gets them.
 * - It sends only `GET`, and only to the paths that it gets, on the origin of
 *   the AI product. It sends nothing to another address. It refuses each
 *   redirect, so that a redirect cannot take the sign-in to another host or
 *   another path.
 * - At most two own requests are open at the same time. The other requests
 *   wait in a queue, first in, first out. An address that the app may not
 *   request gets its result immediately. A waiting request reads the kept
 *   headers only when it goes, and it leaves the queue only then. When the
 *   reader tells that the account of the page changed, each waiting request
 *   does not go (see `accountChanged()`). While the reader checks the
 *   account of the page, no request goes (see `startAccountCheck()`). During
 *   the turn of each request event of the page in the queue of the tap, no
 *   request goes either (see `requestTurnStarted()`). When the capture of
 *   the page stops, each waiting request does not go (see
 *   `captureStopped()`). When the capture of the page ends for good, at the
 *   close of its window or at the quit, no request goes again, and the
 *   requests that went end as usual (see `stop()`).
 * - Each request has a time limit, which starts when the request goes. The
 *   timer of the time limit does not keep the event loop of Node.js open.
 * - The request has the cookies and the user agent of the session of the
 *   page, as the page's own request does.
 * - A result has only the status and the body, the browser's error text, or
 *   the reason why the app sent nothing.
 */
export class SignedInRequests implements PageRequests {
  /** The longest time of one request, in ms, from when the request goes. */
  static readonly timeLimit = 30_000;
  /**
   * The most own requests that are open at the same time. One answer can
   * cause many own requests: for example in ChatGPT, one request for each
   * subagent of the answer. The limit stops a burst of requests with the
   * token.
   */
  private static readonly openLimit = 2;
  /** A value of the token header with a Bearer token: `Bearer `, and then a token with no white space. */
  private static readonly bearerToken = /^Bearer \S+$/;
  /** The HTTP statuses with which the AI product refuses a sign-in. */
  private static readonly refusals: readonly number[] = [401, 403];
  /** A code of a network error of Chromium, for example `net::ERR_CONNECTION_RESET`. */
  private static readonly errorCode = /net::ERR_[A-Z0-9_]+/;
  /** The error text of the page's own abort. The reader ignores a request that ends with it (plan, rule 11). */
  private static readonly aborted = "net::ERR_ABORTED";
  private static readonly failed = "net::ERR_FAILED";
  private static readonly timedOut = "net::ERR_TIMED_OUT";

  /** The sign-in of the latest request of the page whose turn kept it. Undefined before the first one, after the AI product refused it, and after the stop. */
  #signIn: SignIn | undefined;
  /** The sign-in of each request of the page to the API that CDP gave, until the end of its turn, by the arrival number of its event. */
  readonly #arrived = new Map<number, ArrivedSignIn>();
  /** The key of each sign-in that waits for the turn of its account request: see `requestArrived()`. */
  readonly #pending = new Set<string>();
  /** The key of each sign-in that the AI product refused, with the arrival number of the latest request event at the time of the refusal. */
  readonly #refused = new Map<string, number>();
  /** The arrival number of the latest request event that CDP gave. */
  private latestArrival = 0;
  /** The end of the hold of the queue for the turn of each request event, by its arrival number. */
  private readonly turnHolds = new Map<number, () => void>();
  private readonly queue = new RequestQueue(SignedInRequests.openLimit);
  /** The requests that wait or are open, until they end. */
  private readonly unfinished = new Set<Promise<ProductResponse>>();
  /** True after `stop()`. Then no request goes. */
  private stopped = false;
  private readonly origin: string;
  private readonly apiPath: string;
  private readonly accountCheckPath: string;
  private readonly paths: ReadonlySet<string>;
  /** The names of the declared headers, in lower case, as `#signInOf()` compares them. */
  private readonly tokenHeader: string;
  private readonly signInHeaders: ReadonlySet<string>;
  /** The declared starts of header names, in lower case. An empty start names no header, thus it is not here. */
  private readonly signInHeaderStarts: readonly string[];
  private readonly timeLimit: number;

  /** See `forPage()`. */
  private constructor(
    private readonly session: Pick<Session, "fetch">,
    product: URL,
    ownRequests: OwnRequests,
    timeLimit: number | undefined,
  ) {
    const { apiPath, paths, accountCheckPath, tokenHeader, signInHeaders, signInHeaderStarts } = ownRequests;
    // The path of each http or https address starts with "/". A path with no "/" at the start matches no address, and an empty API path matches each path.
    if (tokenHeader === "" || ![apiPath, accountCheckPath, ...paths].every((path) => path.startsWith("/"))) {
      throw new Error("The own requests of the AI product are wrong: the token header is empty, or a path does not start with /.");
    }
    this.origin = product.origin;
    this.apiPath = apiPath;
    this.accountCheckPath = accountCheckPath;
    this.paths = new Set(paths);
    this.tokenHeader = tokenHeader.toLowerCase();
    this.signInHeaders = new Set(signInHeaders.map((name) => name.toLowerCase()));
    this.signInHeaderStarts = signInHeaderStarts.filter((start) => start !== "").map((start) => start.toLowerCase());
    this.timeLimit = timeLimit ?? SignedInRequests.timeLimit;
  }

  /**
   * The own requests of the page of the AI product. `session` is the session
   * of the page, for example `webContents.session`. Give them to the
   * `NetworkTap` of the page as its request observer, so that they get the
   * requests of the page (see `RequestObserver`).
   *
   * A product that declares no own requests gets requests that ignore the
   * requests of the page. Thus the app keeps no header of the page. Each
   * request then gives `not-sent` with the reason `not-allowed`, and sends
   * nothing.
   * After the stop, each request gives the reason `capture-stopped`, as
   * `PageRequests.stop()` states (review of PR 209). A reader gives a gap
   * line for `not-allowed`, but no line for `capture-stopped`.
   *
   * Throws when the declaration is wrong: the token header is empty, or the
   * API path, the path of the account check or a path does not start with
   * `/`.
   */
  static forPage(session: Pick<Session, "fetch">, options: SignedInRequestsOptions): PageRequests {
    const { product, ownRequests, timeLimit } = options;
    if (ownRequests === undefined) {
      let reason: NotSentReason = "not-allowed";
      return {
        get: () => Promise.resolve(SignedInRequests.notSent(reason)),
        requestArrived: () => {},
        requestTurnStarted: () => {},
        requestTurnEnded: () => {},
        accountChanged: () => {},
        startAccountCheck: () => () => {},
        captureStopped: () => {},
        stop: () => {
          reason = "capture-stopped";
          return Promise.resolve();
        },
      };
    }
    return new SignedInRequests(session, product, ownRequests, timeLimit);
  }

  /**
   * Sends `GET` to the address with the sign-in of the page, and resolves
   * with the result when the request ends. While two own requests are open,
   * the request waits until one of them ends. Sends nothing when the app may
   * not request the address, and then resolves immediately. Waits while the
   * reader checks the account of the page. Sends nothing when the app has no
   * sign-in at the time when the request goes, or when the account changes
   * or the capture stops while the request waits. Sends nothing after the
   * stop (see `stop()`). Never rejects, also when the request waits.
   *
   * Gives the same promise that `stop()` waits for, so that a handler that
   * the caller chains to it at once runs before the stop resolves, up to its
   * return or its first `await` (see `ProductRequests.get()`).
   */
  get(address: string): Promise<ProductResponse> {
    if (this.stopped) return Promise.resolve(SignedInRequests.notSent("capture-stopped"));
    const url = this.allowedAddress(address);
    if (url === undefined) return Promise.resolve(SignedInRequests.notSent("not-allowed"));
    const result = this.queue.send(
      () => this.#send(url),
      (reason) => SignedInRequests.notSent(reason),
    );
    this.unfinished.add(result);
    void result.then(() => this.unfinished.delete(result));
    return result;
  }

  /**
   * CDP gave the request event with this arrival number (see
   * `RequestObserver`). Notes the sign-in of a request to the API of the AI
   * product, but does not use it yet: see `requestTurnEnded()`. When the
   * request goes to the path of the account check, and its sign-in is not
   * the kept sign-in, the sign-in waits for the turn of this account request
   * (review of PR 218). Until the first turn of such an account request,
   * another request with that sign-in does not make it usable. After the
   * stop, notes nothing.
   */
  requestArrived(arrival: number, request: JsonObject): void {
    this.latestArrival = arrival;
    if (!this.stopped) this.#arrive(arrival, request);
  }

  /**
   * The turn of the request event with this arrival number starts (review of
   * PR 218). Until the turn ends, no request goes, as during an account
   * check: the turn can end an account check and start the next one, as at a
   * redirect, or give a new sign-in. The turn also lasts while the tap waits
   * for a request body, up to the time limit of the tap. A request that went
   * is not changed.
   */
  requestTurnStarted(arrival: number): void {
    this.turnHolds.set(arrival, this.queue.hold());
  }

  /**
   * The turn of the request event with this arrival number ends: the reader
   * got all that the event gives (ticket ER29 and the review of PR 218). Then
   * the sign-in of the request becomes the kept sign-in, and after that the
   * requests that wait can go. Thus the sign-in of an account request comes
   * after the reader started to check the account (see
   * `startAccountCheck()`), and a request that waits does not go with it
   * before the check ends. The turn keeps nothing:
   *
   * - when the reader threw for the event (`delivery` is `threw`);
   * - when the sign-in waits for the turn of its account request, and this
   *   request is not an account request (see `requestArrived()`);
   * - when the AI product refused the sign-in after CDP gave this event;
   * - after the stop.
   */
  requestTurnEnded(arrival: number, delivery: RequestDelivery): void {
    this.#endTurn(arrival, delivery === "delivered");
    const endHold = this.turnHolds.get(arrival);
    this.turnHolds.delete(arrival);
    endHold?.();
  }

  /**
   * The reader saw a change of the account of the page (ticket ER07). Each
   * request that waits in the queue does not go, and resolves with
   * `not-sent` and the reason `account-changed`. An open request is not
   * changed. The app does not do this when the page sends a newer sign-in:
   * the headers cannot tell a change of the account from a newer token of
   * the same account.
   */
  accountChanged(): void {
    this.queue.cancelWaiting("account-changed");
  }

  /**
   * The reader starts to check the account of the page (review of PR 124).
   * Until the check ends, no request goes. The sign-in of the account
   * request becomes usable after this call, at the end of the turn of its
   * request event, while the check holds the queue (ticket ER29, see
   * `requestTurnEnded()`). Then a request that waits goes with the newest
   * sign-in, unless the reader told a change of the account before the end.
   * Gives the end of the check. See `ProductRequests.startAccountCheck()`.
   */
  startAccountCheck(): () => void {
    return this.queue.hold();
  }

  /**
   * The capture of the page stopped (owner's decision of 17 December 2026).
   * Each request that waits in the queue does not go, also while an account
   * check holds the queue, and resolves with `not-sent` and the reason
   * `capture-stopped`. An open request is not changed. No sign-in waits for
   * the turn of its account request any more (see `requestArrived()`). See
   * `ProductRequests.captureStopped()`.
   */
  captureStopped(): void {
    this.queue.cancelWaiting("capture-stopped");
    this.#pending.clear();
  }

  /**
   * The capture of the page ends for good (ticket ER14). No request goes
   * again, the app forgets the sign-in of the page and keeps no new one, and
   * each request that waits resolves with `not-sent` and the reason
   * `capture-stopped`. Resolves when each request that went has ended. See
   * `PageRequests.stop()`.
   */
  stop(): Promise<void> {
    if (!this.stopped) {
      this.stopped = true;
      this.#signIn = undefined;
      this.#arrived.clear();
      this.#pending.clear();
      this.#refused.clear();
      this.queue.cancelWaiting("capture-stopped");
    }
    return Promise.allSettled(this.unfinished).then(() => undefined);
  }

  /** Notes the sign-in of a request that the page sends to the API of the AI product, until the end of its turn. See `requestArrived()`. */
  #arrive(arrival: number, request: JsonObject): void {
    const url = WebAddress.parse(request.string("url"));
    if (url?.origin !== this.origin || !url.pathname.startsWith(this.apiPath)) return;
    const signIn = this.#signInOf(request.field("headers"));
    if (signIn === undefined) return;
    const accountCheck = url.pathname === this.accountCheckPath;
    if (accountCheck && signIn.key !== this.#signIn?.key) this.#pending.add(signIn.key);
    this.#arrived.set(arrival, { signIn, accountCheck });
  }

  /**
   * Keeps the sign-in of the request event with this arrival number, at the
   * end of its turn, unless a rule of `requestTurnEnded()` stops it. Each
   * request event that CDP gave before this one had its turn.
   */
  #endTurn(arrival: number, delivered: boolean): void {
    const arrived = this.#arrived.get(arrival);
    this.#arrived.delete(arrival);
    const refusedAt = arrived === undefined ? undefined : this.#refused.get(arrived.signIn.key);
    // Each request event that CDP gave before a refusal had its turn now, so the refusal stops no later turn.
    for (const [key, latest] of this.#refused) if (latest <= arrival) this.#refused.delete(key);
    if (arrived === undefined) return;
    const { signIn, accountCheck } = arrived;
    const pending = this.#pending.has(signIn.key);
    // The first turn of an account request with the sign-in ends its wait, also when the reader threw.
    if (accountCheck) this.#pending.delete(signIn.key);
    if (!delivered || this.stopped || (pending && !accountCheck)) return;
    if (refusedAt === undefined || arrival > refusedAt) this.#signIn = signIn;
  }

  /**
   * Sends the request with the kept sign-in, and reads the body of a
   * success. The time limit starts now, and includes the body. Sends nothing
   * when the app has no sign-in. Forgets the sign-in when the AI product
   * refuses it.
   */
  async #send(url: URL): Promise<ProductResponse> {
    const signIn = this.#signIn;
    if (signIn === undefined) return SignedInRequests.notSent("no-sign-in");
    const timeLimit = new AbortController();
    // As in NetworkTap, the timer does not keep the event loop of Node.js open.
    const timer = setTimeout(() => timeLimit.abort(), this.timeLimit).unref();
    try {
      const response = await this.session.fetch(url.href, {
        method: "GET",
        headers: signIn.headers,
        // The page's cookies, as the page's own request has them.
        credentials: "include",
        // A redirect could take the sign-in to another host, or to another path.
        redirect: "error",
        signal: timeLimit.signal,
      });
      if (SignedInRequests.refusals.includes(response.status)) this.#refuse(signIn);
      const body = await SignedInRequests.body(response);
      return { kind: "response", time: SignedInRequests.now(), status: response.status, body };
    } catch (error) {
      const errorText = timeLimit.signal.aborted ? SignedInRequests.timedOut : SignedInRequests.errorText(error);
      return { kind: "failed", time: SignedInRequests.now(), errorText };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Forgets the sign-in that the AI product refused, if the app still keeps
   * it, by value. A newer sign-in of the page stays. Notes the refusal with
   * the arrival number of the latest request event, so that no request event
   * that CDP gave before the refusal makes the sign-in usable again.
   */
  #refuse(refused: SignIn): void {
    this.#refused.set(refused.key, this.latestArrival);
    if (this.#signIn?.key === refused.key) this.#signIn = undefined;
  }

  /**
   * The sign-in in the headers of a request, with names in lower case, or
   * undefined when the token header has no Bearer token.
   */
  #signInOf(headers: unknown): SignIn | undefined {
    if (typeof headers !== "object" || headers === null) return undefined;
    const entries: [string, unknown][] = Object.entries(headers);
    const signIn = new Map<string, string>();
    for (const [name, value] of entries) {
      // Header names are case-insensitive. CDP gives them as the page wrote them.
      const lowerName = name.toLowerCase();
      if (typeof value === "string" && this.isSignInHeader(lowerName)) signIn.set(lowerName, value);
    }
    if (!SignedInRequests.bearerToken.test(signIn.get(this.tokenHeader) ?? "")) return undefined;
    const key = JSON.stringify([this.tokenHeader, ...this.signInHeaders].map((name) => signIn.get(name) ?? null));
    return { headers: Object.fromEntries(signIn), key };
  }

  private isSignInHeader(name: string): boolean {
    return name === this.tokenHeader || this.signInHeaders.has(name) || this.signInHeaderStarts.some((start) => name.startsWith(start));
  }

  /**
   * The address as a URL, when the app may request it: on the origin of the
   * AI product, with a path that the app may request, and with no user name,
   * password or fragment. Else undefined. The URL parser removes each `..`
   * from the path before the check, so the request goes to the path that the
   * check sees.
   */
  private allowedAddress(address: string): URL | undefined {
    const url = WebAddress.parse(address);
    if (url?.origin !== this.origin || !this.paths.has(url.pathname)) return undefined;
    // An empty fragment gives an empty `hash`, but the address still ends with "#".
    return url.username === "" && url.password === "" && !url.href.includes("#") ? url : undefined;
  }

  /** The body of a success (HTTP 200 to 299), as text. The app does not read the body of another status: it cancels it. */
  private static async body(response: Response): Promise<string> {
    if (response.ok) return response.text();
    await response.body?.cancel().catch(() => undefined);
    return "";
  }

  /**
   * The browser's error text in the message of an error, or
   * `net::ERR_FAILED` when the message has none. The message can have the
   * address or a header, so the result never has more of it. Gives
   * `net::ERR_FAILED` for `net::ERR_ABORTED`, because the reader ignores
   * the page's own aborts.
   */
  private static errorText(error: unknown): string {
    const code = error instanceof Error ? SignedInRequests.errorCode.exec(error.message)?.[0] : undefined;
    return code === undefined || code === SignedInRequests.aborted ? SignedInRequests.failed : code;
  }

  private static notSent(reason: NotSentReason): ProductResponse {
    return { kind: "not-sent", time: SignedInRequests.now(), reason };
  }

  /** The time now, in UTC, with milliseconds. */
  private static now(): string {
    return new Date().toISOString();
  }
}
