import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { TestContext } from "node:test";
import { NetworkTap } from "../../src/lucidio-app/shell/network-tap.ts";
import { VendorWindow } from "../../src/lucidio-app/shell/vendor-window.ts";
import { DebuggerProbe } from "./debugger-probe.ts";
import { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { RecordingNetworkReader } from "./recording-network-reader.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";
import { TestSite } from "./test-site/test-site.ts";

export interface NetworkTapHarnessOptions {
  /** Holds `Network.enable` until this promise resolves, as a browser that is slow to enable the domain. */
  readonly holdEnable?: (site: TestSite) => Promise<void>;
  /** The longest wait for `Network.enable`, in ms. */
  readonly enableTimeLimit?: number;
}

/**
 * A NetworkTap on a VendorWindow that shows the test site. Runs only in
 * Electron. The tap reads the real debugger of the page through a probe. The
 * reader reads the conversation request and the account request.
 */
export class NetworkTapHarness {
  static readonly account = "alex@example.com";

  readonly probe: DebuggerProbe;
  readonly reader: RecordingNetworkReader;
  /** The errors that the tap reported. */
  readonly errors: unknown[] = [];
  private readonly window: VendorWindow;
  private readonly tap: NetworkTap;

  private constructor(
    readonly site: TestSite,
    enableTimeLimit: number | undefined,
  ) {
    this.window = new VendorWindow({
      product: site.url,
      signInHosts: [],
      partition: `network-tap-test-${randomUUID()}`,
      externalLinks: new FakeExternalLinkOpener(),
    });
    this.probe = new DebuggerProbe(this.window.webContents.debugger);
    this.reader = new RecordingNetworkReader(site.url, [
      `POST ${ChatBackend.conversationPath}`,
      `GET ${ChatBackend.accountPath}`,
    ]);
    this.tap = new NetworkTap(this.probe.debugger, this.reader, (error) => this.errors.push(error), enableTimeLimit);
  }

  /**
   * Loads a blank page, attaches the tap, and then loads the start page, as
   * the app does. The window closes when the test ends.
   */
  static async open(t: TestContext, options: NetworkTapHarnessOptions = {}): Promise<NetworkTapHarness> {
    const site = await TestSite.start({ account: NetworkTapHarness.account });
    const harness = new NetworkTapHarness(site, options.enableTimeLimit);
    t.after(() => harness.close());
    if (options.holdEnable !== undefined) harness.probe.hold("Network.enable", options.holdEnable(site));
    await harness.window.loadBlank();
    await harness.tap.attach();
    await harness.window.load();
    return harness;
  }

  /** Runs a script in the page, as if the employee started it. */
  runInPage(script: string): Promise<unknown> {
    return this.window.webContents.executeJavaScript(script, true);
  }

  /** Signs in with the sign-in form of the start page, and waits until the start page is there again. */
  async signIn(): Promise<void> {
    const loaded = once(this.window.webContents, "did-finish-load");
    await this.runInPage(`document.querySelector('form[action="/sign-in"]').submit()`);
    await loaded;
  }

  /** Sends a prompt with the chat of the start page. */
  async sendPrompt(text: string): Promise<void> {
    await this.runInPage(
      `document.querySelector("textarea").value = ${JSON.stringify(text)};` +
        `document.querySelector("#composer").requestSubmit();`,
    );
  }

  private async close(): Promise<void> {
    await this.window.close();
    await this.site.close();
  }
}
