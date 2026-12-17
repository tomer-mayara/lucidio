import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { WindowWithPages } from "../../src/lucidio-app/shell/app-windows.ts";
import type { SelectionState } from "../../src/lucidio-app/shell/window-pages.ts";
import type { WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
import { FakeAppState } from "./fake-app-state.ts";

/**
 * A window with pages in a test of the windows of the app. It keeps each
 * product that it selected. A test gives it the focus, and closes it, as the
 * employee does. The close can first only start, as while the capture of the
 * pages of a window ends (ticket T13). No window of the system is there.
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
  pickerOpens = 0;
  isClosing = false;
  /** True after the start of the shutdown of the app: the window went out of view (ticket ER15). */
  hiddenForQuit = false;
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

  openPicker(): void {
    this.pickerOpens += 1;
  }

  /** The window goes out of view and takes no more commands, as at the start of the shutdown of the app (ticket ER15). */
  hideForQuit(): void {
    this.hiddenForQuit = true;
    this.isClosing = true;
  }

  /** The window gets the focus, as after a click of the employee in it. */
  focus(): void {
    for (const listener of this.focusListeners) listener();
  }

  /** The close of the window starts, as after Close Window while the capture of its pages ends. The window is still open. */
  startClose(): void {
    this.isClosing = true;
  }

  /** The window closes, as after Close Window. */
  close(): void {
    this.isClosing = true;
    for (const listener of this.closedListeners) listener();
  }
}
