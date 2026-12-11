import { once } from "node:events";
import type { TestContext } from "node:test";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";
import type { ProductRequests } from "../../src/lucidio-app/capture/product-request.ts";
import { type AppQuit, CaptureSession } from "../../src/lucidio-app/shell/capture-session.ts";
import { NetworkTap } from "../../src/lucidio-app/shell/network-tap.ts";
import { SignedInRequests } from "../../src/lucidio-app/shell/signed-in-requests.ts";
import { Poll } from "./poll.ts";
import type { RecordingNetworkReader } from "./recording-network-reader.ts";
import { TappedPageHarness, type TappedPageOptions } from "./tapped-page-harness.ts";
import type { TestSite } from "./test-site/test-site.ts";

/** The event that a listener of `before-quit` gets. */
type QuitEvent = Parameters<Parameters<AppQuit["on"]>[1]>[0];

/**
 * The Electron app of a test, at quit. The real app cannot quit in a test,
 * because the tests run in its main process. `quit()` gives `before-quit` to
 * each listener, as Electron does. The app ends when no listener holds the
 * quit.
 */
export class FakeApp implements AppQuit {
  /** The number of quits that a listener held. */
  held = 0;
  /** True when a quit went through. */
  ended = false;
  private readonly listeners: ((event: QuitEvent) => void)[] = [];

  on(_event: "before-quit", listener: (event: QuitEvent) => void): this {
    this.listeners.push(listener);
    return this;
  }

  quit(): void {
    let held = false;
    for (const listener of this.listeners) {
      listener({
        preventDefault: () => {
          held = true;
        },
      });
    }
    if (held) this.held += 1;
    else this.ended = true;
  }

  /** Waits until a quit went through. */
  async waitForEnd(): Promise<void> {
    await Poll.until("end of the app", () => (this.ended ? true : undefined));
  }
}

/** The event log of a test. It keeps when it closed. */
class FakeEventLog {
  /** The number of calls of `close()`. */
  closes = 0;
  /** The stops that the reader had when the log closed. Undefined while the log is open. */
  stopsAtClose: number | undefined;

  constructor(private readonly reader: RecordingNetworkReader) {}

  close(): Promise<void> {
    this.closes += 1;
    this.stopsAtClose ??= this.reader.stops.length;
    return Promise.resolve();
  }
}

export interface CaptureSessionHarnessOptions extends TappedPageOptions {
  /** The waits before the second and the third try, in ms. The default is the default of the app. */
  readonly waits?: readonly number[];
  /** True when the test site keeps each request that it receives: see `TestSite.takeReceivedRequests()`. The default is false. */
  readonly keepReceived?: boolean;
}

/**
 * A `CaptureSession` on a VendorWindow that shows the test site, as in the
 * app: see `TappedPageHarness`. The session uses a `NetworkTap` on the
 * probe, a fake event log, and a fake app at quit. `SignedInRequests` listens
 * to the same debugger, as in the app, and may request the turns of a
 * subagent.
 */
export class CaptureSessionHarness extends TappedPageHarness {
  readonly session: CaptureSession;
  readonly requests: ProductRequests;
  readonly app = new FakeApp();
  readonly log: FakeEventLog;
  /** The messages of the console errors of the session, in their order. */
  readonly consoleErrors: string[] = [];
  /** The addresses of the main frame of the page, at each navigation, in their order. */
  private readonly navigations: string[] = [];
  /** What the page did, in its order, to tell why a test failed: each navigation, failed load and end of the process, and each console error with its error. */
  private readonly history: string[] = [];

  private constructor(site: TestSite, options: CaptureSessionHarnessOptions) {
    super(site, options);
    const contents = this.window.webContents;
    // As in the app, the requests listen to the debugger before the tap.
    this.requests = SignedInRequests.forPage(contents.debugger, contents.session, { product: site.url, ownRequests: new ChatGptProduct().ownRequests });
    const tap = new NetworkTap(this.probe.debugger, this.reader, (error) => this.errors.push(error), options.timeLimit);
    this.log = new FakeEventLog(this.reader);
    this.session = new CaptureSession(
      this.window,
      tap,
      this.log,
      (message, error) => {
        this.consoleErrors.push(message);
        this.history.push(error === undefined ? `console error: ${message}` : `console error: ${message} ${String(error)}`);
      },
      options.waits,
    );
    this.session.holdQuit(this.app);
    contents.on("did-navigate", (_event, url) => {
      this.navigations.push(url);
      this.history.push(`did-navigate ${url}`);
    });
    contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
      if (isMainFrame) this.history.push(`did-fail-load ${url} ${code} ${description}`);
    });
    contents.on("render-process-gone", (_event, details) => this.history.push(`render-process-gone ${details.reason} ${details.exitCode}`));
  }

  /** Opens the start page. `VendorWindow.load()` starts the session on a blank page, as in the app. */
  static async open(t: TestContext, options: CaptureSessionHarnessOptions = {}): Promise<CaptureSessionHarness> {
    const harness = new CaptureSessionHarness(await TappedPageHarness.startSite(options.keepReceived), options);
    await harness.loadStartPage(t, options);
    return harness;
  }

  /** The title of the page. */
  get title(): string {
    return this.window.webContents.getTitle();
  }

  /** True when the page can go back in its history. */
  get canGoBack(): boolean {
    return this.window.webContents.navigationHistory.canGoBack();
  }

  /**
   * Makes the process of the page crash: the main process kills it, as the
   * system can do when it has no memory. Resolves with the address that the
   * page loads after the empty page, when it has loaded. When no page loads,
   * rejects with what the page did after the crash. When the page has no
   * process, rejects and kills nothing.
   *
   * Do not use `forcefullyCrashRenderer()`. On Linux, it makes the process
   * crash itself, and on the Linux runners of CI that process did not end in
   * 10 seconds (6 December 2026). A killed process ends at once on each system.
   */
  async crashPage(): Promise<string> {
    const start = this.navigations.length;
    const historyStart = this.history.length;
    const contents = this.window.webContents;
    const pid = contents.getOSProcessId();
    // On POSIX, the process ID 0 kills the process group, thus also the test runner. The ID -1 kills all processes of the user.
    if (pid <= 0) throw new Error(`The page has no process: its process ID is ${pid}.`);
    process.kill(pid, "SIGKILL");
    try {
      return await Poll.until("page after the crash", () => {
        const after = this.navigations.slice(start);
        const blank = after.indexOf("about:blank");
        const page = blank === -1 ? undefined : after[blank + 1];
        return page !== undefined && !contents.isLoading() ? page : undefined;
      });
    } catch (error) {
      const state = `crashed ${contents.isCrashed()}, loading ${contents.isLoading()}, address ${contents.getURL()}`;
      const stops = this.reader.stops.map(({ cause }) => cause).join(", ");
      const events = this.history.slice(historyStart).join("; ");
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${message} Page: ${state}. Stops: [${stops}]. After the crash: [${events}]. Errors: [${this.errors.map(String).join("; ")}].`);
    }
  }

  /** Loads the page again, as the employee does, and waits until it has loaded. */
  async reload(): Promise<void> {
    const loaded = once(this.window.webContents, "did-finish-load");
    await this.runInPage("location.reload()");
    await loaded;
  }

  /** Detaches the debugger of the page, as another tool can do. */
  detachDebugger(): void {
    this.window.webContents.debugger.detach();
  }

  /** Waits until the page has sent `Network.enable` `count` times, and each has its result or its error. */
  async waitForEnables(count: number): Promise<void> {
    await this.probe.waitForCommands("Network.enable", count);
  }

  /** The number of `Network.enable` commands that the page sent, also the commands that the probe holds. */
  get sentEnables(): number {
    return this.probe.commands.filter(({ method }) => method === "Network.enable").length;
  }

  /** Waits until the page has sent `Network.enable` `count` times, also when the probe holds some of these commands. */
  async waitForSentEnables(count: number): Promise<void> {
    await Poll.until(`${count} sent Network.enable commands`, () => (this.sentEnables >= count ? true : undefined));
  }

  /** Closes the window, as the employee does. Resolves when the page is gone. */
  async closeWindow(): Promise<void> {
    await this.window.close();
  }

  protected startCapture(): Promise<void> {
    return this.session.start();
  }
}
