import { BaseWindow, type BaseWindowConstructorOptions, type NativeImage } from "electron";
import type { ProductView } from "./product-view.ts";

/**
 * How the window appears on screen:
 * - `normal`: visible and focused, for the employee.
 * - `background`: visible, transparent, without focus or mouse events, for automated browser tests.
 * - `hidden`: never shown, for headless tests.
 */
export type WindowPresentation = "normal" | "background" | "hidden";

export interface AppWindowOptions {
  /** The app icon for the window on Linux and Windows. */
  readonly icon?: NativeImage;
  /** How the window appears on screen. The default is `"normal"`. */
  readonly presentation?: WindowPresentation;
}

/**
 * One window of the app (plan of more AI products, "Windows, the product bar
 * and pages"). It wraps the window APIs of Electron. It has its pages, and
 * shows one of them: the visible page fills the window, also after a change
 * of the size of the window. A page that is not visible keeps its document
 * and its capture. When the window closes, it closes each of its pages.
 */
export class AppWindow {
  private readonly window: BaseWindow;
  /** The pages of the window, in the order of their first `show()`. */
  private readonly pages: ProductView[] = [];
  /** Resolves when the window is closed, and each of its pages is gone. */
  private readonly closed: Promise<void>;

  constructor(options: AppWindowOptions = {}) {
    const presentation = options.presentation ?? "normal";
    this.window = new BaseWindow({
      width: 1280,
      height: 860,
      title: "Lucidio",
      ...(options.icon === undefined ? {} : { icon: options.icon }),
      ...AppWindow.presentationOptions(presentation),
    });
    // The content view has the pages. It changes its bounds when the window lays it out: after a change of
    // the size of the window, and on Linux also a short time after the window is made, when the menu bar takes
    // the top of the window. The size of the window does not change then.
    this.window.contentView.on("bounds-changed", () => this.fitPages());
    // On macOS the content view also changes its bounds for each change of the size of the window. No test
    // shows this on Linux, so the window also fits its pages on "resize". The two read the same size.
    this.window.on("resize", () => this.fitPages());
    // A BaseWindow does not close the pages of its views.
    this.closed = new Promise((resolve) => {
      this.window.once("closed", () => resolve(this.closePages()));
    });
    if (presentation === "background") {
      // Keep focusable at its default so Linux Xvfb without a window manager has no X11 input quirks.
      this.window.setIgnoreMouseEvents(true);
      this.window.showInactive();
    }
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

  /** Closes the window and each of its pages. Resolves when the pages are gone. */
  async close(): Promise<void> {
    if (!this.window.isDestroyed()) this.window.close();
    await this.closed;
  }

  private async closePages(): Promise<void> {
    await Promise.all(this.pages.map((page) => page.close()));
  }

  private fitPages(): void {
    if (this.window.isDestroyed()) return;
    for (const page of this.pages) this.fit(page);
  }

  /**
   * Makes the page fill the content view of the window. The bounds of a page
   * are relative to the content view. A change of the bounds of a page does
   * not change the bounds of the content view, so it does not start a new fit.
   */
  private fit(page: ProductView): void {
    const { width, height } = this.window.contentView.getBounds();
    page.view.setBounds({ x: 0, y: 0, width, height });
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
