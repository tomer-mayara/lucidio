import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { SelectionState } from "../../src/lucidio-app/shell/window-pages.ts";

/**
 * The state of the app in memory, in the place of the state file: the
 * product that the employee selected last. A test sets the product of the
 * last start, and reads each product that the windows saved. A test can make
 * each save fail, as a full disk does.
 */
export class FakeAppState implements SelectionState {
  /** Each product that a window saved, in their order. */
  readonly saved: Product[] = [];
  /** Each save keeps the product, and then throws this error, when the test set one. */
  failure: Error | undefined;

  constructor(
    /** The product that the employee selected last. */
    public lastProduct: Product,
  ) {}

  save(product: Product): void {
    this.lastProduct = product;
    this.saved.push(product);
    if (this.failure !== undefined) throw this.failure;
  }
}
