import { randomBytes, randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import type { Session } from "electron";

/**
 * Takes the place of the session of the page for the app's own requests,
 * for example as `SignedInRequestsHarnessOptions.session`, or as the session
 * of a `FakeNetworkPage` in Node and Bun. It sends nothing. It
 * records the headers of each call of `fetch`, and a call ends only when the
 * test ends it. Thus the test controls the order in which the requests end.
 */
export class HeldFetches {
  /** The headers of each call, with names in lower case, in the order of the calls. */
  private readonly calls: IncomingHttpHeaders[] = [];
  private readonly results: PromiseWithResolvers<Response>[] = [];

  /** The session of the page, for the harness. */
  readonly session: Pick<Session, "fetch"> = {
    fetch: (_address, init) => {
      this.calls.push(Object.fromEntries(new Headers(init?.headers)));
      const result = Promise.withResolvers<Response>();
      this.results.push(result);
      return result.promise;
    },
  };

  /** The number of calls of `fetch`: the requests that went. */
  get count(): number {
    return this.calls.length;
  }

  /** The name in `signIns` of the sign-in of each call, or `none`, in the order of the calls. */
  signIns(signIns: Readonly<Record<string, FakeSignIn>>): string[] {
    return this.calls.map((headers) => FakeSignIn.nameIn(signIns, headers));
  }

  /** The call with this index, from 0, ends with HTTP 200 and this body. */
  answer(index: number, body: string): void {
    this.result(index).resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
  }

  /** The call with this index, from 0, ends with this HTTP status and no body, as when the AI product refuses the sign-in with 401 or 403. */
  refuse(index: number, status: number): void {
    this.result(index).resolve(new Response(null, { status }));
  }

  /** The call with this index, from 0, fails, as when the connection fails. */
  fail(index: number): void {
    this.result(index).reject(new TypeError("net::ERR_CONNECTION_RESET"));
  }

  private result(index: number): PromiseWithResolvers<Response> {
    const result = this.results[index];
    if (result === undefined) throw new Error(`The app sent no request with the index ${index}.`);
    return result;
  }
}

/** The names of the headers of a fake sign-in, as the page writes them. */
interface SignInHeaderNames {
  /** The header with the Bearer token. */
  readonly token: string;
  readonly account: string;
  readonly device: string;
}

/** A new fake sign-in of the page, for one test. The token has the form of a JWT, as the token of ChatGPT. */
export class FakeSignIn {
  /** The names of the sign-in headers of ChatGPT. */
  private static readonly chatGptHeaders: SignInHeaderNames = { token: "Authorization", account: "ChatGPT-Account-Id", device: "OAI-Device-Id" };

  readonly token = FakeSignIn.jwt();
  readonly deviceId = randomUUID();
  readonly accountId = randomUUID();

  /** The names of the headers. The default is the names of ChatGPT. */
  constructor(private readonly names: SignInHeaderNames = FakeSignIn.chatGptHeaders) {}

  /** The sign-in headers of a request of the page. The names are not in lower case, so that the test checks this case. */
  headers(): Record<string, string> {
    return { [this.names.token]: `Bearer ${this.token}`, [this.names.device]: this.deviceId, [this.names.account]: this.accountId };
  }

  /** The names of the headers, in lower case, sorted. */
  headerNames(): string[] {
    return Object.values(this.names)
      .map((name) => name.toLowerCase())
      .toSorted();
  }

  /** The name in `signIns` of the sign-in that the headers have, or `none`. Thus a failed check shows names, and no header value. */
  static nameIn(signIns: Readonly<Record<string, FakeSignIn>>, headers: IncomingHttpHeaders): string {
    return Object.entries(signIns).find(([, signIn]) => signIn.isIn(headers))?.[0] ?? "none";
  }

  /** Whether the headers that a server received have this sign-in: its token, its device ID and its account ID. */
  isIn(headers: IncomingHttpHeaders): boolean {
    return (
      headers[this.names.token.toLowerCase()] === `Bearer ${this.token}` &&
      headers[this.names.device.toLowerCase()] === this.deviceId &&
      headers[this.names.account.toLowerCase()] === this.accountId
    );
  }

  private static jwt(): string {
    const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
    return [part({ alg: "RS256", typ: "JWT" }), part({ sub: randomUUID() }), randomBytes(32).toString("base64url")].join(".");
  }
}
