import { WebContentsView, type BrowserWindow, type WebContents, type WindowOpenHandlerResponse } from "electron";
import { NavigationRule } from "./navigation-rule.ts";
import { PageClose } from "./page-close.ts";
import type { ProductStorage } from "./product-storage.ts";
import { SignInWindow } from "./sign-in-window.ts";
import { WebAddress } from "./web-address.ts";
import { ScreenPresentation, type WindowPresentation } from "./window-presentation.ts";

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
  /** How the windows of the app appear on screen. A sign-in window of the page appears in the same way. */
  readonly presentation: WindowPresentation;
  /**
   * In development, receives a message for each link that the page keeps out
   * of the app, for each sign-in window that the page opens or refuses, and
   * for each navigation that a sign-in window stops. A message has the host
   * only.
   */
  readonly log?: (message: string) => void;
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
 * - The page can open only one kind of new window: a sign-in window, for an
 *   http or https address on a sign-in host of its product (plan of more AI
 *   products, rule 13). It refuses each other new window, also a new window
 *   for the host of its product.
 * - Top-level navigations stay in the app only for the host of the AI product
 *   and its sign-in hosts.
 *
 * The page sends the http and https links that it keeps out of the app to
 * the default browser.
 *
 * The page keeps the sign-in windows that it opened. They close when the
 * page closes, and when the window of the page starts to close: see
 * `closeSignInWindows()`. After that, the page refuses each new sign-in
 * window, and does not send its address to the default browser.
 *
 * When the window of the page starts to close, and at the start of the
 * shutdown of the app, the page keeps its document as it is until it
 * closes: see `hold()`.
 */
export class ProductView {
  /** The empty page that loads before the AI product. */
  private static readonly blankPage = "about:blank";
  /** The most loads of the AI product in one `load()`. See `loadProduct()`. */
  private static readonly productLoads = 3;

  /** The host of the product and its sign-in hosts: the hosts of the top-level navigations of the page. */
  private readonly pageHosts: NavigationRule;
  /** The sign-in hosts of the product: the only hosts of a new window of the page, and of its sign-in windows. */
  private readonly signInHosts: NavigationRule;
  private readonly presentation: ScreenPresentation;
  private readonly contentsView: WebContentsView;
  /** The page of the view. A destroyed view has no page, so the page keeps it. */
  private readonly contents: WebContents;
  /** The sign-in windows of the page that are open. */
  private readonly signInWindows = new Set<SignInWindow>();
  /** True after the first call of `close()`. */
  private closing = false;
  /** True when the page opens no more sign-in windows: its window or the page closes. */
  private signInEnded = false;
  /** True after the start of the close of the window of the page, or of the shutdown of the app: see `hold()`. */
  private held = false;

  constructor(private readonly options: ProductViewOptions) {
    this.pageHosts = new NavigationRule([options.storage.product.host, ...options.signInHosts]);
    this.signInHosts = new NavigationRule(options.signInHosts);
    this.presentation = new ScreenPresentation(options.presentation);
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
    contents.setWindowOpenHandler(({ url }) => this.newWindow(url));
    contents.on("did-create-window", (window, { url }) => this.keepSignInWindow(window, url));
    this.pageHosts.apply(contents, (address) => this.keepOut(address, "blocked a navigation to"));
    // A held page keeps its document: see `hold()`.
    const hold = (navigation: { readonly isMainFrame: boolean; preventDefault(): void }): void => {
      if (this.held && navigation.isMainFrame) navigation.preventDefault();
    };
    contents.on("will-navigate", hold);
    contents.on("will-redirect", hold);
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
   *
   * After `hold()`, the page does not load the AI product again, and
   * the load resolves with no error, also when a load of the AI product
   * stopped.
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

  /** Closes the page, and resolves when the page is gone. Its sign-in windows close first. */
  async close(): Promise<void> {
    this.closing = true;
    await this.closeSignInWindows();
    await PageClose.close(this.contents);
  }

  /**
   * The window of the page starts to close (ticket T13), or the shutdown of
   * the app started: the quit, or the start of a new version (ticket ER15).
   * The page keeps its document as it is, so that the tap can still read the
   * bodies of its requests while the capture of the page ends. Call it before
   * the window of the page hides: a page can go to another page when it is
   * hidden.
   *
   * - The page stops each top-level navigation and redirect, also to the
   *   host of the AI product.
   * - It opens no new window, and sends no link to the default browser.
   * - It does not load the AI product again: not after a load that stopped,
   *   and not after a crash. See `load()`.
   * - Its sign-in windows close, as in `closeSignInWindows()`.
   *
   * The page stays open. Resolves when its sign-in windows are closed.
   */
  hold(): Promise<void> {
    this.held = true;
    return this.closeSignInWindows();
  }

  /**
   * Closes each sign-in window of the page at once, also when its page has a
   * `beforeunload` listener, because the window of the page starts to close
   * (plan of more AI products, rule 13). Then the page opens no new sign-in
   * window. Resolves when these windows are closed.
   */
  async closeSignInWindows(): Promise<void> {
    this.signInEnded = true;
    await Promise.all([...this.signInWindows].map((window) => window.close()));
  }

  /**
   * Loads the AI product at `url`. On Linux, after a crash, Chromium
   * sometimes stops this load before the page shows a document, and shows no
   * error page. Then the page stays on the empty page, and the load rejects
   * with ERR_FAILED. Only in this case, the page loads the AI product
   * again, up to `productLoads` loads in all. It does not load again when the
   * page shows an error page, loads another address, or crashed.
   *
   * After `hold()`, it does not start a load, and a load that fails gives no
   * error: the page closes soon.
   */
  private async loadProduct(url: string): Promise<void> {
    for (let load = 1; !this.held; load += 1) {
      try {
        await this.contents.loadURL(url);
        return;
      } catch (error) {
        if (this.held) return;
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

  /**
   * The answer to a new window that the page asks for. A window for an http
   * or https address on a sign-in host of the product opens as a sign-in
   * window, with the presentation of the app. When the page or its window
   * closes, the page refuses it, and its address does not go to the default
   * browser: the address of a sign-in can have the state of the sign-in.
   * Each other new window stays out of the app. After `hold()`, no address
   * goes to the default browser.
   */
  private newWindow(address: string): WindowOpenHandlerResponse {
    if (!this.signInHosts.allows(address)) {
      this.keepOut(address, "refused a new window for");
      return { action: "deny" };
    }
    if (this.signInEnded) {
      this.options.log?.(`Lucidio refused a sign-in window for ${WebAddress.hostForMessage(address)}, because its page closes.`);
      return { action: "deny" };
    }
    return { action: "allow", overrideBrowserWindowOptions: SignInWindow.windowOptions(this.presentation) };
  }

  /**
   * Keeps the window that Electron made for a sign-in window of the page,
   * until it closes. When the page or its window started to close after the
   * page asked for the window, the window closes at once.
   */
  private keepSignInWindow(window: BrowserWindow, address: string): void {
    if (this.signInEnded) {
      window.destroy();
      return;
    }
    const signIn = new SignInWindow(window, {
      signInHosts: this.signInHosts,
      presentation: this.presentation,
      refuseWindow: (url) => this.keepOut(url, "refused a new window for"),
      log: this.options.log,
    });
    this.signInWindows.add(signIn);
    void signIn.closed.then(() => this.signInWindows.delete(signIn));
    this.options.log?.(`Lucidio opened a sign-in window for ${WebAddress.hostForMessage(address)}.`);
  }

  /**
   * Keeps a link out of the app. An http or https link opens in the default
   * browser. After `hold()`, no link opens.
   */
  private keepOut(address: string, action: string): void {
    if (this.held) return;
    const url = WebAddress.parse(address);
    if (url === undefined) {
      this.options.log?.(`Lucidio ${action} an address that is not http or https.`);
      return;
    }
    this.options.externalLinks.open(url.href);
    this.options.log?.(`Lucidio ${action} ${url.host}, and sent the link to the default browser.`);
  }
}
