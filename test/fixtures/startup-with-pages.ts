import type { TestContext } from "node:test";
import { WebContentsView, type BaseWindow, type WebContents } from "electron";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import { AppCapture, type CaptureOutput, type PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import { AppWindow, type WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { type PageReaders, ProductSession } from "../../src/lucidio-app/shell/product-session.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { ProductPages } from "../../src/lucidio-app/shell/window-pages.ts";
import { DebuggerProbe } from "./debugger-probe.ts";
import { FakeAppState } from "./fake-app-state.ts";
import { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { MacAppStartup } from "./mac-app-startup.ts";
import { Poll } from "./poll.ts";
import { ProductPageHarness } from "./product-page-harness.ts";
import { ProductWindow } from "./product-window.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";
import { HeldAnswers, RecordingServer, ServerAnswer } from "./signed-in-requests-harness.ts";
import { TestWebProduct } from "./test-web-product.ts";

/**
 * The output of the capture of a test: the reader of each page writes its
 * lines to `sink`, and takes each seq from one counter, as in the app. The
 * readers send no request of their own.
 */
class SinkOutput implements CaptureOutput<ProductView> {
  readonly sink = new RecordingRecordSink();
  /** The number of calls of `close()`. */
  closes = 0;
  private readonly readers: PageReaders;

  constructor(private readonly reportError: (message: string, error?: unknown) => void) {
    const sequence = new RecordSequence();
    this.readers = {
      sendOwnRequests: false,
      reader: (product, address, requests) => product.reader(address, this.sink, sequence, requests, (error) => reportError("The reader failed.", error)),
    };
  }

  session(page: ProductView, product: WebProduct, address: URL): PageCapture {
    return new ProductSession(page, product, address, this.readers, this.reportError);
  }

  close(): Promise<void> {
    this.closes += 1;
    return Promise.resolve();
  }
}

/** A page that a window of the app made, with the probe on its debugger. */
interface MadePage {
  readonly product: Product;
  readonly page: ProductView;
  readonly probe: DebuggerProbe;
  /** Each load of the page, in their order: the first load, and each load after a crash. */
  readonly loads: Promise<void>[];
  /** The address of each top-level navigation and redirect that the page started, in their order, also when the app stopped it. */
  readonly navigations: string[];
}

/**
 * The app at its start, as `main.ts` starts it, with windows of the app that
 * show the pages of test products. `MacAppStartup` starts it: the menu, the
 * windows, and the hold of the quit by the capture. Each product is a local
 * `RecordingServer` with a start page. Each page has the capture of the app,
 * through a `DebuggerProbe` on its debugger, so that a test can hold a
 * command of the browser. The readers write their lines to `sink`. The
 * state of the app is in memory. Each page sends the links that it keeps out
 * of the app to `opener`, a fake default browser. Each window is in the
 * background. Runs only in Electron. The windows and the servers close when
 * the test ends.
 */
export class StartupWithPages {
  /** The start of the app. Its `diagnostics` also get each console error of the capture and of the pages. */
  readonly startup = new MacAppStartup();
  readonly state: FakeAppState;
  /** The default browser of each page. */
  readonly opener = new FakeExternalLinkOpener();
  /** The windows that the app opened, in their order, each with the pages that it made. */
  private readonly opened: { readonly window: AppWindow; readonly pages: MadePage[] }[] = [];
  /** The release of the start of the capture of the next page that a window makes, when the test holds it. See `holdNextCaptureStart()`. */
  private nextCaptureStart: Promise<void> | undefined;
  private readonly output: SinkOutput;
  /** Writes a console error to the diagnostics of the start. */
  private readonly reportError = (message: string, error?: unknown): void => {
    this.startup.diagnostics.push([message, error]);
  };

  private constructor(
    private readonly t: TestContext,
    /** The test products that the app offers, in their order. */
    readonly products: readonly [TestWebProduct, ...TestWebProduct[]],
    private readonly sites: ReadonlyMap<Product, RecordingServer>,
  ) {
    this.state = new FakeAppState(products[0].id);
    this.output = new SinkOutput(this.reportError);
    const capture = new AppCapture(this.output, this.reportError);
    // Also when the test fails before its quit: the capture of each page ends.
    t.after(() => capture.quit());
    const pages = (made: MadePage[]): ProductPages<ProductView> => ({
      newPage: (offered) => this.newPage(offered, made),
      capture,
      state: this.state,
      reportError: this.reportError,
    });
    this.startup.capture = capture;
    this.startup.offered = products.map((product) => ({ product, address: this.site(product.id).url }));
    this.startup.makeWindow = (offered: WindowProducts) => {
      const made: MadePage[] = [];
      const window = new AppWindow({ presentation: "background", products: offered, pages: pages(made) });
      // At once, so that the window also closes when the test fails.
      t.after(() => window.close());
      this.opened.push({ window, pages: made });
      return window;
    };
  }

  /** Starts the app with `products`, in their order. Resolves when the first window shows the first product. */
  static async open(t: TestContext, products: readonly [TestWebProduct, ...TestWebProduct[]]): Promise<StartupWithPages> {
    const sites = new Map<Product, RecordingServer>();
    for (const product of products) {
      const site = await RecordingServer.start(t);
      site.answer("/", (response) => ProductPageHarness.startPage(response));
      sites.set(product.id, site);
    }
    const app = new StartupWithPages(t, products, sites);
    await app.startup.open();
    await Promise.all(app.opened.map(({ window }) => window.started));
    return app;
  }

  /** The lines that the readers wrote. */
  get sink(): RecordingRecordSink {
    return this.output.sink;
  }

  /** The number of closes of the output of the capture: the event log of the app. */
  get closes(): number {
    return this.output.closes;
  }

  /** The products of the pages that the windows made, by window, in their order. */
  pageProducts(): Product[][] {
    return this.opened.map(({ pages }) => pages.map(({ product }) => product));
  }

  /** The number of windows that the employee sees: on screen, also in the background. */
  visibleWindows(): number {
    return this.opened.filter(({ pages }) => pages.some(({ page }) => !page.isClosed && this.electronWindowOf(page).isVisible())).length;
  }

  /** The number of requests that the test sites received. */
  requests(): number {
    return [...this.sites.values()].reduce((count, site) => count + site.received.length, 0);
  }

  /**
   * The page of the first product in the first window gets the start of an
   * answer, and the browser holds the command that reads its body. Thus the
   * capture of the page waits for that command at its end. Resolves when the
   * page sent the command. Call the function that it gives to let the command go.
   */
  async holdAnswer(): Promise<() => void> {
    const [{ pages }] = this.opened;
    const [{ page, probe, product }] = pages;
    const release = Promise.withResolvers<void>();
    probe.holdNext("Network.streamResourceContent", release.promise);
    const rest = Promise.withResolvers<string>();
    this.t.after(() => rest.resolve(""));
    this.site(product).answer(TestWebProduct.answerPath, ServerAnswer.stream("Once upon a time", rest.promise));
    // The answer does not end before the page closes.
    void ProductPageHarness.postFrom(page, TestWebProduct.answerPath, {}, "Write a long story").catch(() => undefined);
    await Poll.until("held stream command", () => (probe.commands.some(({ method }) => method === "Network.streamResourceContent") ? true : undefined));
    return () => release.resolve();
  }

  /**
   * The browser holds the next command with `method` of the page of
   * `product` in the first window. Call the function that this method gives
   * to let the command go.
   */
  holdNextCommand(product: Product, method: string): () => void {
    const release = Promise.withResolvers<void>();
    this.t.after(() => release.resolve());
    this.pageOf(product).probe.holdNext(method, release.promise);
    return () => release.resolve();
  }

  /**
   * The site of `product` holds the next request for `path` until the test
   * answers it. It answers each later request for `path` with the start page.
   */
  holdNextRequest(product: Product, path: string): HeldAnswers {
    const held = new HeldAnswers();
    let first = true;
    this.site(product).answer(path, (response, request) => {
      if (!first) {
        ProductPageHarness.startPage(response);
        return;
      }
      first = false;
      held.answer(response, request);
    });
    return held;
  }

  /** The address of `path` on the site of `product`. */
  address(product: Product, path: string): URL {
    return this.site(product).page(path);
  }

  /**
   * Runs `script` in the page of `product` in a window, as if the employee
   * started it. `window` is the number of the window in the order that the
   * app opened them, from 0. The default is the first window.
   */
  runInPage(product: Product, script: string, window = 0): Promise<unknown> {
    return this.pageOf(product, window).page.webContents.executeJavaScript(script, true);
  }

  /**
   * The address of each top-level navigation and redirect that the page of
   * `product` in a window started, also when the app stopped it. `window` is
   * as in `runInPage()`.
   */
  navigationsOf(product: Product, window = 0): readonly string[] {
    return this.pageOf(product, window).navigations;
  }

  /** The employee chooses New Window in the menu. Resolves when the new window shows its first product. */
  async openNewWindow(): Promise<void> {
    const before = this.opened.length;
    this.startup.newWindow();
    const opened = this.opened.at(before);
    if (opened === undefined) throw new Error("The app opened no new window.");
    await opened.window.started;
  }

  /**
   * Moves each other window of the app below a window, so that no other
   * window covers it. `window` is as in `runInPage()`. On Linux Xvfb with no
   * window manager, a new window opens at the same place as the windows
   * before it, and the browser then makes their pages hidden. No window gets
   * the focus.
   */
  uncover(window = 0): void {
    const { x, y, height } = this.electronWindowAt(window).getBounds();
    for (const index of this.opened.keys()) if (index !== window) this.electronWindowAt(index).setPosition(x, y + height);
  }

  /**
   * The employee closes the first window (ticket T13). Resolves when the
   * close has started. Gives `closed`, which resolves when the window is
   * closed and its pages are gone: after the end of the capture of its pages.
   */
  async closeFirstWindow(): Promise<{ readonly closed: Promise<void> }> {
    const [{ window }] = this.opened;
    const closed = window.close();
    await Poll.until("start of the close of the first window", () => (window.isClosing ? true : undefined));
    return { closed };
  }

  /** The address that the page of `product` in a window shows. `window` is as in `runInPage()`. */
  addressOf(product: Product, window = 0): string {
    return this.pageOf(product, window).page.webContents.getURL();
  }

  /**
   * Kills the process of the page of `product` in the first window, as the
   * system can do when it has no memory. The capture of the page loads it
   * again. Not `forcefullyCrashRenderer()`: on Linux, the process crashes
   * itself, and it can take more than 10 seconds to end. See
   * `CaptureSessionHarness.crashPage()`.
   */
  crash(product: Product): void {
    const pid = this.pageOf(product).page.webContents.getOSProcessId();
    // On POSIX, the process ID 0 kills the process group, thus also the test runner. The ID -1 kills all processes of the user.
    if (pid <= 0) throw new Error(`The page of ${product} has no process: its process ID is ${pid}.`);
    process.kill(pid, "SIGKILL");
  }

  /** The page of `product` in the first window stops its load, as Chromium sometimes does before the page shows a document. */
  stopLoad(product: Product): void {
    this.pageOf(product).page.webContents.stop();
  }

  /** Resolves when each load of the page of `product` in the first window has ended, also a load after a crash. */
  async loadsEnded(product: Product): Promise<void> {
    await Promise.allSettled(this.pageOf(product).loads);
  }

  /**
   * The browser holds the command that starts the capture of the next page
   * that a window makes, `Network.enable`. The page sends it on the empty
   * page, before the AI product loads. Call the function that this method
   * gives to let the command go.
   */
  holdNextCaptureStart(): () => void {
    const release = Promise.withResolvers<void>();
    this.nextCaptureStart = release.promise;
    this.t.after(() => release.resolve());
    return () => release.resolve();
  }

  /**
   * The employee selects `product` in the first window, as the menu and the
   * bar do. Resolves when the first load of the page of the product has ended.
   */
  select(product: Product): Promise<void> {
    const [{ window }] = this.opened;
    return window.select(product);
  }

  /** Resolves when the page of `product` in the first window has sent `count` commands with `method` to the browser. */
  async sent(product: Product, method: string, count = 1): Promise<void> {
    const [{ pages }] = this.opened;
    await Poll.until(`${count} ${method} of ${product}`, () =>
      pages.some((page) => page.product === product && page.probe.commands.filter((command) => command.method === method).length >= count) ? true : undefined,
    );
  }

  /** The page of the product bar of the first window. */
  bar(): WebContents {
    const [{ pages }] = this.opened;
    const pageViews = new Set(pages.map(({ page }) => page.view));
    const [{ page }] = pages;
    const bar = this.electronWindowOf(page).contentView.children.find((view) => view instanceof WebContentsView && !pageViews.has(view));
    if (!(bar instanceof WebContentsView)) throw new Error("The window has no product bar.");
    return bar.webContents;
  }

  /** Makes a new page of `offered` with a probe on its debugger, and keeps it in `made`. */
  private newPage({ product, address }: OfferedProduct, made: MadePage[]): ProductView {
    const page = ProductWindow.newPage(new ProductStorage(product.partition, address), {
      signInHosts: product.signInHosts,
      externalLinks: this.opener,
      presentation: "background",
    });
    const probe = new DebuggerProbe(page.webContents.debugger);
    // The capture of the page gets the debugger from the page. It gets the probe in its place.
    Object.defineProperty(page.webContents, "debugger", { value: probe.debugger });
    if (this.nextCaptureStart !== undefined) probe.holdNext("Network.enable", this.nextCaptureStart);
    this.nextCaptureStart = undefined;
    const kept: MadePage = { product: product.id, page, probe, loads: [], navigations: [] };
    // The window and the capture of the page load it. The test can wait for each load, also for a load after a crash.
    const load = page.load.bind(page);
    page.load = (...args) => {
      const loading = load(...args);
      kept.loads.push(loading);
      return loading;
    };
    // These listeners come after the listeners of the page. Thus when they get a navigation, the page has already stopped it or let it go.
    const navigation = ({ url, isMainFrame }: { readonly url: string; readonly isMainFrame: boolean }): void => {
      if (isMainFrame) kept.navigations.push(url);
    };
    page.webContents.on("will-navigate", navigation);
    page.webContents.on("will-redirect", navigation);
    made.push(kept);
    return page;
  }

  /** The page of `product` in a window. `window` is as in `runInPage()`. */
  private pageOf(product: Product, window = 0): MadePage {
    const made = this.opened.at(window)?.pages.find((each) => each.product === product);
    if (made === undefined) throw new Error(`The window ${window} has no page of ${product}.`);
    return made;
  }

  private electronWindowOf(page: ProductView): BaseWindow {
    return ProductWindow.electronWindowOf(page);
  }

  /** The Electron window of a window of the app, from one of its open pages. `window` is as in `runInPage()`. */
  private electronWindowAt(window: number): BaseWindow {
    const page = this.opened.at(window)?.pages.find((each) => !each.page.isClosed)?.page;
    if (page === undefined) throw new Error(`The app has no open page in window ${window}.`);
    return this.electronWindowOf(page);
  }

  private site(product: Product): RecordingServer {
    const site = this.sites.get(product);
    if (site === undefined) throw new Error(`The app does not offer ${product}.`);
    return site;
  }
}
