import type { TestContext } from "node:test";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
import { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { ProductWindow } from "./product-window.ts";
import { TestSitePage } from "./test-site-page.ts";
import { TestSite, type TestSiteOptions } from "./test-site/test-site.ts";

export interface ProductViewHarnessOptions {
  /** True when the product gives its sign-in host in capital letters. The default is false. */
  readonly capitalSignInHost?: boolean;
  /** The one sign-in host of the product. The default is the host of the test site at localhost. */
  readonly signInHost?: string;
  /** The options of the test site. */
  readonly site?: TestSiteOptions;
  /** How the window of the page and its sign-in windows appear on screen. The default is `"hidden"`. */
  readonly presentation?: Exclude<WindowPresentation, "normal">;
}

/**
 * The page of a product that shows the test site, by default in a hidden
 * window of the app, with a fake default browser. Runs only in Electron. The AI product is
 * the test site at 127.0.0.1, and by default the same site at localhost is
 * its sign-in host. With `capitalSignInHost`, the product gives its sign-in
 * host in capital letters.
 */
export class ProductViewHarness {
  readonly opener = new FakeExternalLinkOpener();
  /** The development messages of the page. */
  readonly messages: string[] = [];
  readonly page: ProductView;
  /** A page of the test site at localhost: a page of the sign-in host, when the options give no other sign-in host. */
  readonly signInPage: URL;
  private readonly window: ProductWindow;
  private readonly sitePage: TestSitePage;

  private constructor(
    readonly site: TestSite,
    { capitalSignInHost = false, signInHost: givenHost, presentation }: ProductViewHarnessOptions,
  ) {
    this.signInPage = site.page("/other");
    this.signInPage.hostname = "localhost";
    const signInHost = givenHost ?? this.signInPage.host;
    this.window = new ProductWindow(ProductWindow.newStorage(site.url), {
      signInHosts: [capitalSignInHost ? signInHost.toUpperCase() : signInHost],
      externalLinks: this.opener,
      log: (message) => this.messages.push(message),
      presentation,
    });
    this.page = this.window.page;
    this.sitePage = new TestSitePage(this.page.webContents);
  }

  /** Opens the page on the start page. The window closes when the test ends. */
  static async open(t: TestContext, options: ProductViewHarnessOptions = {}): Promise<ProductViewHarness> {
    const harness = new ProductViewHarness(await TestSite.start(options.site), options);
    t.after(() => harness.close());
    await harness.page.load();
    return harness;
  }

  /** Runs a script in the page, as if the employee started it. */
  runInPage(script: string): Promise<unknown> {
    return this.sitePage.runInPage(script);
  }

  /** The state that the page gets when it queries a permission. */
  permissionState(name: string): Promise<unknown> {
    return this.sitePage.permissionState(name);
  }

  /** Makes the page go to `url`, and waits until the page is there. */
  navigate(url: URL): Promise<void> {
    return this.sitePage.navigate(url);
  }

  /** Makes the page go to `url`, and does not wait. */
  startNavigation(url: URL): Promise<void> {
    return this.sitePage.startNavigation(url);
  }

  currentUrl(): string {
    return this.page.webContents.getURL();
  }

  /**
   * Makes the page stop its load of the start page at each of the first
   * `loads` requests for the start page, before the request goes out. Then
   * the page stays on the page that it showed, with no error page. Gives the
   * number of requests for the start page so far. Ends when the test ends.
   */
  stopStartPageLoads(t: TestContext, loads = Number.POSITIVE_INFINITY): () => number {
    return this.onStartPageRequest(t, (count) => {
      if (count <= loads) this.page.webContents.stop();
      return false;
    });
  }

  /**
   * Blocks each request for the start page, as a browser extension can. Then
   * the page shows an error page. Gives the number of requests for the start
   * page so far. Ends when the test ends.
   */
  blockStartPage(t: TestContext): () => number {
    return this.onStartPageRequest(t, () => true);
  }

  /**
   * Calls `cancel` at each request of the page for the start page, with the
   * number of these requests so far. The request is cancelled when `cancel`
   * gives true.
   */
  private onStartPageRequest(t: TestContext, cancel: (count: number) => boolean): () => number {
    // The page is closed when the hook below runs, but its session stays.
    const { webRequest } = this.page.webContents.session;
    let count = 0;
    webRequest.onBeforeRequest((details, callback) => {
      const startPage = details.resourceType === "mainFrame" && details.url === this.site.url.href;
      if (startPage) count += 1;
      callback({ cancel: startPage && cancel(count) });
    });
    t.after(() => webRequest.onBeforeRequest(null));
    return () => count;
  }

  private async close(): Promise<void> {
    await this.window.close();
    await this.site.close();
  }
}
