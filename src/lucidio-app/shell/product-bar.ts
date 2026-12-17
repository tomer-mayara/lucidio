import { WebContentsView, session, type Session, type WebContents } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import { MacAppLaunch, type MacApps, type MacLaunchFailure } from "./mac-app-launch.ts";
import { PageClose } from "./page-close.ts";
import { ProductBarPage, type BarProduct } from "./product-bar-page.ts";

/** Why the title bar failed: the reason of its diagnostic on the console (ticket ER24). */
export type BarFailure = "renderer-gone" | "load-failed";

export interface ProductBarOptions<Key extends string = Product> {
  /** The products that the app offers, in their order. */
  readonly products: readonly BarProduct<Key>[];
  /** Mac apps open separately and never change the web selection. */
  readonly macApps?: MacApps;
  /** The product that the bar marks first. */
  readonly selected: Key;
  /** Whether this window starts with shortcuts pinned. */
  readonly initiallyPinned?: boolean;
  /** Report only the employee's pin and unpin actions. */
  readonly onPinChange?: (pinned: boolean) => void;
  /** The window selects the product and calls mark(), including on reselect. */
  readonly select: (product: Key) => void;
  /** Refit the title view when the picker or launch alert changes. */
  readonly onOpenChange?: () => void;
  /** Let an active window give keyboard focus to the alert. */
  readonly focusAlert?: () => void;
  /** Whether the visible conversation has focus before the title reloads. */
  readonly pageHasFocus?: () => boolean;
  /** Return focus to the conversation when the bar releases it. */
  readonly returnToPage?: () => void;
  /**
   * Report a failure to the console of the app (ticket ER24): the operation, a diagnostic with only the reason, and the
   * ID of the web product or of the Mac app as the product.
   */
  readonly reportError?: (...error: ["title-bar", { reason: BarFailure }, Key] | ["mac-app", { reason: MacLaunchFailure["reason"] }, string]) => void;
  /** Window shutdown can start before the window closes its views. */
  readonly isClosing?: () => boolean;
}

type PickerOpener = "title" | "overflow" | "page";
type Overlay = PickerOpener | MacLaunchFailure;

/**
 * The isolated title view of one window. Its document has no script, preload
 * or message channel. The bar blocks navigation and new windows, then acts
 * only on links offered by its current document.
 */
export class ProductBar<Key extends string = Product> {
  /** The height of the bar at the top of a window, in pixels. */
  static readonly height = ProductBarPage.height;
  /** The partition of the session of the bars. With no `persist:`, the session is only in memory. */
  private static readonly partition = "lucidio-product-bar";

  private readonly page: ProductBarPage<Key>;
  private readonly contentsView: WebContentsView;
  /** The page of the bar. A destroyed view has no page, so the bar keeps it. */
  private readonly contents: WebContents;
  /** The product that the page of the bar marks. */
  private selected: Key;
  private overlay: Overlay | undefined;
  private pinned: boolean;
  /** A newer choice can supersede a launch without reloading the pinned row. */
  private alertRequest?: symbol;
  /** Only the latest load can recover or clear the recovery guard. */
  private loadNumber = 0;
  /** A failed retry leaves the page accessible until the next explicit action. */
  private recovering = false;
  /** True after the first call of `close()`. */
  private closing = false;

  constructor(private readonly options: ProductBarOptions<Key>) {
    this.page = new ProductBarPage(options.products, process.platform === "darwin", options.macApps?.offered);
    this.selected = options.selected;
    this.pinned = options.initiallyPinned ?? false;
    this.contentsView = new WebContentsView({
      webPreferences: {
        session: ProductBar.session(),
        // Only AppWindow moves keyboard focus. Reloading the title must leave the page focused.
        focusOnNavigation: false,
        zoomMode: "disabled",
        javascript: false,
        devTools: false,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    this.contentsView.setBackgroundColor("#00000000");
    const contents = this.contentsView.webContents;
    this.contents = contents;
    contents.on("will-navigate", (navigation) => {
      navigation.preventDefault();
      this.activate(navigation.url);
    });
    contents.setWindowOpenHandler(({ url }) => {
      this.activate(url);
      return { action: "deny" };
    });
    contents.on("before-input-event", (event, input) => {
      if (!this.isOpen || this.isClosing || input.type !== "keyDown" || input.key !== "Escape" || !contents.isFocused()) return;
      event.preventDefault();
      this.dismiss(this.opener ?? "page");
    });
    contents.on("render-process-gone", () => void this.recover("renderer-gone"));
  }

  /** The view of the bar, which a window shows. Only the window changes its place. */
  get view(): WebContentsView {
    return this.contentsView;
  }

  /** Either overlay expands the title view over the page. */
  get isOpen(): boolean {
    return this.overlay !== undefined;
  }

  private get opener(): PickerOpener | undefined {
    return typeof this.overlay === "string" ? this.overlay : undefined;
  }

  private get failure(): MacLaunchFailure | undefined {
    return typeof this.overlay === "object" ? this.overlay : undefined;
  }

  /** Accept only actions offered by the current layout. */
  private get pageState() {
    return {
      open: this.opener !== undefined,
      failure: this.failure,
      pinned: this.pinned,
      width: this.view.getBounds().width,
    };
  }

  private get isClosing(): boolean {
    return this.closing || this.contents.isDestroyed() || this.options.isClosing?.() === true;
  }

  /** Load the first title and wait for its recovery attempt if needed. */
  load(): Promise<void> {
    return this.render();
  }

  /** Show the current choice without toggling the picker. */
  openPicker(): void {
    if (!this.isClosing && !this.opener) this.update(this.selected, "page");
  }

  /** Close without changing the selection or requesting keyboard focus. */
  dismissOverlay(): void {
    if (!this.isClosing) this.dismiss();
  }

  /** A selection in the picker or the app menu closes the picker, even on reselect. */
  mark(product: Key): void {
    if (!this.options.products.some(({ id }) => id === product)) return;
    this.alertRequest = undefined;
    this.update(product);
  }

  /** Closes the page of the bar, and resolves when the page is gone. */
  async close(): Promise<void> {
    this.closing = true;
    await PageClose.close(this.contents);
  }

  /** Cmd-click and middle click arrive as requests for a new window. */
  private activate(address: string): void {
    if (this.isClosing) return;
    const action = this.page.actionOf(address, this.pageState);
    switch (action?.kind) {
      case "web":
        return this.options.select(action.id);
      case "mac":
        return void this.launch(action.id);
      case "toggle":
      case "overflow": {
        const opener = action.kind === "toggle" ? "title" : "overflow";
        return this.opener ? this.dismiss(opener) : this.update(this.selected, opener);
      }
      case "pin":
        return this.setPinned(action.pinned);
      case "dismiss":
        return this.dismiss(this.failure ? "page" : undefined);
    }
  }

  private async launch(id: string): Promise<void> {
    const apps = this.options.macApps;
    if (!apps) return;
    const request = Symbol();
    const failure = await MacAppLaunch.request(apps, id, () => {
      this.dismiss("page");
      this.alertRequest = request;
    });
    if (!failure || this.isClosing) return;
    this.options.reportError?.("mac-app", { reason: failure.reason }, failure.id);
    if (this.alertRequest !== request) return;
    this.update(this.selected, failure);
    // A synchronous load failure can already have collapsed the title.
    if (this.failure) this.options.focusAlert?.();
  }

  private setPinned(pinned: boolean): void {
    this.pinned = pinned;
    this.options.onPinChange?.(pinned);
    this.setOverlay(undefined);
    void this.render();
    this.options.returnToPage?.();
  }

  private dismiss(restore?: PickerOpener): void {
    this.update(this.selected, undefined, restore);
    if (restore === "page") this.options.returnToPage?.();
  }

  private async recover(reason: BarFailure): Promise<void> {
    if (this.isClosing || this.recovering) return;
    const wasOpen = this.isOpen;
    const pageHadFocus = !wasOpen && this.options.pageHasFocus?.();
    this.setOverlay(undefined);
    this.options.reportError?.("title-bar", { reason }, this.selected);
    const retry = this.render("recovery");
    // On macOS, starting the replacement renderer can take focus from the draft.
    if (wasOpen || (pageHadFocus && this.contents.isFocused())) this.options.returnToPage?.();
    await retry;
  }

  private update(product: Key, overlay?: Overlay, restore?: PickerOpener): void {
    if (product === this.selected && overlay === this.overlay) return;
    this.selected = product;
    this.setOverlay(overlay);
    void this.render(restore);
  }

  private setOverlay(overlay: Overlay | undefined): void {
    if (overlay === this.overlay) return;
    this.overlay = overlay;
    this.options.onOpenChange?.();
  }

  private async render(restore?: PickerOpener | "recovery"): Promise<void> {
    if (this.isClosing) return;
    this.alertRequest = undefined;
    const load = ++this.loadNumber;
    this.recovering = restore === "recovery";
    try {
      await this.contents.loadURL(this.page.address(this.selected, {
        ...this.pageState,
        focusTitle: restore === "title",
        focusOverflow: restore === "overflow",
      }));
      if (load === this.loadNumber) this.recovering = false;
    } catch {
      if (load === this.loadNumber) await this.recover("load-failed");
    }
  }

  /** The session of the bars, with no permission. Electron keeps the permission rule on the session. */
  private static session(): Session {
    const barSession = session.fromPartition(ProductBar.partition);
    barSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    barSession.setPermissionCheckHandler(() => false);
    return barSession;
  }
}
