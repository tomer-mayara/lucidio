import { randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * The sign-in of the page of the test AI product, as on chatgpt.com. When the
 * page opens, it gets its access token from `GET /api/auth/session`. Then it
 * sends `authorization: Bearer <token>` on each of its requests to
 * `/backend-api/`. The app never reads `/api/auth/session` (plan, rule 2).
 *
 * The token is fake. It is random and new for each test site. It has the
 * form of a JWT: three parts in base64url, and the first two parts are JSON.
 * Thus it starts with `eyJ`, as the token of ChatGPT does, and a search of the
 * event log for the token, for `eyJ` or for `Bearer` finds a token that
 * the app wrote. The site gives the token also when the employee did not sign
 * in, so that a scenario needs no sign-in step.
 */
export class PageSession {
  static readonly path = "/api/auth/session";
  /** The first part of each token: the header of a JWT, `{"alg":"HS256","typ":"JWT"}`, in base64url. */
  private static readonly tokenStart = PageSession.base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  /** The time that a token stays valid, in seconds. */
  private static readonly tokenSeconds = 60 * 60;

  /** The access token of the page. */
  readonly accessToken = PageSession.newAccessToken();

  /** Answers `GET /api/auth/session` with the access token. Returns false for another request. */
  handle(request: IncomingMessage, response: ServerResponse, url: URL): boolean {
    if (request.method !== "GET" || url.pathname !== PageSession.path) return false;
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ accessToken: this.accessToken }));
    return true;
  }

  /** True when the request has the access token of the page in its `authorization` header. */
  signsIn(request: IncomingMessage): boolean {
    return request.headers.authorization === `Bearer ${this.accessToken}`;
  }

  /** A new token in the form of a JWT. Its claims name the test user, and its signature is random bytes. */
  private static newAccessToken(): string {
    const issuedAt = Math.floor(Date.now() / 1000);
    const claims = { sub: "user-TEST00000000000000000001", jti: randomUUID(), iat: issuedAt, exp: issuedAt + PageSession.tokenSeconds };
    return [PageSession.tokenStart, PageSession.base64url(JSON.stringify(claims)), randomBytes(32).toString("base64url")].join(".");
  }

  private static base64url(text: string): string {
    return Buffer.from(text, "utf8").toString("base64url");
  }
}
