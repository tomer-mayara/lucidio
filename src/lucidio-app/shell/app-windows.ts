import type { Product } from "../audit-log/capture-record.ts";
import type { ConsoleReport } from "./error-console.ts";

/** A window with pages, as the windows of the app keep it. `AppWindow` is one. */
export interface WindowWithPages {
  /** Calls `listener` each time the window gets the focus, and at once when the window has the focus now. */
  onFocus(listener: () => void): void;
  /** Calls `listener` when the window has closed. */
  onClosed(listener: () => void): void;
  /**
   * True from the start of the close of the window (ticket T13), and from
   * the start of the shutdown of the app (ticket ER15). The window can still
   * be open then, while the capture of its pages ends.
   */
  readonly isClosing: boolean;
  /** Opens the window's title picker without selecting a product. */
  openPicker(): void;
  /** Shows the page of `product`, as a selection of the employee in the product bar does. */
  select(product: Product): Promise<void>;
  /**
   * The shutdown of the app started (ticket ER15). The window goes out of
   * view, and takes no more commands. Its pages stay open, so that the
   * capture of each page can end.
   */
  hideForQuit(): void;
}

/** The start of the shutdown of the app, as the windows read it. `AppShutdown` is one. */
export interface ShutdownStart {
  /** True after the start of the shutdown. */
  readonly hasStarted: boolean;
  /** Calls `listener` one time, at the start of the shutdown. */
  onStart(listener: () => void): void;
}

/** What the windows of the app need from `main.ts`. */
export interface AppWindowsOptions<Window extends WindowWithPages> {
  /**
   * Makes a new window of the app, which opens at once. The first window and
   * each new window come from this one function, so they open in the same
   * way: in the background or not, with the same pages and the same state.
   * Throws when the window cannot open, for example when its bar, or the
   * page of its first product, cannot be made. Then it removed what it made
   * (ticket ER16).
   */
  readonly newWindow: () => Window;
  /** Quits the app. The windows call it when the last window closes. */
  readonly quit: () => void;
  /** The shutdown of the app: the quit, or the start of a new version. */
  readonly shutdown: ShutdownStart;
  /** Writes a console error: `ErrorConsole` in the app (ticket ER24). For a window that cannot open, `error` is the error of `newWindow`. */
  readonly reportError: ConsoleReport;
  /**
   * Stops the app with code 1 after its first window could not open (ticket
   * ER16): the shutdown starts, the capture stops, and the app releases the
   * single-instance lock before the process ends. See
   * `AppShutdown.stopFailedStart()`.
   */
  readonly stopFailedStart: () => void;
}

/**
 * The windows of the app that have pages (plan of more AI products,
 * "Windows, the product bar and pages", tickets T11 and T12). It opens each
 * window and routes the View menu's picker and product commands to the window
 * in front.
 *
 * Each window has its own product bar and its own pages (M8). A new window
 * shows the product that the employee selected last, because the window
 * reads it when it opens (rule 5). The app quits when the last of these
 * windows closes (rule 9). Thus a window of another kind, for example a
 * sign-in window (ticket T26), does not count.
 *
 * The window in front is the window that had the focus last. When no window
 * had the focus, it is the newest window. A test starts the app in the
 * background, where no window gets the focus. Thus the windows keep each
 * focus that they get, and do not ask Electron for the focused window at the
 * time of a selection. A window that closes is not the window in front,
 * also while it is still open because the capture of its pages ends (ticket
 * T13).
 *
 * At the start of the shutdown of the app, each window goes out of view and
 * takes no more commands (ticket ER15). Then no window is the window in
 * front, and the windows open no new window. Thus no command opens or
 * changes a page while the quit waits for the capture of the pages.
 */
export class AppWindows<Window extends WindowWithPages = WindowWithPages> {
  /** The open windows, in the order that they opened. */
  private readonly windows: Window[] = [];
  /** The open windows that had the focus, in the order of their last focus: the last one had the focus last. */
  private readonly focused: Window[] = [];

  constructor(private readonly options: AppWindowsOptions<Window>) {
    options.shutdown.onStart(() => {
      for (const window of this.windows) window.hideForQuit();
    });
  }

  /**
   * Opens a new window, and keeps it until it closes. Gives the window. A
   * window that has the focus when it opens is the window in front at once:
   * a `normal` window gets the focus when it opens, before its "focus"
   * event. A window in the background gets no focus. While no window had the
   * focus, the newest window is the window in front. After the start of the
   * shutdown, opens no window, and gives undefined.
   *
   * When the window cannot open, writes a console error and gives undefined
   * (ticket ER16). The windows that are open go on. When no window is open,
   * as at the start of the app, the app has no window: then it stops with
   * code 1.
   */
  open(): Window | undefined {
    if (this.options.shutdown.hasStarted) return undefined;
    let window: Window;
    try {
      window = this.options.newWindow();
    } catch (error) {
      this.options.reportError("Lucidio could not open the AI product.", error);
      if (this.windows.length === 0) this.options.stopFailedStart();
      return undefined;
    }
    this.windows.push(window);
    window.onFocus(() => {
      AppWindows.remove(this.focused, window);
      this.focused.push(window);
    });
    window.onClosed(() => {
      AppWindows.remove(this.windows, window);
      AppWindows.remove(this.focused, window);
      if (this.windows.length === 0) this.options.quit();
    });
    return window;
  }

  /**
   * Selects `product` in the window in front, as a click on its name in the
   * product bar of that window does. Resolves when that window has done the
   * selection. Does nothing when each window of the app closes, or when the
   * app has no window.
   */
  async select(product: Product): Promise<void> {
    await this.frontWindow()?.select(product);
  }

  /** Switch Agent… uses the same window as the numbered product shortcuts. */
  openPicker(): void {
    this.frontWindow()?.openPicker();
  }

  private frontWindow(): Window | undefined {
    const notClosing = (window: Window): boolean => !window.isClosing;
    return this.focused.findLast(notClosing) ?? this.windows.findLast(notClosing);
  }

  private static remove<Window>(windows: Window[], window: Window): void {
    const index = windows.indexOf(window);
    if (index >= 0) windows.splice(index, 1);
  }
}
