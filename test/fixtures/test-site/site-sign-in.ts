import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * The sign-in of a test site. The start page shows the sign-in state. When
 * the employee is signed out, the start page also has a sign-in button. The
 * sign-in sets a cookie with an expiry, as the sign-in of ChatGPT does. The
 * browser keeps such a cookie after a restart, but not a cookie with no
 * expiry.
 *
 * Each test site uses this sign-in, with the same cookie. The sites are all
 * on 127.0.0.1, and a cookie does not depend on the port. Thus only the
 * storage partition of each AI product keeps the sign-in of one product from
 * the page of another product.
 */
export class SiteSignIn {
  /** The name of the sign-in button on the start page. */
  static readonly button = "Sign in";
  /** The status text on the start page when the employee is signed in. */
  static readonly signedInText = "Signed in";
  /** The status text on the start page when the employee is signed out. */
  static readonly signedOutText = "Signed out";
  /** The path of the sign-in form. */
  private static readonly path = "/sign-in";
  /** The name of the sign-in cookie. */
  private static readonly cookieName = "test-session";
  /** The sign-in cookie, as the browser sends it back. */
  private static readonly cookie = `${SiteSignIn.cookieName}=signed-in`;
  /** The sign-in cookie expires after 30 days. */
  private static readonly seconds = 30 * 24 * 60 * 60;
  /** The value of the `set-cookie` header of a sign-out: the browser removes the sign-in cookie. */
  static readonly signOutCookie = `${SiteSignIn.cookieName}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`;

  /**
   * Answers a request to the sign-in path: sets the sign-in cookie, and
   * sends the employee back to the start page. Returns false for another
   * path.
   */
  static handle(response: ServerResponse, pathname: string): boolean {
    if (pathname !== SiteSignIn.path) return false;
    response
      .writeHead(303, {
        location: "/",
        "set-cookie": `${SiteSignIn.cookie}; Max-Age=${SiteSignIn.seconds}; Path=/; HttpOnly; SameSite=Lax`,
      })
      .end();
    return true;
  }

  /** True when the request has the sign-in cookie. */
  static signedIn(request: IncomingMessage): boolean {
    return request.headers.cookie?.split("; ").includes(SiteSignIn.cookie) === true;
  }

  /** The HTML of the sign-in state on the start page: the status, and the sign-in form when the employee is signed out. */
  static state(request: IncomingMessage): string {
    return SiteSignIn.signedIn(request)
      ? `<p role="status">${SiteSignIn.signedInText}</p>`
      : `<p role="status">${SiteSignIn.signedOutText}</p>` + `<form method="post" action="${SiteSignIn.path}"><button>${SiteSignIn.button}</button></form>`;
  }
}
