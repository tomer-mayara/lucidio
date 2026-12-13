import type { Product } from "../audit-log/capture-record.ts";
import type { WebProduct } from "../capture/web-product.ts";
import type { PageCapture } from "./app-capture.ts";
import type { OfferedProduct } from "./launch-settings.ts";

/** A page of an AI product, as the pages of a window use it. `ProductView` is one. */
export interface WindowPage {
  /** True when the page is closed, or closes, for example because its window closed. */
  readonly isClosed: boolean;
  /**
   * Loads an empty page, waits for `beforeProduct`, and then loads the AI
   * product. Rejects when the AI product does not load, and when the page
   * closes before the AI product loads.
   */
  load(beforeProduct?: () => Promise<void>): Promise<void>;
}

/** The capture of the app, as the pages of a window use it. `AppCapture` is one. */
export interface PageCaptures<Page> {
  /**
   * Opens the capture of `page`, a page of `product` whose address in this
   * run is `address`. Gives undefined when the capture of the page cannot
   * open. Then the page loads with no capture.
   */
  session(page: Page, product: WebProduct, address: URL): PageCapture | undefined;
  /**
   * Ends the capture of `pages`, as at quit: the pages of a window that
   * closes (plan of more AI products, rule 9, ticket T13). The event log
   * stays open for the other windows. Gives undefined when no page of
   * `pages` has a capture that still has to end. Else resolves when the
   * capture of each of these pages has ended. Never rejects.
   */
  endPages(pages: readonly Page[]): Promise<void> | undefined;
}

/**
 * The product that the employee selected last, in each window of the app.
 * `AppState` is one: it also keeps the product for the next start of the app.
 */
export interface SelectionState {
  /** The product that the employee selected last, or the first product that the app offers when the employee selected none. */
  readonly lastProduct: Product;
  /**
   * Keeps `product` as the product that the employee selected last. Throws
   * when it cannot keep the product for the next start. Then `lastProduct`
   * still gives `product`.
   */
  save(product: Product): void;
}

/** What a window needs to make and select the page of a product. `main.ts` gives it. */
export interface ProductPages<Page> {
  /** Makes a new page of `offered`, in no window. The page loads nothing until the window loads it. */
  newPage(offered: OfferedProduct): Page;
  /** The capture of the app, which makes the session of each page. Undefined when the app does not capture. */
  readonly capture: PageCaptures<Page> | undefined;
  /** The product that the employee selected last. The window starts with it, and saves each selection in it. */
  readonly state: SelectionState;
  /** Writes a console error, with the error that caused it. */
  readonly reportError: (message: string, error: unknown) => void;
}

/** A page of the window, and the result of its first load. */
interface SelectedPage<Page> {
  readonly page: Page;
  /** Resolves when the first load of the page has ended. Never rejects. */
  readonly loaded: Promise<void>;
}

/** The window of the pages. `AppWindow` is one. */
export interface PageWindow<Page> {
  /** Shows `page`, and hides the other pages of the window. */
  show(page: Page): void;
  /** Gives the keyboard focus to `page`, when the window gives the focus to its pages. `AppWindow` does so only in a `normal` window. */
  focus(page: Page): void;
}

/**
 * The pages of one window: one page for each AI product that the employee
 * selected in the window (plan of more AI products, rules 4, 5 and 6). The
 * window shows one of them. A page that the window does not show keeps its
 * document, its sign-in and its capture.
 *
 * A page starts at the first selection of its product: the window makes the
 * page, `AppCapture` makes its session, and the page loads. Thus a product
 * that the employee never selects gets no request. The capture starts on the
 * empty page, before the AI product loads, so that the tap sees the first
 * requests. Each later selection only shows the page.
 *
 * A window starts with the product that the employee selected last, in this
 * run or in an earlier run. Each selection of the employee saves the product
 * in the state of the app, so that the next window and the next start show
 * it (ticket T10).
 */
export class WindowPages<Page extends WindowPage> {
  /** The product that the window shows first: the product that the employee selected last when the window opened. */
  readonly first: Product;
  /** The page of each product that the employee selected in the window. */
  private readonly pages = new Map<Product, SelectedPage<Page>>();

  constructor(
    /** The products that the app offers, each with the address of its page in this run. */
    private readonly offered: readonly OfferedProduct[],
    private readonly products: ProductPages<Page>,
    private readonly window: PageWindow<Page>,
  ) {
    this.first = products.state.lastProduct;
  }

  /**
   * Shows the page of the product that the window shows first, as `select()`
   * does. The employee did not select it, so it does not save the product.
   * Resolves when the load of the page has ended. Never rejects.
   */
  start(): Promise<void> {
    return this.showProduct(this.first);
  }

  /**
   * The selection of the employee: shows the page of `product`, and asks the
   * window to give it the keyboard focus. The first selection of the product
   * makes its page and loads it. Then it saves the product as the product
   * that the employee selected last. Resolves when the first load of the
   * page has ended, also for a later selection while the page still loads.
   * Never rejects: when the AI product does not load, or the state cannot
   * save the product, it writes a console error. When the page closes before
   * the AI product loads, the load did not fail, so it writes no console
   * error. A product that the app does not offer changes nothing.
   */
  select(product: Product): Promise<void> {
    const loaded = this.showProduct(product);
    if (this.offered.some((each) => each.product.id === product)) this.save(product);
    return loaded;
  }

  /**
   * Shows the page of `product`. The first time, makes the page and loads
   * it. Resolves when the first load of the page has ended. Does nothing
   * when the app does not offer the product.
   */
  private showProduct(product: Product): Promise<void> {
    const selected = this.pages.get(product);
    if (selected === undefined) return this.open(product);
    this.show(selected.page);
    return selected.loaded;
  }

  /**
   * Ends the capture of each page of the window, as at quit, because the
   * window closes (plan of more AI products, rule 9, ticket T13). Gives
   * undefined when no page has a capture that still has to end: for example
   * when the app does not capture, or when the quit of the app ended the
   * capture of each page. Else resolves when the capture of each page has
   * ended. Never rejects.
   */
  endCapture(): Promise<void> | undefined {
    return this.products.capture?.endPages([...this.pages.values()].map(({ page }) => page));
  }

  /**
   * Saves `product` in the state of the app. The window shows the page
   * before, and the load of a new page has started: thus a write to the disk
   * does not make the page wait. A save that fails writes a console error,
   * and the selection continues.
   */
  private save(product: Product): void {
    try {
      this.products.state.save(product);
    } catch (error) {
      this.products.reportError("Lucidio could not save the AI product that the employee selected.", error);
    }
  }

  /**
   * Makes the page of `product`, shows it, opens its capture, and loads the
   * page. Resolves when the load has ended. Does nothing when the app does
   * not offer the product.
   */
  private open(product: Product): Promise<void> {
    const offered = this.offered.find((each) => each.product.id === product);
    if (offered === undefined) return Promise.resolve();
    const page = this.products.newPage(offered);
    this.show(page);
    const loaded = this.load(page, offered);
    this.pages.set(product, { page, loaded });
    return loaded;
  }

  /**
   * Opens the capture of `page`, and loads the page. Never rejects: when the
   * AI product does not load, it writes a console error. A page that closed,
   * for example with its window, also stops its load: then it writes nothing.
   */
  private async load(page: Page, { product, address }: OfferedProduct): Promise<void> {
    const session = this.products.capture?.session(page, product, address);
    try {
      await page.load(session === undefined ? undefined : () => session.start());
    } catch (error) {
      if (!page.isClosed) this.products.reportError("Lucidio could not open the AI product.", error);
    }
  }

  /** Shows `page` in the window, and asks the window to give it the keyboard focus. */
  private show(page: Page): void {
    this.window.show(page);
    this.window.focus(page);
  }
}
