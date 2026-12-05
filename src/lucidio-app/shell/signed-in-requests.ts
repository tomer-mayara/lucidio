import type { Debugger, Session } from "electron";
import { JsonObject } from "../capture/json-object.ts";
import type { ProductRequests, ProductResponse } from "../capture/product-request.ts";
import { WebAddress } from "./web-address.ts";

/** Where and how long the app may send its own requests. */
interface SignedInRequestsOptions {
  /** The start page of the AI product. The app sends its requests only to its origin. */
  readonly product: URL;
  /** The paths that the app may request, for example `/backend-api/flora/subagent/thread/turns`. */
  readonly paths: readonly string[];
  /** The longest time of one request, in ms. The default is 30 000. */
  readonly timeLimit?: number;
}

/** The headers of the page's sign-in, with names in lower case. */
type SignIn = Readonly<Record<string, string>>;

/** Why the app sent no request. */
type NotSentReason = Extract<ProductResponse, { kind: "not-sent" }>["reason"];

/**
 * Sends the app's own requests to the AI product, with the sign-in of the
 * page (plan, rules 1 and 18, and the security review of item 5b). It wraps
 * `fetch` of the session of the page, and the CDP event
 * `Network.requestWillBeSent`. It is the only code that reads a request
 * header:
 *
 * - It listens to the debugger of the page, but does not attach it.
 *   `NetworkTap` attaches it. The page sends its sign-in on its requests to
 *   the API of the AI product. These requests go to the origin of the AI
 *   product, to a path that starts with `/backend-api/`. For each such
 *   request with a Bearer token, it keeps the `authorization`,
 *   `chatgpt-account-id` and `oai-*` headers, and no other header. Each such
 *   request replaces all of the kept headers. It never reads a response, a
 *   cookie or another CDP event.
 * - It keeps the headers in memory only, in an ECMAScript private field.
 *   Only the members with a `#` name touch them. It gives them only to its
 *   own `fetch`. No result, error, log, event or file gets them.
 * - It sends only `GET`, and only to the paths that it gets, on the origin of
 *   the AI product. It sends nothing to another address. It refuses each
 *   redirect, so that a redirect cannot take the sign-in to another host.
 *   Each request has a time limit.
 * - The request has the cookies and the user agent of the session of the
 *   page, as the page's own request does.
 * - A result has only the status and the body, the browser's error text, or
 *   the reason why the app sent nothing.
 */
export class SignedInRequests implements ProductRequests {
  /** The longest time of one request, in ms. */
  static readonly timeLimit = 30_000;
  /** The paths of the API of the AI product start with this text. The page sends its sign-in on these requests. */
  private static readonly apiPath = "/backend-api/";
  /** The headers of the sign-in, other than the `oai-*` headers. */
  private static readonly signInHeaders: readonly string[] = ["authorization", "chatgpt-account-id"];
  /** The start of the name of each header of the AI product that the sign-in has. */
  private static readonly productHeaders = "oai-";
  private static readonly bearer = "Bearer ";
  /** A code of a network error of Chromium, for example `net::ERR_CONNECTION_RESET`. */
  private static readonly errorCode = /net::ERR_[A-Z0-9_]+/;
  /** The error text of the page's own abort. The reader ignores a request that ends with it (plan, rule 11). */
  private static readonly aborted = "net::ERR_ABORTED";
  private static readonly failed = "net::ERR_FAILED";
  private static readonly timedOut = "net::ERR_TIMED_OUT";

  /** The sign-in of the latest request of the page, or undefined before the first one. */
  #signIn: SignIn | undefined;
  private readonly origin: string;
  private readonly paths: ReadonlySet<string>;
  private readonly timeLimit: number;

  /**
   * Starts to listen to the debugger of the page. `session` is the session
   * of the page, for example `webContents.session`. Create the requests
   * before `NetworkTap.attach()`, so that they see the first requests of
   * the page.
   */
  constructor(
    pageDebugger: Debugger,
    private readonly session: Pick<Session, "fetch">,
    options: SignedInRequestsOptions,
  ) {
    this.origin = options.product.origin;
    this.paths = new Set(options.paths);
    this.timeLimit = options.timeLimit ?? SignedInRequests.timeLimit;
    pageDebugger.on("message", (_event, method: string, params: unknown) => this.#keep(method, params));
  }

  /**
   * Sends `GET` to the address with the sign-in of the page, and resolves
   * with the result when the request ends. Sends nothing when the app may
   * not request the address, or when the page has sent no sign-in yet.
   * Never rejects.
   */
  async get(address: string): Promise<ProductResponse> {
    const url = this.allowedAddress(address);
    return url === undefined ? SignedInRequests.notSent("not-allowed") : this.#send(url);
  }

  /** Keeps the sign-in of a request that the page sends to the API of the AI product. */
  #keep(method: string, params: unknown): void {
    if (method !== "Network.requestWillBeSent") return;
    const request = JsonObject.from(params)?.object("request");
    const url = WebAddress.parse(request?.string("url"));
    if (url?.origin !== this.origin || !url.pathname.startsWith(SignedInRequests.apiPath)) return;
    const signIn = SignedInRequests.#signInOf(request?.field("headers"));
    if (signIn !== undefined) this.#signIn = signIn;
  }

  /**
   * Sends the request with the kept sign-in, and reads the body of a
   * success. The time limit includes the body. Sends nothing when the app
   * has no sign-in.
   */
  async #send(url: URL): Promise<ProductResponse> {
    const signIn = this.#signIn;
    if (signIn === undefined) return SignedInRequests.notSent("no-sign-in");
    const timeLimit = new AbortController();
    const timer = setTimeout(() => timeLimit.abort(), this.timeLimit);
    try {
      const response = await this.session.fetch(url.href, {
        method: "GET",
        headers: signIn,
        // The page's cookies, as the page's own request has them.
        credentials: "include",
        // A redirect could take the sign-in to another host.
        redirect: "error",
        signal: timeLimit.signal,
      });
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
   * The sign-in in the headers of a request, with names in lower case, or
   * undefined when the `authorization` header has no Bearer token.
   */
  static #signInOf(headers: unknown): SignIn | undefined {
    if (typeof headers !== "object" || headers === null) return undefined;
    const entries: [string, unknown][] = Object.entries(headers);
    const signIn = new Map<string, string>();
    for (const [name, value] of entries) {
      // Header names are case-insensitive. CDP gives them as the page wrote them.
      const lowerName = name.toLowerCase();
      if (typeof value === "string" && SignedInRequests.isSignInHeader(lowerName)) signIn.set(lowerName, value);
    }
    return signIn.get("authorization")?.startsWith(SignedInRequests.bearer) ? Object.fromEntries(signIn) : undefined;
  }

  private static isSignInHeader(name: string): boolean {
    return SignedInRequests.signInHeaders.includes(name) || name.startsWith(SignedInRequests.productHeaders);
  }

  /**
   * The address as a URL, when the app may request it: on the origin of the
   * AI product, with a path that the app may request, and with no user name,
   * password or fragment. Else undefined.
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
