import { once } from "node:events";
import { WebContentsView, type WebContents } from "electron";
import type { ProductStorage } from "./product-storage.ts";
import { WebAddress } from "./web-address.ts";

/** Opens a link outside the app, in the employee's default browser. */
export interface ExternalLinkOpener {
  open(url: string): void;
}

export interface ProductViewOptions {
  /** The storage of the AI product. The page uses its session, and loads its address. */
  readonly storage: ProductStorage;
  /** The hosts, other than the host of the AI product, that its sign-in uses. Capital letters have no effect. */
  readonly signInHosts: readonly string[];
  /** Opens the links that the page keeps out of the app. */
  readonly externalLinks: ExternalLinkOpener;
  /** In development, receives a message for each link that the page keeps out of the app. */
  readonly log?: (message: string) => void;
}

/** A navigation that the page starts, as Electron gives it. */
interface Navigation {
  readonly url: string;
  readonly isMainFrame: boolean;
  preventDefault(): void;
}

/**
 * One page of an AI product, which a window shows (plan of more AI products,
 * rule 8). It wraps the page APIs of Electron and sets the window defaults
 * (browser capture plan, rule 15):
 *
 * - DevTools is off, because DevTools ends the debugger session of the app.
 * - The page uses the session of the storage of its product, which gives
 *   it no permission, except clipboard writing for the origin of the AI
 *   product.
 * - The page cannot open a new window.
 * - Top-level navigations stay in the app only for the host of the AI product
 *   and its sign-in hosts.
 *
 * The page sends the http and https links that it keeps out of the app to
 * the default browser.
 */
export class ProductView {
  /** The empty page that loads before the AI product. */
  private static readonly blankPage = "about:blank";
  /** The most loads of the AI product in one `load()`. See `loadProduct()`. */
  private static readonly productLoads = 3;

  private readonly allowedHosts: ReadonlySet<string>;
  private readonly contentsView: WebContentsView;
  /** The page of the view. A destroyed view has no page, so the page keeps it. */
  private readonly contents: WebContents;
  /** True after the first call of `close()`. */
  private closing = false;

  constructor(private readonly options: ProductViewOptions) {
    // A parsed address has its host in small letters. The traffic recorder also compares the hosts so.
    this.allowedHosts = new Set([options.storage.product.host, ...options.signInHosts.map((host) => host.toLowerCase())]);
    this.contentsView = new WebContentsView({
      webPreferences: {
        session: options.storage.session,
        devTools: false,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    const contents = this.contentsView.webContents;
    this.contents = contents;
    contents.setWindowOpenHandler(({ url }) => {
      this.keepOut(url, "refused a new window for");
      return { action: "deny" };
    });
    contents.on("will-navigate", (navigation) => this.checkNavigation(navigation));
    contents.on("will-redirect", (navigation) => this.checkNavigation(navigation));
  }

  /** The view of the page, which a window shows. Only the window changes its place and whether it is visible. */
  get view(): WebContentsView {
    return this.contentsView;
  }

  /** The page of the AI product. */
  get webContents(): WebContents {
    return this.contents;
  }

  /** True when the page is closed, or closes, for example because its window closed. */
  get isClosed(): boolean {
    return this.closing || this.contents.isDestroyed();
  }

  /**
   * Loads an empty page, `about:blank`, waits for `beforeProduct`, and then
   * loads the AI product. With the empty page, the page has a document, so
   * `beforeProduct` can enable a debugger domain before the AI product
   * loads. Then it clears the history, so that the page cannot go back to
   * the empty page. Rejects when `beforeProduct` rejects, or when the AI
   * product does not load. When the load of the AI product stops before the
   * page shows it, the page loads it again: see `loadProduct()`.
   *
   * The page loads `address` if it is on the origin of the AI product, for
   * example the address that the page had before a crash. Else, and when
   * there is no address, it loads the address of the product.
   */
  async load(beforeProduct?: () => Promise<void>, address?: string): Promise<void> {
    const { contents } = this;
    await contents.loadURL(ProductView.blankPage);
    await beforeProduct?.();
    try {
      await this.loadProduct(this.productAddress(address));
    } finally {
      if (!contents.isDestroyed()) contents.navigationHistory.clear();
    }
  }

  /** Closes the page, and resolves when the page is gone. */
  async close(): Promise<void> {
    this.closing = true;
    const { contents } = this;
    if (contents.isDestroyed()) return;
    const destroyed = once(contents, "destroyed");
    contents.close();
    await destroyed;
  }

  /**
   * Loads the AI product at `url`. On Linux, after a crash, Chromium
   * sometimes stops this load before the page shows a document, and shows no
   * error page. Then the page stays on the empty page, and the load rejects
   * with ERR_FAILED. Only in this case, the page loads the AI product
   * again, up to `productLoads` loads in all. It does not load again when the
   * page shows an error page, loads another address, or crashed.
   */
  private async loadProduct(url: string): Promise<void> {
    for (let load = 1; ; load += 1) {
      try {
        await this.contents.loadURL(url);
        return;
      } catch (error) {
        if (load >= ProductView.productLoads || !this.staysOnBlankPage()) throw error;
      }
    }
  }

  /** True when the page shows the empty page, and loads nothing. */
  private staysOnBlankPage(): boolean {
    const { contents } = this;
    return (
      !contents.isDestroyed() &&
      !contents.isCrashed() &&
      !contents.isLoading() &&
      contents.getURL() === ProductView.blankPage
    );
  }

  /** The address if it is on the origin of the AI product, or else the address of the product. */
  private productAddress(address: string | undefined): string {
    const { product } = this.options.storage;
    const url = WebAddress.parse(address);
    return url?.origin === product.origin ? url.href : product.href;
  }

  private checkNavigation(navigation: Navigation): void {
    if (!navigation.isMainFrame || this.allowsNavigation(navigation.url)) return;
    navigation.preventDefault();
    this.keepOut(navigation.url, "blocked a navigation to");
  }

  private allowsNavigation(address: string): boolean {
    const url = WebAddress.parse(address);
    return url !== undefined && this.allowedHosts.has(url.host);
  }

  /** Keeps a link out of the app. An http or https link opens in the default browser. */
  private keepOut(address: string, action: string): void {
    const url = WebAddress.parse(address);
    if (url === undefined) {
      this.options.log?.(`Lucidio ${action} an address that is not http or https.`);
      return;
    }
    this.options.externalLinks.open(url.href);
    this.options.log?.(`Lucidio ${action} ${url.host}, and sent the link to the default browser.`);
  }
}
