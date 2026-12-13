import type { BaseWindow, BaseWindowConstructorOptions } from "electron";

/** The methods of a window that its presentation uses to show it. */
type NewWindow = Pick<BaseWindow, "setIgnoreMouseEvents" | "showInactive">;

/**
 * How a window appears on screen:
 * - `normal`: visible and focused, for the employee. A page that the employee selects gets the keyboard focus.
 * - `background`: visible, transparent, without focus or mouse events, for automated browser tests. The window never
 *   asks for the focus.
 * - `hidden`: never shown, for headless tests. The window never asks for the focus.
 */
export type WindowPresentation = "normal" | "background" | "hidden";

/**
 * Gives a window of the app its presentation. A window with pages and a
 * sign-in window (ticket T26) appear on screen in the same way.
 */
export class ScreenPresentation {
  constructor(private readonly presentation: WindowPresentation) {}

  /** True when the window gives the keyboard focus to its pages: only a `normal` window. */
  get givesFocus(): boolean {
    return this.presentation === "normal";
  }

  /**
   * The options of a new window. They also set `show`, so that the options
   * that a page gives for a new window cannot change it.
   */
  windowOptions(): BaseWindowConstructorOptions {
    switch (this.presentation) {
      case "normal":
        return { show: true };
      case "hidden":
        return { show: false };
      case "background":
        return { show: false, opacity: 0, hasShadow: false, skipTaskbar: true };
    }
  }

  /** Shows a new window in the `background` on screen, with no focus and no mouse events. Does nothing for another presentation. */
  showNew(window: NewWindow): void {
    if (this.presentation !== "background") return;
    // Keep focusable at its default so Linux Xvfb without a window manager has no X11 input quirks.
    window.setIgnoreMouseEvents(true);
    window.showInactive();
  }
}
