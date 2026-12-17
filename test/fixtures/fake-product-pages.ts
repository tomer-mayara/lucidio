import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import type { PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import { type ConsoleReport, ErrorConsole } from "../../src/lucidio-app/shell/error-console.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import type { PageCaptures, PageWindow, ProductPages, WindowPage } from "../../src/lucidio-app/shell/window-pages.ts";
import { FakeAppState } from "./fake-app-state.ts";

/**
 * A page of a product in a test of the pages of a window. It writes each
 * step of its load to the list of events. A test can make its load fail, or
 * hold its load.
 */
export class FakeProductPage implements WindowPage {
  /** The number of calls of `load()`. */
  loads = 0;
  /** True when the test closed the page, as the close of its window does. */
  isClosed = false;
  /** The load fails with this error after the work before the product, when the test set one. */
  failure: Error | undefined;
  /** The load waits for this promise before it loads the AI product. */
  private loadWait: Promise<void> = Promise.resolve();

  constructor(
    readonly product: Product,
    private readonly events: string[],
  ) {}

  async load(beforeProduct?: () => Promise<void>): Promise<void> {
    this.loads += 1;
    this.events.push(`${this.product}: the empty page loads`);
    await beforeProduct?.();
    await this.loadWait;
    if (this.failure !== undefined) throw this.failure;
    this.events.push(`${this.product}: the AI product loads`);
  }

  /** The next load ends only when the test calls the function that this method gives. */
  holdLoad(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.loadWait = promise;
    return () => resolve();
  }
}

/**
 * The parts of a window in a test of its pages: the maker of the pages, the
 * capture of the app, the state of the app and the window. Each part other
 * than the state writes each call to one list, `events`, so that a test can
 * check their order. The state keeps the saved products in a list of its
 * own. A test can make the app capture nothing, and refuse the session of a
 * page. At the start, the product that the employee selected last is
 * ChatGPT, as at the first start of an app that offers ChatGPT first.
 */
export class FakeProductPages implements ProductPages<FakeProductPage>, PageWindow<FakeProductPage> {
  /** Each call of the parts, in their order. */
  readonly events: string[] = [];
  /** The pages that the maker made, in their order. */
  readonly pages: FakeProductPage[] = [];
  /** The operation and the error of each console error, in their order. */
  readonly errors: [string, unknown][] = [];
  /** Each line of the console, as the console of the app writes the console errors (ticket ER24). */
  readonly consoleLines: string[] = [];
  /** The product of each session that the capture opened, in their order. */
  readonly sessionProducts: WebProduct[] = [];
  readonly capture: PageCaptures<FakeProductPage> | undefined;
  readonly state = new FakeAppState("chatgpt-webapp");
  /** True when the capture cannot open the session of a page. */
  refuseSessions = false;
  /** The page that `newPage()` makes next does not load: its load fails with this error. */
  nextLoadFailure: Error | undefined;
  /** The next call of `newPage()` makes no page: it throws this error, as a page that Electron cannot make (ticket ER16). */
  nextPageFailure: Error | undefined;
  /**
   * The window cannot attach the next pages that it did not show before, as when `addChildView()` of Electron throws:
   * each `show()` of such a page throws the next error of this list, and shows nothing (ticket ER16). A page that the
   * window showed before still shows.
   */
  readonly attachFailures: Error[] = [];
  /** True when the window closes, or the shutdown of the app started (ticket ER15). */
  closing = false;
  /** The start of the capture of each page waits for this promise. See `holdCaptureStart()`. */
  private captureStartWait: Promise<void> = Promise.resolve();
  /** The pages that the window showed, and thus attached. */
  private readonly attached = new Set<FakeProductPage>();
  /** The console of the errors, as `startup.ts` makes it. Its lines go to `consoleLines`. */
  private readonly console = new ErrorConsole({ error: (text) => this.consoleLines.push(text) });

  constructor({ capture = true } = {}) {
    this.capture = capture ? { session: (page, product, address) => this.session(page, product, address), endPages: (pages) => this.endPages(pages) } : undefined;
  }

  readonly reportError: ConsoleReport = (operation, error, product) => {
    this.errors.push([operation, error]);
    this.console.report(operation, error, product);
  };

  newPage({ product, address }: OfferedProduct): FakeProductPage {
    const pageFailure = this.nextPageFailure;
    this.nextPageFailure = undefined;
    if (pageFailure !== undefined) throw pageFailure;
    this.events.push(`new page of ${product.id} at ${address.href}`);
    const page = new FakeProductPage(product.id, this.events);
    page.failure = this.nextLoadFailure;
    this.nextLoadFailure = undefined;
    this.pages.push(page);
    return page;
  }

  /** The window shows `page`: it marks `product` in its bar, and the name of `product` is its title. */
  show(page: FakeProductPage, product: Product): void {
    if (page.product !== product) throw new Error(`The window shows the page of ${page.product} for ${product}.`);
    if (!this.attached.has(page)) {
      const attachFailure = this.attachFailures.shift();
      if (attachFailure !== undefined) throw attachFailure;
      this.attached.add(page);
    }
    this.events.push(`the window shows ${product}`);
  }

  focus(page: FakeProductPage): void {
    this.events.push(`${page.product} gets the focus`);
  }

  isClosing(): boolean {
    return this.closing;
  }

  /** The start of the capture of each page ends only when the test calls the function that this method gives. */
  holdCaptureStart(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.captureStartWait = promise;
    return () => resolve();
  }

  /** The page of `product`. Throws when the maker made no page of it. */
  pageOf(product: Product): FakeProductPage {
    const page = this.pages.find((each) => each.product === product);
    if (page === undefined) throw new Error(`The window has no page of ${product}.`);
    return page;
  }

  private session(page: FakeProductPage, product: WebProduct, address: URL): PageCapture | undefined {
    this.events.push(`the capture opens the session of ${page.product} for ${product.id} at ${address.href}`);
    if (this.refuseSessions) return undefined;
    this.sessionProducts.push(product);
    return {
      start: () => {
        this.events.push(`${page.product}: the capture starts`);
        return this.captureStartWait;
      },
      end: () => Promise.resolve(),
    };
  }

  private endPages(pages: readonly FakeProductPage[]): Promise<void> {
    this.events.push(`the capture ends the sessions of ${pages.map(({ product }) => product).join(" and ")}`);
    return Promise.resolve();
  }
}
