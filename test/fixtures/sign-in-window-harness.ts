import type { TestContext } from "node:test";
import type { BrowserWindow } from "electron";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { ProductViewHarness } from "./product-view-harness.ts";
import { SignInHost, type SignInHostOptions } from "./sign-in-host.ts";
import type { TestSite } from "./test-site/test-site.ts";

/**
 * The page of a test product whose sign-in page is on a sign-in host
 * (plan of more AI products, rule 13, ticket T26). The test site at
 * 127.0.0.1 is the AI product, and keeps each request that it receives. A
 * `SignInHost` at 127.0.0.1, on another port, is its one sign-in host. The
 * page is in a hidden window of the app, and its sign-in windows are hidden
 * too. The default browser is a fake. Runs only in Electron. The host, the
 * window, the site and each sign-in window close when the test ends.
 */
export class SignInWindowHarness {
  /** Each sign-in window that the page opened in the test. */
  private readonly signInWindows: BrowserWindow[] = [];

  private constructor(
    /** The page of the test product. */
    private readonly product: ProductViewHarness,
    readonly host: SignInHost,
  ) {}

  /** Opens the page on the start page of the test site. */
  static async open(t: TestContext, options: SignInHostOptions = {}): Promise<SignInWindowHarness> {
    const host = await SignInHost.start(options);
    t.after(() => host.close());
    const harness = new SignInWindowHarness(await ProductViewHarness.open(t, { signInHost: host.url.host, site: { keepReceived: true } }), host);
    t.after(() => harness.closeSignInWindows());
    return harness;
  }

  /** The page of the test product. */
  get page(): ProductView {
    return this.product.page;
  }

  /** The test site: the AI product. */
  get site(): TestSite {
    return this.product.site;
  }

  /** The fake default browser. */
  get opener(): FakeExternalLinkOpener {
    return this.product.opener;
  }

  /** The development messages of the page and of its sign-in windows. */
  get messages(): readonly string[] {
    return this.product.messages;
  }

  /**
   * Makes the page ask for a new window with the sign-in page, as its
   * sign-in button does. When the window gives the result of the sign-in,
   * the page loads again. Gives the window when it shows the sign-in page.
   */
  async openSignInWindow(name?: string): Promise<BrowserWindow> {
    const window = await SignInHost.openWindowFrom(this.page.webContents, this.host.signInPage, name);
    this.signInWindows.push(window);
    return window;
  }

  /** The sign-in state that the start page shows: "Signed in" or "Signed out". */
  signInState(): Promise<unknown> {
    return this.product.runInPage(`document.querySelector('[role="status"]')?.textContent`);
  }

  /** The state that the page gets when it queries a permission. */
  permissionState(name: string): Promise<unknown> {
    return this.product.permissionState(name);
  }

  /** Closes each sign-in window that is still open, also after a test that failed. */
  private closeSignInWindows(): void {
    for (const window of this.signInWindows) if (!window.isDestroyed()) window.destroy();
  }
}
