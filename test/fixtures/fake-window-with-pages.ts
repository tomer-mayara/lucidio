import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WindowWithPages } from "../../src/lucidio-app/shell/app-windows.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/app-window.ts";
import type { SelectionState } from "../../src/lucidio-app/shell/window-pages.ts";
import { FakeAppState } from "./fake-app-state.ts";

/**
 * A window with pages in a test of the windows of the app. It keeps each
 * product that it selected. A test gives it the focus, and closes it, as the
 * employee does. No window of the system is there.
 *
 * As a window of the app does, it shows first the product that the employee
 * selected last when the window opened, and it saves each selection in the
 * state of the app. The default state is a new state in memory.
 */
export class FakeWindowWithPages implements WindowWithPages {
  /** The product that the window showed first: the product that the employee selected last when the window opened. */
  readonly first: Product;
  /** Each product that the window selected, in their order. */
  readonly selections: Product[] = [];
  private readonly focusListeners: (() => void)[] = [];
  private readonly closedListeners: (() => void)[] = [];

  constructor(
    private readonly state: SelectionState = new FakeAppState("chatgpt-webapp"),
    /** How the window appears on screen. */
    readonly presentation: WindowPresentation = "background",
  ) {
    this.first = state.lastProduct;
  }

  onFocus(listener: () => void): void {
    this.focusListeners.push(listener);
  }

  onClosed(listener: () => void): void {
    this.closedListeners.push(listener);
  }

  async select(product: Product): Promise<void> {
    this.selections.push(product);
    this.state.save(product);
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
