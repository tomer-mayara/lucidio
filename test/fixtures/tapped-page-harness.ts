import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { TestContext } from "node:test";
import type { ReadBodies } from "../../src/lucidio-app/capture/network-event.ts";
import { VendorWindow } from "../../src/lucidio-app/shell/vendor-window.ts";
import { DebuggerProbe } from "./debugger-probe.ts";
import { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { Poll } from "./poll.ts";
import { RecordingNetworkReader } from "./recording-network-reader.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";
import { ChatPage } from "./test-site/chat-page.ts";
import { ChatSocket } from "./test-site/chat-socket.ts";
import { TestSite } from "./test-site/test-site.ts";

/** What the reader of a tapped page reads, and how the browser acts. */
export interface TappedPageOptions {
  /** Holds `Network.enable` until this promise resolves, as a browser that is slow to enable the domain. */
  readonly holdEnable?: (site: TestSite) => Promise<void>;
  /** The number of first `Network.enable` commands that fail, as when the browser refuses them. */
  readonly failEnable?: number;
  /** The longest wait for each CDP command, in ms. */
  readonly timeLimit?: number;
  /** False when the reader does not read the WebSocket of the page. The default is true. */
  readonly readsSocket?: boolean;
  /** More requests that the reader reads, by method and path, for example "GET /redirect". */
  readonly requests?: readonly string[];
  /**
   * The bodies that the reader reads of a request that it reads, by method
   * and path, for example "GET /backend-api/me". The default is both bodies.
   */
  readonly bodies?: Readonly<Partial<Record<string, ReadBodies>>>;
}

/**
 * A VendorWindow that shows the test site, as in the app. Runs only in
 * Electron. The AI product is the test site at 127.0.0.1, and the same site
 * at localhost is its sign-in host. A subclass reads the traffic of the page,
 * for example with a `NetworkTap`, through a probe on the real debugger of
 * the page. The reader reads the conversation request, the account request,
 * the requests that the test names, and the WebSocket of the page. It reads
 * both bodies of each request, unless the test names other bodies.
 */
export abstract class TappedPageHarness {
  static readonly account = "alex@example.com";

  readonly probe: DebuggerProbe;
  readonly reader: RecordingNetworkReader;
  /** The errors that the capture reported. */
  readonly errors: unknown[] = [];
  /** A page of the test site at the sign-in host. */
  readonly signInPage: URL;
  protected readonly window: VendorWindow;

  protected constructor(
    readonly site: TestSite,
    options: TappedPageOptions,
  ) {
    this.signInPage = site.page("/other");
    this.signInPage.hostname = "localhost";
    this.window = new VendorWindow({
      product: site.url,
      signInHosts: [this.signInPage.host],
      partition: `tapped-page-test-${randomUUID()}`,
      externalLinks: new FakeExternalLinkOpener(),
      presentation: "hidden",
    });
    this.probe = new DebuggerProbe(this.window.webContents.debugger);
    this.reader = new RecordingNetworkReader(
      site.url,
      [`POST ${ChatBackend.conversationPath}`, `GET ${ChatBackend.accountPath}`, ...(options.requests ?? [])],
      options.readsSocket === false ? [] : [ChatSocket.path],
      options.bodies,
    );
  }

  /**
   * Starts a test site for a harness. With `keepReceived`, the site keeps
   * each request that it receives: see `TestSite.takeReceivedRequests()`.
   */
  protected static startSite(keepReceived = false): Promise<TestSite> {
    return TestSite.start({ account: TappedPageHarness.account, keepReceived });
  }

  /**
   * Opens the start page in the order of the app: `VendorWindow.load()`
   * starts the capture on a blank page, and then loads the start page. The
   * window closes when the test ends.
   */
  protected async loadStartPage(t: TestContext, options: TappedPageOptions): Promise<void> {
    t.after(() => this.close());
    if (options.holdEnable !== undefined) this.probe.hold("Network.enable", options.holdEnable(this.site));
    if (options.failEnable !== undefined) this.probe.fail("Network.enable", options.failEnable);
    await this.window.load(() => this.startCapture());
  }

  /** Starts to read the traffic of the page. The page is blank. */
  protected abstract startCapture(): Promise<void>;

  /** Makes the page go to `url`, and waits until the page is there. */
  async navigate(url: URL): Promise<void> {
    const navigated = once(this.window.webContents, "did-navigate");
    await this.runInPage(`location.href = ${JSON.stringify(url.href)}`);
    await navigated;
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

  /** Waits until the page shows this answer. */
  async waitForAnswer(text: string): Promise<void> {
    const script = `document.getElementById(${JSON.stringify(ChatPage.answerId)}).textContent`;
    await Poll.until(`answer "${text}" on the page`, async () => ((await this.runInPage(script)) === text ? true : undefined));
  }

  /** Sends `GET /backend-api/me` from the page, and waits until the page has the response. */
  async requestAccount(): Promise<void> {
    await this.runInPage(`fetch("${ChatBackend.accountPath}").then((response) => response.text())`);
  }

  private async close(): Promise<void> {
    await this.window.close();
    await this.site.close();
  }
}
