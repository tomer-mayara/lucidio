import { BaseWindow, type NativeImage, type WebContents } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import type { WindowWithPages } from "./app-windows.ts";
import type { OfferedProduct } from "./launch-settings.ts";
import type { MacApps } from "./mac-app-launch.ts";
import { ProductBar } from "./product-bar.ts";
import { ProductBarPage } from "./product-bar-page.ts";
import type { ProductView } from "./product-view.ts";
import { type ProductPages, WindowPages } from "./window-pages.ts";
import { ScreenPresentation, type WindowPresentation } from "./window-presentation.ts";

/** The choices available in the title bar. */
export interface WindowProducts {
  /** Web products in display order, each with the address of its page in this run. */
  readonly offered: readonly OfferedProduct[];
  readonly macApps?: MacApps;
  readonly recordsTraffic?: boolean;
}

export interface AppWindowOptions {
  /** The app icon for the window on Linux and Windows. */
  readonly icon?: NativeImage;
  /** How the window appears on screen. The default is `"normal"`. */
  readonly presentation?: WindowPresentation;
  /** The default is no products and no bar. */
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
 * capture. The page fills the window or the space below the title row.
 * Opening the picker extends the title view over the page without moving it.
 * Resizing the window preserves this layout. When the window closes, it first ends
 * the capture of its pages, as at quit, and then closes each of its pages and
 * its bar (rule 9, ticket T13). The event log stays open for the other
 * windows. The sign-in windows of its pages close at the start of the close
 * (rule 13, ticket T26). From the start of the close, each of its pages keeps
 * its document until it closes. At the start of the shutdown of the app, the
 * window goes out of view in the same way, its pages keep their documents,
 * and it takes no more commands (ticket ER15).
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
 *
 * When a part of a new window cannot be made, for example its bar, or the
 * page of the product that it shows first, or when the window cannot attach
 * that page, the constructor removes the Electron window, and closes its bar
 * and that page. Then it throws: the window cannot open (ticket ER16). See
 * `AppWindows`.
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
  private readonly presentation: ScreenPresentation;
  /** The products that the app offers, in their order. None when the window has no `products` option. */
  private readonly offered: readonly OfferedProduct[];
  /** The pages of the window, in the order of their first `show()`. */
  private readonly pages: ProductView[] = [];
  private readonly bar: ProductBar | undefined;
  /** The page of each product that the employee selected, or undefined when the window has no `pages` option. */
  private readonly selection: WindowPages<ProductView> | undefined;
  /** Resolves when the window is closed, and each of its pages is gone. */
  private readonly closed: Promise<void>;
  /** True after the first "close" event of the window. Then the window does not stop a close again. */
  private closeStarted = false;
  /** True after the start of the shutdown of the app (ticket ER15). Then the window takes no more commands. */
  private quitStarted = false;
  /** The end of the capture of the pages that the close started, or undefined when the close started no end. */
  private captureEnd: Promise<void> | undefined;

  constructor(options: AppWindowOptions = {}) {
    const presentation = new ScreenPresentation(options.presentation ?? "normal");
    this.presentation = presentation;
    this.offered = options.products?.offered ?? [];
    const macApps = options.products?.macApps;
    const hasBar = ProductBarPage.hasPicker(this.offered.length, macApps?.offered.length, options.products?.recordsTraffic);
    this.window = new BaseWindow({
      width: 1280,
      height: 860,
      title: "Lucidio",
      ...(hasBar && process.platform === "darwin" ? { titleBarStyle: "hidden", trafficLightPosition: { x: 13, y: 12 } } : {}),
      ...(options.icon === undefined ? {} : { icon: options.icon }),
      ...presentation.windowOptions(),
    });
    // A BaseWindow does not close the pages of its views. At once, so that the window also closes what it made when the
    // rest of its start throws.
    this.closed = new Promise((resolve) => {
      this.window.once("closed", () => resolve(this.closePages()));
    });
    try {
      this.selection =
        options.products === undefined || options.pages === undefined
          ? undefined
          : new WindowPages(options.products.offered, options.pages, {
              show: (page, product) => this.showProduct(page, product),
              focus: (page) => this.focus(page.webContents),
              isClosing: () => this.isClosing,
            });
      if (hasBar) {
        const products = this.offered.map(({ product }) => product);
        this.bar = new ProductBar({
          products,
          macApps,
          selected: this.selection?.first ?? products[0].id,
          initiallyPinned: this.selection?.initiallyPinned,
          onPinChange: (pinned) => this.selection?.setSwitcherPinned(pinned),
          select: (product) => void this.select(product),
          onOpenChange: () => this.fitBar(),
          focusAlert: () => {
            if (this.bar && this.window.isFocused()) this.focus(this.bar.view.webContents);
          },
          pageHasFocus: () => this.visiblePage?.webContents.isFocused() === true,
          returnToPage: () => this.returnToPage(),
          reportError: options.pages?.reportError,
          isClosing: () => this.isClosing,
        });
        this.window.contentView.addChildView(this.bar.view);
        this.fitBar();
        this.window.on("blur", () => this.bar?.dismissOverlay());
        void this.bar.load();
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
      presentation.showNew(this.window);
      // The window shows the product that the employee selected last (rule 5). This is not a selection of the employee.
      // Its title is the name of the product from the time that the page of the product exists.
      this.started = this.selection?.start() ?? Promise.resolve();
    } catch (error) {
      // The window cannot open, for example because its bar, or the page of its first product, cannot be made (ticket
      // ER16). The window removes what it made: Electron emits "closed" for a destroyed window, and then the window
      // closes its pages and its bar.
      this.window.destroy();
      throw error;
    }
  }

  /**
   * True from the start of the close of the window, also while the capture
   * of its pages still ends (ticket T13), and from the start of the shutdown
   * of the app (ticket ER15).
   */
  get isClosing(): boolean {
    return this.closeStarted || this.quitStarted || this.window.isDestroyed();
  }

  /** Move focus on the View command. Waiting for the bar to load could take focus back after a selection. */
  openPicker(): void {
    if (this.isClosing || this.bar === undefined) return;
    this.bar.openPicker();
    if (this.bar.isOpen) this.focus(this.bar.view.webContents);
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
   * nothing when the window closes or is closed, and after the start of the
   * shutdown of the app: then no page and no capture starts after the end of
   * the capture of the window, and no choice is saved. A window with no
   * `pages` option only marks the product.
   *
   * The bar, the title and the saved choice change only after the window
   * shows the page of the product. When the page cannot be made, or the
   * window cannot attach it, the window writes a console error, closes that
   * page if it exists, and keeps the product that it showed: the bar marks
   * it again and closes the picker, and its page gets the keyboard focus
   * again (ticket ER16). See `WindowPages`.
   */
  async select(product: Product): Promise<void> {
    if (this.isClosing) return;
    if (this.selection === undefined) {
      this.bar?.mark(product);
      return;
    }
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
   * `show()` of a page makes it a page of the window. When the window cannot
   * attach the view of a new page, it closes that page and throws, and its
   * other pages do not change (ticket ER16): the page is not a page of the
   * window, so the close of the window would not close it.
   */
  show(page: ProductView): void {
    if (!this.pages.includes(page)) {
      try {
        // Insert each new page after the other pages and below the picker.
        this.window.contentView.addChildView(page.view, this.pages.length);
      } catch (error) {
        void page.close();
        throw error;
      }
      this.pages.push(page);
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
   * The shutdown of the app started: the quit, or the start of a new version
   * (ticket ER15). The window goes out of view, and the sign-in windows of
   * its pages close, as at the start of a close (ticket T13). Then the window
   * takes no more commands: a selection, the picker and each link of the bar
   * do nothing, so no page starts and no choice is saved. A page whose first
   * load started stays on the empty page: see `WindowPages`. Its pages stay
   * open, so that the tap can still read their bodies while the capture of
   * the app ends the capture of each page. Each page keeps its document: it
   * does not navigate, open a window or a link, or load the AI product again
   * (`ProductView.hold()`). Electron closes the window at the end of the
   * quit. Does nothing when the close of the window started: its pages are
   * held from the start of the close.
   */
  hideForQuit(): void {
    if (this.isClosing) return;
    // First, so that the "blur" of the hide does not load the bar again.
    this.quitStarted = true;
    this.holdPages();
    this.window.hide();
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
   *
   * The sign-in windows of the pages close at once, before the capture of
   * the pages ends (rule 13, ticket T26). Each page keeps its document from
   * the start of the close, as at the shutdown of the app: see `holdPages()`.
   * The other windows of the app do not change.
   */
  private startClose(event: { preventDefault(): void }): void {
    if (this.closeStarted) return;
    this.closeStarted = true;
    this.holdPages();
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
   * Holds each page of the window (`ProductView.hold()`), at the start of its
   * close or of the shutdown of the app (tickets T13 and ER15, owner decision
   * of 17 December 2026). Until it closes, the page does not navigate, opens
   * no window and no link, and does not load the AI product again. Its
   * sign-in windows close. Call it before the window hides: a page can go to
   * another page when it is hidden, and then the tap cannot read its bodies.
   */
  private holdPages(): void {
    for (const page of this.pages) void page.hold();
  }

  /** On macOS and Linux, focusing either view also asks for window focus. */
  private focus(contents: WebContents): void {
    if (this.presentation.givesFocus) contents.focus();
  }

  private get visiblePage(): ProductView | undefined {
    return this.pages.find((page) => page.view.getVisible());
  }

  /** Neither Escape nor recovery should bring an inactive window forward. */
  private returnToPage(): void {
    if (this.isClosing || !this.window.isFocused()) return;
    const page = this.visiblePage;
    if (page !== undefined) this.focus(page.webContents);
  }

  /**
   * Shows `page`, the page of `product`, which exists: the window shows the
   * page, then the bar marks `product`, and the title of the window is its
   * name. When the window cannot show the page, it throws, and its bar and
   * its title do not change. The pages of the window call it, also to show
   * again the page before after a page that cannot be made or shown (ticket
   * ER16).
   */
  private showProduct(page: ProductView, product: Product): void {
    this.show(page);
    this.bar?.mark(product);
    this.showTitle(product);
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
    this.fitBar();
    for (const page of this.pages) this.fit(page);
  }

  /** Only the title view expands for the picker or a launch alert. */
  private fitBar(): void {
    if (this.bar === undefined || this.window.isDestroyed()) return;
    const { width, height } = this.window.contentView.getBounds();
    this.bar.view.setBounds({ x: 0, y: 0, width, height: this.bar.isOpen ? height : ProductBar.height });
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
}
