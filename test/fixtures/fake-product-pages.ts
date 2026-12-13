import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import type { PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";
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
  /** The console errors, each with the message of its error. */
  readonly errors: string[] = [];
  /** The product of each session that the capture opened, in their order. */
  readonly sessionProducts: WebProduct[] = [];
  readonly capture: PageCaptures<FakeProductPage> | undefined;
  readonly state = new FakeAppState("chatgpt-webapp");
  /** True when the capture cannot open the session of a page. */
  refuseSessions = false;
  /** The page that `newPage()` makes next does not load: its load fails with this error. */
  nextLoadFailure: Error | undefined;

  constructor({ capture = true } = {}) {
    this.capture = capture ? { session: (page, product, address) => this.session(page, product, address), endPages: (pages) => this.endPages(pages) } : undefined;
  }

  readonly reportError = (message: string, error: unknown): void => {
    this.errors.push(error instanceof Error ? `${message} ${error.message}` : message);
  };

  newPage({ product, address }: OfferedProduct): FakeProductPage {
    this.events.push(`new page of ${product.id} at ${address.href}`);
    const page = new FakeProductPage(product.id, this.events);
    page.failure = this.nextLoadFailure;
    this.nextLoadFailure = undefined;
    this.pages.push(page);
    return page;
  }

  show(page: FakeProductPage): void {
    this.events.push(`the window shows ${page.product}`);
  }

  focus(page: FakeProductPage): void {
    this.events.push(`${page.product} gets the focus`);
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
        return Promise.resolve();
      },
      end: () => Promise.resolve(),
    };
  }

  private endPages(pages: readonly FakeProductPage[]): Promise<void> {
    this.events.push(`the capture ends the sessions of ${pages.map(({ product }) => product).join(" and ")}`);
    return Promise.resolve();
  }
}
