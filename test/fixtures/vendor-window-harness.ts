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

  private async close(): Promise<void> {
    await this.window.close();
    await this.site.close();
  }
}
