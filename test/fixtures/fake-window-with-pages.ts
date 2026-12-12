import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WindowWithPages } from "../../src/lucidio-app/shell/app-windows.ts";

/**
 * A window with pages in a test of the windows of the app. It keeps each
 * product that it selected. A test gives it the focus, and closes it, as the
 * employee does. No window of the system is there.
 */
export class FakeWindowWithPages implements WindowWithPages {
  /** Each product that the window selected, in their order. */
  readonly selections: Product[] = [];
  private readonly focusListeners: (() => void)[] = [];
  private readonly closedListeners: (() => void)[] = [];

  onFocus(listener: () => void): void {
    this.focusListeners.push(listener);
  }

  onClosed(listener: () => void): void {
    this.closedListeners.push(listener);
  }

  async select(product: Product): Promise<void> {
    this.selections.push(product);
  }

  /** The window gets the focus, as after a click of the employee in it. */
  focus(): void {
    for (const listener of this.focusListeners) listener();
  }

  /** The window closes, as after Close Window. */
  close(): void {
    for (const listener of this.closedListeners) listener();
  }
}
