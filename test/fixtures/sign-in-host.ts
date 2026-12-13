import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { BrowserWindow, WebContents } from "electron";
import { Poll } from "./poll.ts";
import { LocalServer } from "./test-site/local-server.ts";
import { SitePage } from "./test-site/site-page.ts";
import { SiteSignIn } from "./test-site/site-sign-in.ts";
import { TestSite } from "./test-site/test-site.ts";

export interface SignInHostOptions {
  /**
   * True when the sign-in page has a `beforeunload` listener that asks the
   * browser to stay on the page. The default is false.
   */
  readonly stayOnUnload?: boolean;
}

/** How a page asks for a new window: the arguments of `window.open`. */
export interface NewWindowOptions {
  /** The name of the new window. The default is "sign-in". */
  readonly name?: string;
  /** The features of the new window. The default is a popup of 480 by 640 pixels, as the Google sign-in asks for. */
  readonly features?: string;
}

/**
 * A local server that acts as a sign-in host of a test product, as
 * `accounts.google.com` is a sign-in host of Claude (plan of more AI
 * products, rule 13, ticket T26). A test site cannot act as a host of
 * Google. The server listens on 127.0.0.1, on a free port.
 *
 * The page of the product opens the sign-in page in a new window, as the
 * Google sign-in of Claude does. The sign-in page has the sign-in form of
 * `SiteSignIn`. The sign-in sets the sign-in cookie of `SiteSignIn`, and
 * then the result page gives the result to the page that opened the window,
 * with a message, and closes its window.
 *
 * The test products are on 127.0.0.1 too, on other ports. A cookie does not
 * depend on the port. Thus a test site shows the sign-in that this host set,
 * when its page uses the same storage as the sign-in window.
 */
export class SignInHost {
  /** The title of the sign-in page. */
  static readonly signInPageTitle = "Sign-in page of the test sign-in host";
  /** The message that the result page sends to the page that opened its window. */
  static readonly result = "signed-in";

  private constructor(
    private readonly server: Server,
    /** The address of the server, for example `http://127.0.0.1:53211/`. */
    readonly url: URL,
    private readonly options: SignInHostOptions,
  ) {
    server.on("request", (request: IncomingMessage, response: ServerResponse) => this.respond(request, response));
  }

  /** Starts a server. Close it when the test ends. */
  static async start(options: SignInHostOptions = {}): Promise<SignInHost> {
    const server = createServer();
    return new SignInHost(server, await LocalServer.listen(server), options);
  }

  /**
   * The address of the sign-in page. The query acts as the query of a real
   * sign-in page, which can have a code: no message of the app may show it.
   */
  get signInPage(): URL {
    const url = new URL("/", this.url);
    url.searchParams.set("client", "test-client-id");
    return url;
  }

  /** The address of a page of this host that sends a redirect, HTTP 302, to `to`. */
  redirectTo(to: URL): URL {
    const url = new URL(TestSite.redirectPath, this.url);
    url.searchParams.set("to", to.href);
    return url;
  }

  /**
   * Makes `page` ask for a new window with `address`, as the sign-in button
   * of a page does. When the window sends the result of the sign-in, the
   * page loads again: then it shows the sign-in. Gives the Electron window
   * as soon as Electron makes it, before it loads `address`. Rejects when
   * the app refuses the window.
   */
  static async startWindowFrom(page: WebContents, address: URL, { name = "sign-in", features = "popup,width=480,height=640" }: NewWindowOptions = {}): Promise<BrowserWindow> {
    const created = once(page, "did-create-window") as Promise<[BrowserWindow]>;
    const script =
      `{ const signIn = window.open(${JSON.stringify(address.href)}, ${JSON.stringify(name)}, ${JSON.stringify(features)});` +
      ` window.addEventListener("message", (event) => { if (event.source === signIn && event.data === ${JSON.stringify(SignInHost.result)}) location.reload(); });` +
      ` signIn !== null; }`;
    if ((await page.executeJavaScript(script, true)) !== true) throw new Error(`The app refused a new window for ${address.href}.`);
    const [window] = await created;
    return window;
  }

  /** As `startWindowFrom()`, but gives the Electron window when it has loaded `address`. */
  static async openWindowFrom(page: WebContents, address: URL, options?: NewWindowOptions): Promise<BrowserWindow> {
    const window = await SignInHost.startWindowFrom(page, address, options);
    await Poll.until("sign-in page in the new window", () => (SignInHost.shows(window.webContents, address) ? true : undefined));
    return window;
  }

  /** True when `contents` has loaded `address`, and loads nothing else. */
  static shows(contents: WebContents, address: URL): boolean {
    return !contents.isDestroyed() && !contents.isLoading() && contents.getURL() === address.href;
  }

  close(): Promise<void> {
    return LocalServer.close(this.server);
  }

  /** Answers a request: the sign-in, a redirect, or the start page of the host. */
  private respond(request: IncomingMessage, response: ServerResponse): void {
    const url = SitePage.urlOf(request);
    if (SiteSignIn.handle(response, url.pathname)) return;
    if (url.pathname === TestSite.redirectPath) {
      TestSite.redirect(response, url.searchParams.get("to"));
      return;
    }
    if (url.pathname !== "/") {
      SitePage.notFound(response);
      return;
    }
    if (SiteSignIn.signedIn(request)) {
      SitePage.send(response, "Signed in", "Signed in", `<script>window.opener.postMessage(${JSON.stringify(SignInHost.result)}, "*"); window.close();</script>`);
      return;
    }
    const stay = this.options.stayOnUnload === true ? `<script>addEventListener("beforeunload", (event) => event.preventDefault());</script>` : "";
    SitePage.send(response, SignInHost.signInPageTitle, SignInHost.signInPageTitle, SiteSignIn.state(request) + stay);
  }
}
