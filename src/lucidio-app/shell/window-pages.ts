import type { Product } from "../audit-log/capture-record.ts";
import type { WebProduct } from "../capture/web-product.ts";
import type { PageCapture } from "./app-capture.ts";
import type { ConsoleReport } from "./error-console.ts";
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
 * The product that the employee selected last, and the pin, in each window of
 * the app. `AppState` is one, and also keeps both for the next start of the
 * app. Each change keeps the new value in memory, also when the save for the
 * next start throws.
 */
export interface SelectionState {
  /** Whether a new window starts with the shortcuts pinned. */
  readonly switcherPinned: boolean;
  /**
   * Keeps `pinned` for new windows, and keeps the last product. Throws when
   * it cannot keep the pin for the next start. Then `switcherPinned` still
   * gives `pinned`.
   */
  setSwitcherPinned(pinned: boolean): void;
  /** The product that the employee selected last, or the first product that the app offers when the employee selected none. */
  readonly lastProduct: Product;
  /**
   * Keeps `product` as the product that the employee selected last, and
   * keeps the pin. Throws when it cannot keep the product for the next
   * start. Then `lastProduct` still gives `product`.
   */
  save(product: Product): void;
}

/** What a window needs to make and select the page of a product. `main.ts` gives it. */
export interface ProductPages<Page> {
  /** Makes a new page of `offered`, in no window. The page loads nothing until the window loads it. */
  newPage(offered: OfferedProduct): Page;
  /** The capture of the app, which makes the session of each page. Undefined when the app does not capture. */
  readonly capture: PageCaptures<Page> | undefined;
  /** The product that the employee selected last, and the pin. A window starts with these values, and saves each choice of the employee in the state. */
  readonly state: SelectionState;
  /**
   * Writes a console error: `ErrorConsole` in the app (ticket ER24). For a
   * page that does not load or cannot be made, `error` is the error, and
   * `product` is the product of the page. For a preference, title bar or Mac
   * app failure, `operation` is the operation, and `error` is a diagnostic
   * with no private details.
   */
  readonly reportError: ConsoleReport;
}

/** A page of the window, and the result of its first load. */
interface SelectedPage<Page> {
  readonly page: Page;
  /** Resolves when the first load of the page has ended. Never rejects. */
  readonly loaded: Promise<void>;
}

/** The window of the pages. `AppWindow` is one. */
export interface PageWindow<Page> {
  /**
   * Shows `page`, the page of `product`, and hides the other pages of the
   * window. `AppWindow` also marks `product` in its bar, and makes the name of
   * `product` its title. The pages call it only when the page exists (ticket
   * ER16). `AppWindow` throws when it cannot attach the view of a new page:
   * then it closed that page, and its bar, its title and its other pages do
   * not change.
   */
  show(page: Page, product: Product): void;
  /** Gives the keyboard focus to `page`, when the window gives the focus to its pages. `AppWindow` does so only in a `normal` window. */
  focus(page: Page): void;
  /** True when the window closes or is closed, and after the start of the shutdown of the app (ticket ER15). */
  isClosing(): boolean;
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
 *
 * The window shows a product, in its bar, its title and its page, and the
 * state saves it, only when the page of the product exists, and the window
 * shows it and gives it the focus. When the page cannot be made, or the
 * window cannot show it, the window keeps the product that it showed before
 * (ticket ER16).
 */
export class WindowPages<Page extends WindowPage> {
  /** The product that the window shows first: the product that the employee selected last when the window opened. */
  readonly first: Product;
  /** The pin default when this window opened. */
  readonly initiallyPinned: boolean;
  /** Stops the load of a page before its AI product loads, because the window closes: see `load()`. */
  private static readonly stoppedLoad = new Error("The window closes. The page does not load the AI product.");
  /** The console message when a page cannot be made, or its AI product does not load. */
  private static readonly openFailure = "Lucidio could not open the AI product.";
  /** The page of each product that the employee selected in the window. */
  private readonly pages = new Map<Product, SelectedPage<Page>>();
  /** The product and the page that the window shows now, or undefined before the window shows a page. */
  private shown: { readonly product: Product; readonly page: Page } | undefined;

  constructor(
    /** The products that the app offers, each with the address of its page in this run. */
    private readonly offered: readonly OfferedProduct[],
    private readonly products: ProductPages<Page>,
    private readonly window: PageWindow<Page>,
  ) {
    this.first = products.state.lastProduct;
    this.initiallyPinned = products.state.switcherPinned;
  }

  /** Remember an explicit pin or unpin for new windows and the next app start. */
  setSwitcherPinned(pinned: boolean): void {
    this.save(() => this.products.state.setSwitcherPinned(pinned));
  }

  /**
   * Shows the page of the product that the window shows first, as `select()`
   * does. The employee did not select it, so it does not save the product.
   * Resolves when the load of the page has ended. Never rejects. Throws when
   * the page cannot be made, or the window cannot show it: then the window
   * shows no page and cannot open (ticket ER16).
   */
  start(): Promise<void> {
    return this.showProduct(this.first) ?? Promise.resolve();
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
   *
   * When the page cannot be made, or the window cannot show it or give it
   * the focus, it writes a console error, and saves nothing. The window
   * shows again the product and the page that it showed before, and gives
   * the focus to that page (ticket ER16). The next selection of the product
   * makes a new page, and loads it.
   */
  select(product: Product): Promise<void> {
    let loaded: Promise<void> | undefined;
    try {
      loaded = this.showProduct(product);
    } catch (error) {
      this.products.reportError(WindowPages.openFailure, error, product);
      if (this.shown !== undefined) this.show(this.shown.product, this.shown.page);
      return Promise.resolve();
    }
    if (loaded === undefined) return Promise.resolve();
    this.save(() => this.products.state.save(product));
    return loaded;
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
   * Saves a choice of the employee with `write`. A selection shows the page,
   * and starts the load of a new page, before the write. Thus a write to the
   * disk does not make the page wait. If the write fails, the window reports a
   * diagnostic. The choice stays in memory, and the selection or the pin
   * change goes on. The diagnostic has the reason, and the system error code
   * if the error has one, for example `ENOSPC`. The diagnostic has no message
   * and no path, because file errors can contain private paths.
   */
  private save(write: () => void): void {
    try {
      write();
    } catch (error) {
      const code = WindowPages.systemErrorCode(error);
      this.products.reportError("app-state", code === undefined ? { reason: "save-failed" } : { reason: "save-failed", code });
    }
  }

  /** The code of a Node system error: `E` and capital letters, such as `EACCES`. Undefined for any other code. */
  private static systemErrorCode(error: unknown): string | undefined {
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    return typeof code === "string" && /^E[A-Z]+$/.test(code) ? code : undefined;
  }

  /**
   * Shows the page of `product`. Gives the first load of the page: a promise
   * that resolves when the first load ends. The first call for `product` makes
   * the page, shows the page, opens the capture of the page, and loads the
   * page. Gives undefined, and does nothing, when the app does not offer the
   * product. Throws when the page cannot be made, or the window cannot show
   * it or give it the focus: then the pages of the window, and the product
   * and the page that it showed before, do not change (ticket ER16).
   */
  private showProduct(product: Product): Promise<void> | undefined {
    const selected = this.pages.get(product);
    if (selected !== undefined) {
      this.show(product, selected.page);
      return selected.loaded;
    }

    const offered = this.offered.find((each) => each.product.id === product);
    if (offered === undefined) return undefined;
    const page = this.products.newPage(offered);
    this.show(product, page);
    const loaded = this.load(page, offered);
    this.pages.set(product, { page, loaded });
    return loaded;
  }

  /**
   * Opens the capture of `page`, and loads the page. Never rejects: when the
   * AI product does not load, it writes a console error. A page that closed,
   * for example with its window, also stops its load: then it writes nothing.
   *
   * When the window starts to close, or the shutdown of the app starts,
   * before the AI product loads, the page stays on the empty page: no page
   * loads after the start of the quit (ticket ER15). The page and its capture
   * stay open, so that the capture can end as at quit. Then the load writes
   * nothing.
   */
  private async load(page: Page, { product, address }: OfferedProduct): Promise<void> {
    const session = this.products.capture?.session(page, product, address);
    try {
      await page.load(async () => {
        await session?.start();
        if (this.window.isClosing()) throw WindowPages.stoppedLoad;
      });
    } catch (error) {
      if (!page.isClosed && error !== WindowPages.stoppedLoad) this.products.reportError(WindowPages.openFailure, error, product.id);
    }
  }

  /**
   * Shows `page`, the page of `product`, in the window, and asks the window
   * to give it the keyboard focus. The window shows `product` from now on
   * only when both succeed. When one throws, `shown` still gives the product
   * and the page that the window showed before, so that a selection can show
   * them again (ticket ER16).
   */
  private show(product: Product, page: Page): void {
    this.window.show(page, product);
    this.window.focus(page);
    this.shown = { product, page };
  }
}
