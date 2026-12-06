import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { TestContext } from "node:test";
import type { NativeImage } from "electron";
import { VendorWindow, type WindowPresentation } from "../../src/lucidio-app/shell/vendor-window.ts";
import { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { TestSite } from "./test-site/test-site.ts";

export interface VendorWindowHarnessOptions {
  /** The app icon for the window on Linux and Windows. */
  readonly icon?: NativeImage;
  /** How the window appears on screen. The default is `"hidden"`. */
  readonly presentation?: WindowPresentation;
}

/**
 * A VendorWindow that shows the test site, with a fake default browser. Runs
 * only in Electron. The AI product is the test site at 127.0.0.1, and the
 * same site at localhost is its sign-in host.
 */
export class VendorWindowHarness {
  readonly opener = new FakeExternalLinkOpener();
  /** The development messages of the window. */
  readonly messages: string[] = [];
  readonly window: VendorWindow;
  /** A page of the test site at the sign-in host. */
  readonly signInPage: URL;

  private constructor(
    readonly site: TestSite,
    options: VendorWindowHarnessOptions,
  ) {
    this.signInPage = site.page("/other");
    this.signInPage.hostname = "localhost";
    this.window = new VendorWindow({
      product: site.url,
      signInHosts: [this.signInPage.host],
      partition: `vendor-window-test-${randomUUID()}`,
      externalLinks: this.opener,
      icon: options.icon,
      presentation: options.presentation ?? "hidden",
      log: (message) => this.messages.push(message),
    });
  }

  /** Opens the window on the start page. The window closes when the test ends. */
  static async open(t: TestContext, options: VendorWindowHarnessOptions = {}): Promise<VendorWindowHarness> {
    const harness = new VendorWindowHarness(await TestSite.start(), options);
    t.after(() => harness.close());
    await harness.window.load();
    return harness;
  }

  /** Runs a script in the page, as if the employee started it. */
  runInPage(script: string): Promise<unknown> {
    return this.window.webContents.executeJavaScript(script, true);
  }

  /** The state that the page gets when it queries a permission. */
  permissionState(name: string): Promise<unknown> {
    return this.runInPage(`navigator.permissions.query({ name: ${JSON.stringify(name)} }).then((status) => status.state)`);
  }

  /** Makes the page go to `url`, and waits until the page is there. */
  async navigate(url: URL): Promise<void> {
    const navigated = once(this.window.webContents, "did-navigate");
    await this.startNavigation(url);
    await navigated;
  }

  /** Makes the page go to `url`, and does not wait. */
  async startNavigation(url: URL): Promise<void> {
    await this.runInPage(`location.href = ${JSON.stringify(url.href)}`);
  }

  currentUrl(): string {
    return this.window.webContents.getURL();
  }

  /**
   * Makes the page stop its load of the start page at each of the first
   * `loads` requests for the start page, before the request goes out. Then
   * the page stays on the page that it showed, with no error page. Gives the
   * number of requests for the start page so far. Ends when the test ends.
   */
  stopStartPageLoads(t: TestContext, loads = Number.POSITIVE_INFINITY): () => number {
    return this.onStartPageRequest(t, (count) => {
      if (count <= loads) this.window.webContents.stop();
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
    const { webRequest } = this.window.webContents.session;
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
