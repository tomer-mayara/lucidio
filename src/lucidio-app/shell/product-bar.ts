import { WebContentsView, session, type Session, type WebContents } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import { PageClose } from "./page-close.ts";
import { ProductBarPage, type BarProduct } from "./product-bar-page.ts";

export interface ProductBarOptions {
  /** The products that the app offers, in their order. */
  readonly products: readonly BarProduct[];
  /** The product that the bar marks first. */
  readonly selected: Product;
  /** Gets the ID of the product of each click on a link of the bar, also on the link of the selected product. */
  readonly select: (product: Product) => void;
}

/**
 * The product bar of a window (plan of more AI products, rule 7). It wraps
 * the page APIs of Electron for the page of `ProductBarPage`:
 *
 * - The page has no script and no preload, and has no developer tools.
 * - It uses a session of its own, in memory only, which refuses each
 *   permission. The page of a product does not use this session.
 * - A click on a link is a navigation. The bar stops it, and gives a
 *   selection with the ID of the product of the link. A click with Cmd or
 *   with the middle button asks for a new window. The bar refuses the
 *   window, and gives a selection in the same way. The bar stops each other
 *   navigation, for example to a file that the employee drops on the bar.
 * - After each selection, the bar loads its page again, with the selected
 *   product marked. Thus the bar needs no message channel to the main
 *   process. A selection in another place, for example in the menu of the
 *   app, marks the product in the same way: see `mark()`.
 * - When the page stops, for example after a crash of its process, the bar
 *   loads it again.
 */
export class ProductBar {
  /** The height of the bar at the top of a window, in pixels. */
  static readonly height = 40;
  /** The partition of the session of the bars. With no `persist:`, the session is only in memory. */
  private static readonly partition = "lucidio-product-bar";

  private readonly page: ProductBarPage;
  private readonly contentsView: WebContentsView;
  /** The page of the bar. A destroyed view has no page, so the bar keeps it. */
  private readonly contents: WebContents;
  /** The product that the page of the bar marks. */
  private selected: Product;
  /** True after the first call of `close()`. */
  private closing = false;

  constructor(private readonly options: ProductBarOptions) {
    this.page = new ProductBarPage(options.products);
    this.selected = options.selected;
    this.contentsView = new WebContentsView({
      webPreferences: {
        session: ProductBar.session(),
        javascript: false,
        devTools: false,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    const contents = this.contentsView.webContents;
    this.contents = contents;
    contents.on("will-navigate", (navigation) => {
      navigation.preventDefault();
      this.selectLink(navigation.url);
    });
    contents.setWindowOpenHandler(({ url }) => {
      this.selectLink(url);
      return { action: "deny" };
    });
    contents.on("render-process-gone", () => this.loadAgain());
  }

  /** The view of the bar, which a window shows. Only the window changes its place. */
  get view(): WebContentsView {
    return this.contentsView;
  }

  /** Loads the page of the bar, with the selected product marked. */
  async load(): Promise<void> {
    await this.contents.loadURL(this.page.address(this.selected));
  }

  /**
   * Marks `product` after a selection in another place than the bar, for
   * example in the menu of the app, and loads the page of the bar again. It
   * changes only which link the bar marks. Does nothing when the bar marks
   * the product already, for example after a click on its link: then the
   * bar has loaded its page again at the click. Does nothing for a product
   * that the bar does not have.
   */
  mark(product: Product): void {
    if (product === this.selected || !this.options.products.some(({ id }) => id === product)) return;
    this.selected = product;
    this.loadAgain();
  }

  /** Closes the page of the bar, and resolves when the page is gone. */
  async close(): Promise<void> {
    this.closing = true;
    await PageClose.close(this.contents);
  }

  /** Gives a selection when `address` is a link of the bar, and then loads the page again with the product marked. */
  private selectLink(address: string): void {
    const product = this.page.productOf(address);
    if (product === undefined) return;
    this.selected = product;
    this.loadAgain();
    this.options.select(product);
  }

  /** Loads the page of the bar again, if the bar is not closed. */
  private loadAgain(): void {
    if (this.closing || this.contents.isDestroyed()) return;
    // A load stops when a next load starts, for example after two quick clicks. The next load shows the page.
    this.load().catch(() => undefined);
  }

  /** The session of the bars, with no permission. Electron keeps the permission rule on the session. */
  private static session(): Session {
    const barSession = session.fromPartition(ProductBar.partition);
    barSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    barSession.setPermissionCheckHandler(() => false);
    return barSession;
  }
}
