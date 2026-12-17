import type { TestContext } from "node:test";
import { WebContentsView, type BaseWindow, type WebContents } from "electron";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import { AppWindow, type WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { PageCaptures, ProductPages } from "../../src/lucidio-app/shell/window-pages.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
import { FakeAppState } from "./fake-app-state.ts";
import { ProductPageHarness } from "./product-page-harness.ts";
import { ProductWindow } from "./product-window.ts";
import { RecordingServer } from "./signed-in-requests-harness.ts";

/**
 * A window of the app that offers test products, as `main.ts` opens it: the
 * window makes the page of a product at the first selection of the product,
 * and the capture of the app makes the session of the page (plan of more AI
 * products, rule 5). Runs only in Electron. Each product is a local
 * `RecordingServer` with a start page. By default the window is in the
 * background: it is on screen, so that only a page that it does not show is
 * not visible. The window and the servers close when the test ends.
 *
 * The test counts each request for the keyboard focus that a page gets. The
 * request does not go to the operating system, so the window never takes
 * the keys of the person who runs the tests.
 *
 * A test can open a new window of the same app (ticket T12): it has the same
 * test sites, the same state of the app and the same capture, and its own
 * pages, as a new window of `main.ts` has.
 */
export class SelectionWindow {
  private constructor(
    private readonly t: TestContext,
    /** The window of the app, for example for the windows of the app (`AppWindows`). */
    readonly window: AppWindow,
    /** What each window of the app shares. */
    private readonly app: SelectionApp,
    /** The page of each product that the window made, by the ID of the product. */
    private readonly pages: ReadonlyMap<Product, ProductView>,
    /** The product of the page of each request for the keyboard focus, in their order. */
    private readonly focused: readonly Product[],
  ) {}

  /**
   * Opens a window that offers `products`, in their order, with `capture`,
   * or with no capture when it is undefined. The state of the app is in
   * memory, with `lastProduct` as the product that the employee selected
   * last. The default is the first product, as at the first start of the
   * app. The window shows that product first. Resolves when its page has
   * loaded. `reportError` gets each console error of the window. The window
   * appears on screen as `presentation`, which is never `normal`.
   */
  static async open(
    t: TestContext,
    capture: PageCaptures<ProductView> | undefined,
    products: readonly [WebProduct, ...WebProduct[]],
    reportError: (message: string, error: unknown) => void,
    presentation: Exclude<WindowPresentation, "normal"> = "background",
    lastProduct: Product = products[0].id,
    macApps?: WindowProducts["macApps"],
  ): Promise<SelectionWindow> {
    const sites = new Map<Product, RecordingServer>();
    const offered: OfferedProduct[] = [];
    for (const product of products) {
      const site = await RecordingServer.start(t);
      site.answer("/", (response) => ProductPageHarness.startPage(response));
      sites.set(product.id, site);
      offered.push({ product, address: site.url });
    }
    return SelectionWindow.make(t, { sites, products: { offered, macApps }, capture, state: new FakeAppState(lastProduct), reportError, presentation, pageFailure: { next: undefined } });
  }

  /**
   * Opens a new window of the same app, as "New Window" does (ticket T12).
   * It shows first the product that the employee selected last. Resolves
   * when its page has loaded.
   */
  openNewWindow(): Promise<SelectionWindow> {
    return SelectionWindow.make(this.t, this.app);
  }

  /** Opens a window of `app`, with pages of its own. Resolves when the page that it shows first has loaded. */
  private static async make(t: TestContext, app: SelectionApp): Promise<SelectionWindow> {
    const pages = new Map<Product, ProductView>();
    const focused: Product[] = [];
    const productPages: ProductPages<ProductView> = {
      newPage: ({ product, address }) => {
        const failure = app.pageFailure.next;
        app.pageFailure.next = undefined;
        if (failure !== undefined) throw failure;
        const page = ProductWindow.newPage(new ProductStorage(product.partition, address), {
          signInHosts: product.signInHosts,
          presentation: app.presentation,
        });
        pages.set(product.id, page);
        page.webContents.focus = () => {
          focused.push(product.id);
        };
        return page;
      },
      capture: app.capture,
      state: app.state,
      reportError: app.reportError,
    };
    const window = new AppWindow({ presentation: app.presentation, products: app.products, pages: productPages });
    // At once, so that the window also closes when the start of the test fails: the tests after it share the Electron app.
    t.after(() => window.close());
    // The window shows the product at once, as at the start of the app. This is not a selection: it saves nothing.
    await window.started;
    return new SelectionWindow(t, window, app, pages, focused);
  }

  /** Selects `product`, as a click on its name in the bar does. Resolves when the page of the product has loaded. */
  select(product: Product): Promise<void> {
    return this.window.select(product);
  }

  /** Closes the window and each of its pages. Resolves when the pages are gone. */
  close(): Promise<void> {
    return this.window.close();
  }

  /**
   * Asks the Electron window to close, as a click on its close button does,
   * and as Electron does at a quit (ticket T13). Gives true when the window
   * stopped this close. In Electron, a window that stops its close also stops
   * the quit of the app. The test reads the "close" event after the window:
   * Electron gives it while it closes the window.
   */
  requestClose(): boolean {
    const window = this.electronWindow();
    const stops: boolean[] = [];
    const listener = (event: { readonly defaultPrevented: boolean }): void => {
      stops.push(event.defaultPrevented);
    };
    window.on("close", listener);
    window.close();
    window.removeListener("close", listener);
    const [stopped, ...others] = stops;
    if (stopped === undefined || others.length > 0) throw new Error(`The window gave ${stops.length} close events, not one.`);
    return stopped;
  }

  /** True when each page of the window is closed. */
  pagesClosed(): boolean {
    return [...this.pages.values()].every((page) => page.isClosed && page.webContents.isDestroyed());
  }

  /** The page of `product`. Throws when the window has no page of the product. */
  page(product: Product): ProductView {
    const page = this.pages.get(product);
    if (page === undefined) throw new Error(`The window has no page of ${product}.`);
    return page;
  }

  /** The products whose page the window shows now. A window shows one page, or none while it opens. */
  shownProducts(): Product[] {
    return [...this.pages].filter(([, page]) => page.view.getVisible()).map(([product]) => product);
  }

  /** The product of the page of each request for the keyboard focus, in their order. */
  focusRequests(): readonly Product[] {
    return [...this.focused];
  }

  /** Each product that the window saved as the product that the employee selected last, in their order. */
  savedProducts(): readonly Product[] {
    return [...this.app.state.saved];
  }

  failSaves(error: Error): void {
    this.app.state.failure = error;
  }

  /** The next page that a window of the app makes cannot be made: the maker of the pages throws `error` (ticket ER16). */
  failNextPage(error: Error): void {
    this.app.pageFailure.next = error;
  }

  /** Each pin or unpin action reported by any window of this app. */
  pinChanges(): readonly boolean[] {
    return [...this.app.state.pinChanges];
  }

  /** The Electron window of the app window. The window has at least one page: the page of the product that it shows first. */
  electronWindow(): BaseWindow {
    const [page] = this.pages.values();
    if (page === undefined) throw new Error("The window has no page.");
    return ProductWindow.electronWindowOf(page);
  }

  /** The page of the product bar of the window: the one view of the window that is not the page of a product. */
  bar(): WebContents {
    const pageViews = new Set([...this.pages.values()].map((page) => page.view));
    const bar = this.electronWindow().contentView.children.find((view) => view instanceof WebContentsView && !pageViews.has(view));
    if (!(bar instanceof WebContentsView)) throw new Error("The window has no product bar.");
    return bar.webContents;
  }

  /** The test server of `product`. */
  site(product: Product): RecordingServer {
    const site = this.app.sites.get(product);
    if (site === undefined) throw new Error(`The window does not offer ${product}.`);
    return site;
  }

  /** Sends a POST from the page of `product` to the path, with this body. Resolves when the page has all of the response. */
  post(product: Product, path: string, body: string): Promise<void> {
    return ProductPageHarness.postFrom(this.page(product), path, {}, body);
  }
}

/** What each window of the app in a test shares. */
interface SelectionApp {
  /** The test server of each product, by the ID of the product. */
  readonly sites: ReadonlyMap<Product, RecordingServer>;
  readonly products: WindowProducts;
  readonly capture: PageCaptures<ProductView> | undefined;
  /** The state of the app in memory, which keeps each product that a window saved. */
  readonly state: FakeAppState;
  readonly reportError: (message: string, error: unknown) => void;
  readonly presentation: Exclude<WindowPresentation, "normal">;
  /** The next page that the maker of the pages makes throws this error, when a test set one (ticket ER16). */
  readonly pageFailure: { next: Error | undefined };
}
