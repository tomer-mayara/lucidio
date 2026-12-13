import type { Product } from "../audit-log/capture-record.ts";

/** A window with pages, as the windows of the app keep it. `AppWindow` is one. */
export interface WindowWithPages {
  /** Calls `listener` each time the window gets the focus, and at once when the window has the focus now. */
  onFocus(listener: () => void): void;
  /** Calls `listener` when the window has closed. */
  onClosed(listener: () => void): void;
  /** Shows the page of `product`, as a selection of the employee in the product bar does. */
  select(product: Product): Promise<void>;
}

/**
 * The windows of the app that have pages (plan of more AI products,
 * "Windows, the product bar and pages", ticket T11). It knows the window in
 * front, and gives it each selection of the menu of the app.
 *
 * The window in front is the window that had the focus last. When no window
 * had the focus, it is the newest window. A test starts the app in the
 * background, where no window gets the focus. Thus the windows keep each
 * focus that they get, and do not ask Electron for the focused window at the
 * time of a selection. A closed window is not the window in front.
 */
export class AppWindows {
  /** The open windows, in the order that they opened. */
  private readonly windows: WindowWithPages[] = [];
  /** The open windows that had the focus, in the order of their last focus: the last one had the focus last. */
  private readonly focused: WindowWithPages[] = [];

  /**
   * Keeps `window`, which opened now, until it closes. A window that has the
   * focus when it is added is the window in front at once: a `normal` window
   * gets the focus when it opens, before its "focus" event.
   */
  add(window: WindowWithPages): void {
    this.windows.push(window);
    window.onFocus(() => {
      AppWindows.remove(this.focused, window);
      this.focused.push(window);
    });
    window.onClosed(() => {
      AppWindows.remove(this.windows, window);
      AppWindows.remove(this.focused, window);
    });
  }

  /**
   * Selects `product` in the window in front, as a click on its name in the
   * product bar of that window does. Resolves when that window has done the
   * selection. Does nothing when the app has no open window.
   */
  async select(product: Product): Promise<void> {
    await (this.focused.at(-1) ?? this.windows.at(-1))?.select(product);
  }

  private static remove(windows: WindowWithPages[], window: WindowWithPages): void {
    const index = windows.indexOf(window);
    if (index >= 0) windows.splice(index, 1);
  }
}
