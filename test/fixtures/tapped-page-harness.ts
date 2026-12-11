import type { TestContext } from "node:test";
import type { ReadBodies } from "../../src/lucidio-app/capture/network-event.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { DebuggerProbe } from "./debugger-probe.ts";
import { ProductWindow } from "./product-window.ts";
import { RecordingNetworkReader } from "./recording-network-reader.ts";
import { TestSitePage } from "./test-site-page.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";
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
 * A window of the app with a page that shows the test site, as in the app:
 * see `ProductWindow`. Runs only in Electron. The AI product is the test site
 * at 127.0.0.1, and the same site at localhost is its sign-in host. A
 * subclass reads the traffic of the page, for example with a `NetworkTap`,
 * through a probe on the real debugger of the page. The reader reads the
 * conversation request, the account request, the requests that the test
 * names, and the WebSocket of the page. It reads both bodies of each
 * request, unless the test names other bodies.
 */
export abstract class TappedPageHarness {
  static readonly account = "alex@example.com";

  readonly probe: DebuggerProbe;
  readonly reader: RecordingNetworkReader;
  /** The errors that the capture reported. */
  readonly errors: unknown[] = [];
  /** A page of the test site at the sign-in host. */
  readonly signInPage: URL;
  /** The page of the test site. */
  protected readonly page: ProductView;
  private readonly window: ProductWindow;
  private readonly sitePage: TestSitePage;

  protected constructor(
    readonly site: TestSite,
    options: TappedPageOptions,
  ) {
    this.signInPage = site.page("/other");
    this.signInPage.hostname = "localhost";
    this.window = new ProductWindow(ProductWindow.newStorage(site.url), { signInHosts: [this.signInPage.host] });
    this.page = this.window.page;
    this.sitePage = new TestSitePage(this.page.webContents);
    this.probe = new DebuggerProbe(this.page.webContents.debugger);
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
   * Opens the start page in the order of the app: `ProductView.load()`
   * starts the capture on a blank page, and then loads the start page. The
   * window closes when the test ends.
   */
  protected async loadStartPage(t: TestContext, options: TappedPageOptions): Promise<void> {
    t.after(() => this.close());
    if (options.holdEnable !== undefined) this.probe.hold("Network.enable", options.holdEnable(this.site));
    if (options.failEnable !== undefined) this.probe.fail("Network.enable", options.failEnable);
    await this.page.load(() => this.startCapture());
  }

  /** Starts to read the traffic of the page. The page is blank. */
  protected abstract startCapture(): Promise<void>;

  /** Makes the page go to `url`, and waits until the page is there. */
  navigate(url: URL): Promise<void> {
    return this.sitePage.navigate(url);
  }

  /** Runs a script in the page, as if the employee started it. */
  runInPage(script: string): Promise<unknown> {
    return this.sitePage.runInPage(script);
  }

  /** Signs in with the sign-in form of the start page, and waits until the start page is there again. */
  signIn(): Promise<void> {
    return this.sitePage.signIn();
  }

  /** Sends a prompt with the chat of the start page. */
  sendPrompt(text: string): Promise<void> {
    return this.sitePage.sendPrompt(text);
  }

  /** Waits until the page shows this answer. */
  waitForAnswer(text: string): Promise<void> {
    return this.sitePage.waitForAnswer(text);
  }

  /** Sends `GET /backend-api/me` from the page, and waits until the page has the response. */
  async requestAccount(): Promise<void> {
    await this.runInPage(`fetch("${ChatBackend.accountPath}").then((response) => response.text())`);
  }

  /** Closes the window, as the employee does. Resolves when the page is gone. */
  async closeWindow(): Promise<void> {
    await this.window.close();
  }

  private async close(): Promise<void> {
    await this.closeWindow();
    await this.site.close();
  }
}
