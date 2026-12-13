import type { BrowserWindow, BrowserWindowConstructorOptions } from "electron";
import type { NavigationRule } from "./navigation-rule.ts";
import { WebAddress } from "./web-address.ts";
import type { ScreenPresentation } from "./window-presentation.ts";

export interface SignInWindowOptions {
  /** The rule with the sign-in hosts of the product. The window shows only these hosts. */
  readonly signInHosts: NavigationRule;
  /** How the window appears on screen: as each window of the app. */
  readonly presentation: ScreenPresentation;
  /** Refuses a new window that the sign-in page asks for, as the page of the product refuses one: its link goes to the default browser. */
  readonly refuseWindow: (address: string) => void;
  /** In development, receives a message for each navigation that the window stops. */
  readonly log?: (message: string) => void;
}

/**
 * A sign-in window of one page of an AI product (plan of more AI products,
 * M12, rule 13, ticket T26). The page opens it on a sign-in host of its
 * product, for example the Google sign-in of Claude. It wraps the window that
 * Electron makes for a new window of the page. Electron makes a
 * `BrowserWindow` for it, not a window of the app with views.
 *
 * - **Storage.** Electron makes the page of the window in the session of the
 *   page that opened it: the storage of the product, with its permission
 *   rule. Thus a cookie that the sign-in sets is also a cookie of the page.
 *   The page of the window keeps the link to the page that opened it, so
 *   that it can give the result of the sign-in to that page.
 * - **Addresses.** The window shows only the sign-in hosts of the product,
 *   not the host of the product. It stops each other top-level navigation
 *   and redirect, and does not open that address in the default browser: the
 *   address at the end of a sign-in can have a one-time code or a token. It
 *   refuses each new window that its page asks for, as the page of a product
 *   does.
 * - **No capture.** The window has no debugger, no product bar, no preload
 *   and no developer tools.
 * - **The end.** The window closes when its page closes it, when the
 *   employee closes it, and when the page that opened it closes it. It never
 *   stops its close or a quit, also when its page has a `beforeunload`
 *   listener: in Electron, a window that stops its close also stops the quit
 *   of the app.
 */
export class SignInWindow {
  /** Resolves when the window is closed. */
  readonly closed: Promise<void>;

  constructor(
    /** The window that Electron made with `windowOptions()` for a new window of the page. */
    private readonly window: BrowserWindow,
    options: SignInWindowOptions,
  ) {
    this.closed = new Promise((resolve) => {
      window.once("closed", () => resolve());
    });
    const contents = window.webContents;
    options.signInHosts.apply(contents, (address) => {
      options.log?.(`Lucidio blocked a navigation of a sign-in window to ${WebAddress.hostForMessage(address)}.`);
    });
    contents.setWindowOpenHandler(({ url }) => {
      options.refuseWindow(url);
      return { action: "deny" };
    });
    // A `beforeunload` listener of the page cannot stop the close of the window, or a navigation of the window.
    contents.on("will-prevent-unload", (event) => event.preventDefault());
    options.presentation.showNew(window);
  }

  /**
   * The options that the page gives to Electron for a new sign-in window.
   *
   * - Electron sets them last, after the options that the page asks for in
   *   the features of `window.open`. Thus the features can set the size and
   *   the place of the window, but not these options: the window has a frame
   *   with a title bar, the employee can close, move, focus and minimize it,
   *   it shows in the taskbar and in Mission Control, and it is not
   *   transparent, not modal and not always in front. The presentation comes
   *   after them: it sets `show`, and a `background` window is transparent.
   *   The options that the features can set are from Electron 45.5.0
   *   (`parse-features-string.ts`). After an update of Electron, read that
   *   list again.
   * - A new window does not get the developer tools setting of the page that
   *   opens it, so the options set it. The window has no preload: the page
   *   has none, and Electron ignores a preload in the features.
   * - The window stays in a sandbox, as the page does: else it does not keep
   *   the link to the page.
   */
  static windowOptions(presentation: ScreenPresentation): BrowserWindowConstructorOptions {
    return {
      closable: true,
      frame: true,
      titleBarStyle: "default",
      transparent: false,
      opacity: 1,
      hasShadow: true,
      skipTaskbar: false,
      hiddenInMissionControl: false,
      alwaysOnTop: false,
      modal: false,
      focusable: true,
      movable: true,
      minimizable: true,
      ...presentation.windowOptions(),
      webPreferences: { devTools: false, contextIsolation: true, sandbox: true, nodeIntegration: false },
    };
  }

  /** Closes the window at once, with no `beforeunload` event. Resolves when the window is closed. */
  close(): Promise<void> {
    if (!this.window.isDestroyed()) this.window.destroy();
    return this.closed;
  }
}
