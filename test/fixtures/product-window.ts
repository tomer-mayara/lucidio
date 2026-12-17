import { randomUUID } from "node:crypto";
import { BaseWindow, type NativeImage, type Rectangle } from "electron";
import { AppWindow, type WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import { ProductView, type ExternalLinkOpener } from "../../src/lucidio-app/shell/product-view.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
import { FakeExternalLinkOpener } from "./fake-external-link-opener.ts";
import { Poll } from "./poll.ts";

/** The facts of a page of a product, other than its storage. */
export interface ProductPageOptions {
  /** The hosts, other than the host of the product, that its sign-in uses. The default is none. */
  readonly signInHosts?: readonly string[];
  /** Opens the links that the page keeps out of the app. The default is a fake default browser. */
  readonly externalLinks?: ExternalLinkOpener;
  /** Receives a message for each link that the page keeps out of the app. */
  readonly log?: (message: string) => void;
  /** How the window of the page and the sign-in windows of the page appear on screen. The default is `"hidden"`. */
  readonly presentation?: WindowPresentation;
}

export interface ProductWindowOptions extends ProductPageOptions {
  /** The app icon for the window on Linux and Windows. */
  readonly icon?: NativeImage;
  /** The products that the app offers, and the product that the window shows first. The default is none: the window has no product bar. */
  readonly products?: WindowProducts;
}

/**
 * A window of the app with one page of a product: the window shows the page,
 * and the page uses the storage of its product, as in the app. The window
 * has no `pages` option, so it makes no page of its own. Runs only in
 * Electron. The page loads nothing until the test calls `page.load()`. Close
 * the window when the test ends.
 */
export class ProductWindow {
  readonly page: ProductView;
  readonly window: AppWindow;

  constructor(storage: ProductStorage, options: ProductWindowOptions = {}) {
    this.page = ProductWindow.newPage(storage, options);
    this.window = new AppWindow({ icon: options.icon, presentation: options.presentation ?? "hidden", products: options.products });
    this.window.show(this.page);
  }

  /** The storage of a product at `product`, in a new partition in memory that no other test uses. */
  static newStorage(product: URL): ProductStorage {
    return new ProductStorage(`product-window-test-${randomUUID()}`, product);
  }

  /**
   * A new page of the product of `storage`, as the app makes it. The page is
   * in no window. By default, its sign-in windows are hidden: a test shows no
   * window and takes no focus.
   */
  static newPage(storage: ProductStorage, options: ProductPageOptions = {}): ProductView {
    return new ProductView({
      storage,
      signInHosts: options.signInHosts ?? [],
      externalLinks: options.externalLinks ?? new FakeExternalLinkOpener(),
      presentation: options.presentation ?? "hidden",
      log: options.log,
    });
  }

  /** The Electron window that has `page`. */
  static electronWindowOf(page: ProductView): BaseWindow {
    const window = BaseWindow.getAllWindows().find((each) => each.contentView.children.includes(page.view));
    if (window === undefined) throw new Error("No window has the page.");
    return window;
  }

  /**
   * Resolves when the Electron window that has `page` has laid out its menu
   * bar. On Linux, the window lays out its content a short time after it is
   * made: then the menu bar takes the top of the window, and the window makes
   * the page shorter (see `AppWindow`). Before that, the bounds of the page
   * are not final. When the menu bar is in place, the content of the window
   * is shorter than the window. On macOS, the menu bar is not in the window.
   */
  static async laidOut(page: ProductView): Promise<void> {
    const window = ProductWindow.electronWindowOf(page);
    if (process.platform !== "linux" || !window.isMenuBarVisible()) return;
    await Poll.until("menu bar at the top of the window", () =>
      window.getContentBounds().height < window.getBounds().height ? true : undefined,
    );
  }

  /** The bounds of the content of the Electron window that has `page`, relative to the window. */
  static contentOf(page: ProductView): Rectangle {
    const { width, height } = ProductWindow.electronWindowOf(page).getContentBounds();
    return { x: 0, y: 0, width, height };
  }

  /** Closes the window and its pages. Resolves when the pages are gone. */
  close(): Promise<void> {
    return this.window.close();
  }
}
