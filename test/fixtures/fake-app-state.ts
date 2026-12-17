import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { SelectionState } from "../../src/lucidio-app/shell/window-pages.ts";

/**
 * Records product saves and pin changes separately. A test can make
 * each save fail, as a full disk does.
 */
export class FakeAppState implements SelectionState {
  switcherPinned = false;
  readonly pinChanges: boolean[] = [];
  /** Each product that a window saved, in their order. */
  readonly saved: Product[] = [];
  /** Each save keeps the choice, and then throws this error, when the test set one. */
  failure: Error | undefined;

  constructor(
    /** The product that the employee selected last. */
    public lastProduct: Product,
  ) {}

  setSwitcherPinned(pinned: boolean): void {
    this.switcherPinned = pinned;
    this.pinChanges.push(pinned);
    if (this.failure !== undefined) throw this.failure;
  }

  save(product: Product): void {
    this.lastProduct = product;
    this.saved.push(product);
    if (this.failure !== undefined) throw this.failure;
  }
}
