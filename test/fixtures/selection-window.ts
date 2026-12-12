import type { TestContext } from "node:test";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import { AppWindow, type WindowPresentation } from "../../src/lucidio-app/shell/app-window.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { PageCaptures } from "../../src/lucidio-app/shell/window-pages.ts";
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
 */
export class SelectionWindow {
  private constructor(
    private readonly window: AppWindow,
    private readonly sites: ReadonlyMap<Product, RecordingServer>,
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
  ): Promise<SelectionWindow> {
    const sites = new Map<Product, RecordingServer>();
    const offered: OfferedProduct[] = [];
    for (const product of products) {
      const site = await RecordingServer.start(t);
      site.answer("/", (response) => ProductPageHarness.startPage(response));
      sites.set(product.id, site);
      offered.push({ product, address: site.url });
    }
    const pages = new Map<Product, ProductView>();
    const focused: Product[] = [];
    const window = new AppWindow({
      presentation,
      products: { offered },
      pages: {
        newPage: ({ product, address }) => {
          const page = ProductWindow.newPage(new ProductStorage(product.partition, address), { signInHosts: product.signInHosts });
          pages.set(product.id, page);
          page.webContents.focus = () => {
            focused.push(product.id);
          };
          return page;
        },
        capture,
        state: new FakeAppState(lastProduct),
        reportError,
      },
    });
    // At once, so that the window also closes when the start of the test fails: the tests after it share the Electron app.
    t.after(() => window.close());
    const selection = new SelectionWindow(window, sites, pages, focused);
    // The window shows the product at once. A selection of the product that it shows only shows it again, and
    // resolves when its first load has ended.
    await selection.select(lastProduct);
    return selection;
  }

  /** Selects `product`, as a click on its name in the bar does. Resolves when the page of the product has loaded. */
  select(product: Product): Promise<void> {
    return this.window.select(product);
  }

  /** Closes the window and each of its pages. Resolves when the pages are gone. */
  close(): Promise<void> {
    return this.window.close();
  }

  /** The page of `product`. Throws when the window has no page of the product. */
  page(product: Product): ProductView {
    const page = this.pages.get(product);
    if (page === undefined) throw new Error(`The window has no page of ${product}.`);
    return page;
  }

  /** The product of the page of each request for the keyboard focus, in their order. */
  focusRequests(): readonly Product[] {
    return [...this.focused];
  }

  /** The test server of `product`. */
  site(product: Product): RecordingServer {
    const site = this.sites.get(product);
    if (site === undefined) throw new Error(`The window does not offer ${product}.`);
    return site;
  }

  /** Sends a POST from the page of `product` to the path, with this body. Resolves when the page has all of the response. */
  post(product: Product, path: string, body: string): Promise<void> {
    return ProductPageHarness.postFrom(this.page(product), path, {}, body);
  }
}
