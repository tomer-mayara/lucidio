import type { TestContext } from "node:test";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { AppWindow } from "../../src/lucidio-app/shell/app-window.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import type { PageCaptures } from "../../src/lucidio-app/shell/window-pages.ts";
import { ProductPageHarness } from "./product-page-harness.ts";
import { ProductWindow } from "./product-window.ts";
import { RecordingServer } from "./signed-in-requests-harness.ts";
import type { TestWebProduct } from "./test-web-product.ts";

/**
 * A window of the app that offers test products, as `main.ts` opens it: the
 * window makes the page of a product at the first selection of the product,
 * and the capture of the app makes the session of the page (plan of more AI
 * products, rule 5). Runs only in Electron. Each product is a local
 * `RecordingServer` with a start page. The window is in the background: it
 * is on screen, so that only a page that it does not show is not visible.
 * The window and the servers close when the test ends.
 */
export class SelectionWindow {
  private constructor(
    private readonly window: AppWindow,
    private readonly sites: ReadonlyMap<Product, RecordingServer>,
    /** The page of each product that the window made, by the ID of the product. */
    private readonly pages: ReadonlyMap<Product, ProductView>,
  ) {}

  /**
   * Opens a window that offers `products`, in their order, with `capture`.
   * The window shows the first product. Resolves when its page has loaded.
   * `reportError` gets each console error of the window.
   */
  static async open(
    t: TestContext,
    capture: PageCaptures<ProductView>,
    products: readonly [TestWebProduct, ...TestWebProduct[]],
    reportError: (message: string, error?: unknown) => void,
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
    const window = new AppWindow({
      presentation: "background",
      products: { offered, selected: products[0].id },
      pages: {
        newPage: ({ product, address }) => {
          const page = ProductWindow.newPage(new ProductStorage(product.partition, address), { signInHosts: product.signInHosts });
          pages.set(product.id, page);
          return page;
        },
        capture,
        reportError,
      },
    });
    // At once, so that the window also closes when the start of the test fails: the tests after it share the Electron app.
    t.after(() => window.close());
    const selection = new SelectionWindow(window, sites, pages);
    await selection.select(products[0].id);
    return selection;
  }

  /** Selects `product`, as a click on its name in the bar does. Resolves when the page of the product has loaded. */
  select(product: Product): Promise<void> {
    return this.window.select(product);
  }

  /** The page of `product`. Throws when the window has no page of the product. */
  page(product: Product): ProductView {
    const page = this.pages.get(product);
    if (page === undefined) throw new Error(`The window has no page of ${product}.`);
    return page;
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
