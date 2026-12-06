import { once } from "node:events";
import {
  BaseWindow,
  session,
  WebContentsView,
  type BaseWindowConstructorOptions,
  type NativeImage,
  type Session,
  type WebContents,
} from "electron";
import { WebAddress } from "./web-address.ts";

/** Opens a link outside the app, in the employee's default browser. */
export interface ExternalLinkOpener {
  open(url: string): void;
}

/**
 * How the window appears on screen:
 * - `normal`: visible and focused, for the employee.
 * - `background`: visible, transparent, without focus or mouse events, for automated browser tests.
 * - `hidden`: never shown, for headless tests.
 */
export type WindowPresentation = "normal" | "background" | "hidden";

export interface VendorWindowOptions {
  /** The start page of the AI product. Its origin is the origin of the AI product. */
  readonly product: URL;
  /** The hosts, other than the host of the AI product, that its sign-in uses. */
  readonly signInHosts: readonly string[];
  /** The storage partition of the page. */
  readonly partition: string;
  /** Opens the links that the window keeps out of the app. */
  readonly externalLinks: ExternalLinkOpener;
  /** The app icon for the window on Linux and Windows. */
  readonly icon?: NativeImage;
  /** How the window appears on screen. The default is `"normal"`. */
  readonly presentation?: WindowPresentation;
  /** In development, receives a message for each link that the window keeps out of the app. */
  readonly log?: (message: string) => void;
}

/** A navigation that the page starts, as Electron gives it. */
interface Navigation {
  readonly url: string;
  readonly isMainFrame: boolean;
  preventDefault(): void;
}

/**
 * The app window that shows the AI product. It wraps the window APIs of
 * Electron and sets the window defaults:
 *
 * - DevTools is off, because DevTools ends the debugger session of the app.
 * - The page gets no permission, except clipboard writing for the origin of
 *   the AI product. Its Copy button needs this permission.
 * - The page cannot open a new window.
 * - Top-level navigations stay in the app only for the host of the AI product
 *   and its sign-in hosts.
 *
 * The window sends the http and https links that it keeps out of the app to
 * the default browser.
 */
export class VendorWindow {
  private static readonly clipboardWrite = "clipboard-sanitized-write";
  /** The empty page that loads before the AI product. */
  private static readonly blankPage = "about:blank";
  /** The most loads of the AI product in one `load()`. See `loadProduct()`. */
  private static readonly productLoads = 3;

  private readonly allowedHosts: ReadonlySet<string>;
  private readonly window: BaseWindow;
  private readonly view: WebContentsView;
  /** The page of the view. A destroyed view has no page, so the window keeps it. */
  private readonly contents: WebContents;

  constructor(private readonly options: VendorWindowOptions) {
    this.allowedHosts = new Set([options.product.host, ...options.signInHosts]);
    this.view = new WebContentsView({
      webPreferences: {
        session: this.pageSession(),
        devTools: false,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    const contents = this.view.webContents;
    this.contents = contents;
    contents.setWindowOpenHandler(({ url }) => {
      this.keepOut(url, "refused a new window for");
      return { action: "deny" };
    });
    contents.on("will-navigate", (navigation) => this.checkNavigation(navigation));
    contents.on("will-redirect", (navigation) => this.checkNavigation(navigation));

    const presentation = options.presentation ?? "normal";
    this.window = new BaseWindow({
      width: 1280,
      height: 860,
      title: "Lucidio",
      ...(options.icon === undefined ? {} : { icon: options.icon }),
      ...VendorWindow.presentationOptions(presentation),
    });
    this.window.contentView.addChildView(this.view);
    this.fitViewToWindow();
    this.window.on("resize", () => this.fitViewToWindow());
    // A BaseWindow does not close the page of its view.
    this.window.on("closed", () => contents.close());
    if (presentation === "background") {
      // Keep focusable at its default so Linux Xvfb without a window manager has no X11 input quirks.
      this.window.setIgnoreMouseEvents(true);
      this.window.showInactive();
    }
  }

  /** The page of the AI product. */
  get webContents(): WebContents {
    return this.contents;
  }

  /** True when the window is closed. Then its page closes, or is closed. */
  get isClosed(): boolean {
    // Electron marks a window as destroyed before it emits "closed".
    return this.window.isDestroyed();
  }

  /**
   * Loads an empty page, `about:blank`, waits for `beforeProduct`, and then
   * loads the AI product. With the empty page, the page has a document, so
   * `beforeProduct` can enable a debugger domain before the AI product
   * loads. Then it clears the history, so that the page cannot go back to
   * the empty page. Rejects when `beforeProduct` rejects, or when the AI
   * product does not load. When the load of the AI product stops before the
   * page shows it, the window loads it again: see `loadProduct()`.
   *
   * The page loads `address` if it is on the origin of the AI product, for
   * example the address that the page had before a crash. Else, and when
   * there is no address, it loads the start page.
   */
  async load(beforeProduct?: () => Promise<void>, address?: string): Promise<void> {
    const { contents } = this;
    await contents.loadURL(VendorWindow.blankPage);
    await beforeProduct?.();
    try {
      await this.loadProduct(this.productAddress(address));
    } finally {
      if (!contents.isDestroyed()) contents.navigationHistory.clear();
    }
  }

  /** Closes the window, and resolves when the page is gone. */
  async close(): Promise<void> {
    const { contents } = this;
    if (contents.isDestroyed()) return;
    const destroyed = once(contents, "destroyed");
    if (this.window.isDestroyed()) contents.close();
    else this.window.close();
    await destroyed;
  }

  /**
   * Loads the AI product at `url`. On Linux, after a crash, Chromium
   * sometimes stops this load before the page shows a document, and shows no
   * error page. Then the page stays on the empty page, and the load rejects
   * with ERR_FAILED. Only in this case, the window loads the AI product
   * again, up to `productLoads` loads in all. It does not load again when the
   * page shows an error page, loads another address, or crashed.
   */
  private async loadProduct(url: string): Promise<void> {
    for (let load = 1; ; load += 1) {
      try {
        await this.contents.loadURL(url);
        return;
      } catch (error) {
        if (load >= VendorWindow.productLoads || !this.staysOnBlankPage()) throw error;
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
      contents.getURL() === VendorWindow.blankPage
    );
  }

  /** The address if it is on the origin of the AI product, or else the start page. */
  private productAddress(address: string | undefined): string {
    const url = WebAddress.parse(address);
    return url?.origin === this.options.product.origin ? url.href : this.options.product.href;
  }

  /** The storage of the page, which refuses all permissions except one. */
  private pageSession(): Session {
    const pageSession = session.fromPartition(this.options.partition);
    pageSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
      callback(this.allowsPermission(permission, details.requestingUrl)),
    );
    pageSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
      this.allowsPermission(permission, requestingOrigin),
    );
    return pageSession;
  }

  private allowsPermission(permission: string, requestingAddress: string): boolean {
    return (
      permission === VendorWindow.clipboardWrite &&
      WebAddress.parse(requestingAddress)?.origin === this.options.product.origin
    );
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

  private fitViewToWindow(): void {
    const { width, height } = this.window.getContentBounds();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }

  private static presentationOptions(presentation: WindowPresentation): BaseWindowConstructorOptions {
    switch (presentation) {
      case "normal":
        return {};
      case "hidden":
        return { show: false };
      case "background":
        return { show: false, opacity: 0, hasShadow: false, skipTaskbar: true };
    }
  }
}
