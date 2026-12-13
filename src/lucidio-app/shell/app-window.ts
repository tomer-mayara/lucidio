import { BaseWindow, type BaseWindowConstructorOptions, type NativeImage } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import type { WindowWithPages } from "./app-windows.ts";
import type { OfferedProduct } from "./launch-settings.ts";
import { ProductBar } from "./product-bar.ts";
import type { ProductView } from "./product-view.ts";
import { type ProductPages, WindowPages } from "./window-pages.ts";

/**
 * How the window appears on screen:
 * - `normal`: visible and focused, for the employee. A page that the employee selects gets the keyboard focus.
 * - `background`: visible, transparent, without focus or mouse events, for automated browser tests. The window never
 *   asks for the focus.
 * - `hidden`: never shown, for headless tests. The window never asks for the focus.
 */
export type WindowPresentation = "normal" | "background" | "hidden";

/** The AI products that the app offers, in their order. */
export interface WindowProducts {
  /** The products that the app offers, in their order, each with the address of its page in this run. */
  readonly offered: readonly OfferedProduct[];
}

export interface AppWindowOptions {
  /** The app icon for the window on Linux and Windows. */
  readonly icon?: NativeImage;
  /** How the window appears on screen. The default is `"normal"`. */
  readonly presentation?: WindowPresentation;
  /**
   * The products that the app offers. With more than one, the window has a
   * product bar (plan of more AI products, rule 7). The default is none: the
   * window has no bar.
   */
  readonly products?: WindowProducts;
  /**
   * Makes the page of a product, and its capture, and keeps the product that
   * the employee selected last. With `products`, the window shows that
   * product at once, and each product that the employee selects in the bar
   * (rule 5). The default is none: then the window shows only the pages that
   * `show()` gets, the bar marks the first product, and a selection in the
   * bar only marks the product.
   */
  readonly pages?: ProductPages<ProductView>;
}

/**
 * One window of the app (plan of more AI products, "Windows, the product bar
 * and pages"). It wraps the window APIs of Electron. It has its pages, and
 * shows one of them. A page that is not visible keeps its document and its
 * capture. When the app offers more than one product, the window has a
 * product bar at the top, and the visible page fills the rest of the window.
 * Else the visible page fills the window. The views keep these places after
 * a change of the size of the window. When the window closes, it first ends
 * the capture of its pages, as at quit, and then closes each of its pages and
 * its bar (rule 9, ticket T13). The event log stays open for the other
 * windows.
 *
 * The window makes the page of a product at the first selection of the
 * product, and then only shows it: see `WindowPages`. The title of the
 * window is the name of the product that it shows (ticket T12). On macOS, the
 * Window menu lists each window by its title. The title of a page does not
 * change it. After a selection in a
 * `normal` window, the page gets the keyboard focus, so that the employee can
 * type in it, and Reload and the zoom items of the menu act on it, not on the
 * bar. A window in the `background` or `hidden` does not give the focus to a
 * page, because that also asks for the focus of the window.
 */
export class AppWindow implements WindowWithPages {
  /**
   * Resolves when the first load of the page that the window shows first has
   * ended. Never rejects. A window with no `pages` option shows no page at
   * its start: then it is resolved at once.
   */
  readonly started: Promise<void>;
  private readonly window: BaseWindow;
  /** How the window appears on screen. Only a `normal` window gives the keyboard focus to its pages. */
  private readonly presentation: WindowPresentation;
  /** The products that the app offers, in their order. None when the window has no `products` option. */
  private readonly offered: readonly OfferedProduct[];
  /** The pages of the window, in the order of their first `show()`. */
  private readonly pages: ProductView[] = [];
  /** The product bar, or undefined when the app offers only one product. */
  private readonly bar: ProductBar | undefined;
  /** The page of each product that the employee selected, or undefined when the window has no `pages` option. */
  private readonly selection: WindowPages<ProductView> | undefined;
  /** Resolves when the window is closed, and each of its pages is gone. */
  private readonly closed: Promise<void>;
  /** True after the first "close" event of the window. Then the window does not stop a close again. */
  private closeStarted = false;
  /** The end of the capture of the pages that the close started, or undefined when the close started no end. */
  private captureEnd: Promise<void> | undefined;

  constructor(options: AppWindowOptions = {}) {
    const presentation = options.presentation ?? "normal";
    this.presentation = presentation;
    this.offered = options.products?.offered ?? [];
    this.window = new BaseWindow({
      width: 1280,
      height: 860,
      title: "Lucidio",
      ...(options.icon === undefined ? {} : { icon: options.icon }),
      ...AppWindow.presentationOptions(presentation),
    });
    this.selection =
      options.products === undefined || options.pages === undefined
        ? undefined
        : new WindowPages(options.products.offered, options.pages, { show: (page) => this.show(page), focus: (page) => this.focus(page) });
    this.bar = AppWindow.barFor(options.products, this.selection?.first, (product) => void this.select(product));
    if (this.bar !== undefined) {
      this.window.contentView.addChildView(this.bar.view);
      this.fitBar(this.bar);
      // The page of the bar is in its address, so its load does not wait for the network. The load stops only when
      // the bar closes, or loads its page again, before the end of the load. Then no other step needs the page.
      this.bar.load().catch(() => undefined);
    }
    // The content view has the bar and the pages. It changes its bounds when the window lays it out: after a
    // change of the size of the window, and on Linux also a short time after the window is made, when the menu
    // bar takes the top of the window. The size of the window does not change then.
    this.window.contentView.on("bounds-changed", () => this.fitViews());
    // On macOS the content view also changes its bounds for each change of the size of the window. No test
    // shows this on Linux, so the window also fits its views on "resize". The two read the same size.
    this.window.on("resize", () => this.fitViews());
    // The employee closes the window, or the app quits. The capture of the pages ends before the pages close.
    this.window.on("close", (event) => this.startClose(event));
    // A BaseWindow does not close the pages of its views.
    this.closed = new Promise((resolve) => {
      this.window.once("closed", () => resolve(this.closePages()));
    });
    if (presentation === "background") {
      // Keep focusable at its default so Linux Xvfb without a window manager has no X11 input quirks.
      this.window.setIgnoreMouseEvents(true);
      this.window.showInactive();
    }
    // The window shows the product that the employee selected last (rule 5). This is not a selection of the employee.
    if (this.selection !== undefined) this.showTitle(this.selection.first);
    this.started = this.selection?.start() ?? Promise.resolve();
  }

  /** True from the start of the close of the window, also while the capture of its pages still ends (ticket T13). */
  get isClosing(): boolean {
    return this.closeStarted || this.window.isDestroyed();
  }

  /**
   * The selection of the employee, in the product bar or in the menu of the
   * app (ticket T11): the bar marks `product`, the window shows its page, and
   * the title of the window is the name of the product. In a `normal`
   * window, the page gets the keyboard focus. The first
   * selection of a product makes its page, opens its capture, and loads the
   * page. A later selection only shows the page. Each selection saves the
   * product as the product that the employee selected last (ticket T10).
   * Resolves when the first load of the page has ended. Never rejects. Does
   * nothing when the window closes or is closed: then no page and no capture
   * starts after the end of the capture of the window. A window with no
   * `pages` option only marks the product.
   */
  async select(product: Product): Promise<void> {
    if (this.isClosing) return;
    this.bar?.mark(product);
    if (this.selection === undefined) return;
    this.showTitle(product);
    await this.selection.select(product);
  }

  /**
   * Calls `listener` each time the window gets the focus, and at once when
   * the window has the focus now. A `normal` window gets the focus in its
   * constructor, but Electron 45.5.0 sends the "focus" event in a later task
   * (`BaseWindow::OnWindowFocus()` calls `EmitEventSoon()`), and a caller can
   * wait before it calls `onFocus`. A window in the `background` or `hidden`
   * never asks for the focus.
   */
  onFocus(listener: () => void): void {
    this.window.on("focus", listener);
    if (!this.window.isDestroyed() && this.window.isFocused()) listener();
  }

  /** Calls `listener` when the window has closed. */
  onClosed(listener: () => void): void {
    this.window.once("closed", listener);
  }

  /**
   * Shows `page`, and hides the other pages of the window. The first
   * `show()` of a page makes it a page of the window.
   */
  show(page: ProductView): void {
    if (!this.pages.includes(page)) {
      this.pages.push(page);
      this.window.contentView.addChildView(page.view);
      this.fit(page);
    }
    for (const each of this.pages) each.view.setVisible(each === page);
  }

  /**
   * Closes the window as the employee does: the capture of its pages ends
   * first, and then the window closes each of its pages. Resolves when the
   * pages are gone. When the close started already, only waits for it.
   */
  async close(): Promise<void> {
    if (!this.closeStarted && !this.window.isDestroyed()) this.window.close();
    await this.closed;
  }

  /**
   * The start of the close of the window: the employee closes it, or
   * Electron closes it at a quit (plan of more AI products, rule 9, ticket
   * T13). While the capture of its pages still has to end, the window stops
   * this close and goes out of view. The capture of each page ends, as at
   * quit, and the reader of each page writes the lines that it holds. The
   * pages stay open meanwhile, so that the tap can still read their bodies.
   * Then the window closes, and closes its pages.
   *
   * In Electron, a window that stops its close also stops the quit of the
   * app. Thus the window stops its close one time only, and never when the
   * capture of its pages has ended: at a quit, the capture of the app ends
   * the capture of each page before Electron closes the windows. A second
   * close while the capture still ends closes the window, but the pages
   * still close only after the end of their capture.
   */
  private startClose(event: { preventDefault(): void }): void {
    if (this.closeStarted) return;
    this.closeStarted = true;
    const ending = this.selection?.endCapture();
    if (ending === undefined) return;
    this.captureEnd = ending;
    event.preventDefault();
    this.window.hide();
    void ending.then(() => {
      if (!this.window.isDestroyed()) this.window.close();
    });
  }

  /**
   * Gives the keyboard focus to `page` in a `normal` window. A click in the
   * bar takes the focus to the bar, and a show of the page does not move it.
   * On macOS and Linux the focus of a page also asks for the focus of its
   * window, so a window in the `background` or `hidden` does nothing.
   */
  private focus(page: ProductView): void {
    if (this.presentation === "normal") page.webContents.focus();
  }

  /**
   * Makes the name of `product` the title of the window. A product that the
   * app does not offer changes nothing, as its selection does. Electron
   * keeps this title: a page in a view does not change it.
   */
  private showTitle(product: Product): void {
    const shown = this.offered.find((each) => each.product.id === product);
    if (shown !== undefined) this.window.setTitle(shown.product.name);
  }

  /** Closes each page and the bar, after the end of the capture of the pages that the close started. */
  private async closePages(): Promise<void> {
    await this.captureEnd;
    await Promise.all([...this.pages.map((page) => page.close()), this.bar?.close()]);
  }

  private fitViews(): void {
    if (this.window.isDestroyed()) return;
    if (this.bar !== undefined) this.fitBar(this.bar);
    for (const page of this.pages) this.fit(page);
  }

  /** Puts the bar at the top of the content view, with the width of the content view. */
  private fitBar(bar: ProductBar): void {
    const { width } = this.window.contentView.getBounds();
    bar.view.setBounds({ x: 0, y: 0, width, height: ProductBar.height });
  }

  /**
   * Makes the page fill the content view of the window, below the bar if the
   * window has one. The bounds of a view are relative to the content view. A
   * change of the bounds of a view does not change the bounds of the content
   * view, so it does not start a new fit.
   */
  private fit(page: ProductView): void {
    const { width, height } = this.window.contentView.getBounds();
    const top = this.bar === undefined ? 0 : ProductBar.height;
    page.view.setBounds({ x: 0, y: top, width, height: Math.max(height - top, 0) });
  }

  /**
   * The product bar of a window, when the app offers more than one product.
   * It marks `first`, the product that the window shows first, or the first
   * product that the app offers when the window shows no product. The bar
   * gives each selection to `select`.
   */
  private static barFor(products: WindowProducts | undefined, first: Product | undefined, select: (product: Product) => void): ProductBar | undefined {
    if (products === undefined || products.offered.length < 2) return undefined;
    const offered = products.offered.map(({ product }) => product);
    return new ProductBar({ products: offered, selected: first ?? offered[0].id, select });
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
