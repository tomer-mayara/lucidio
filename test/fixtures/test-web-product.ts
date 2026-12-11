import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { NetworkReader } from "../../src/lucidio-app/capture/network-event.ts";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";

/**
 * An AI product for the tests of the catalog and of the settings, with an ID
 * of the contract, and its own name and start page. It makes no reader.
 */
export class TestWebProduct implements WebProduct {
  readonly startPage: URL;

  constructor(
    readonly id: Product,
    readonly name: string,
    startPage: string,
  ) {
    this.startPage = new URL(startPage);
  }

  reader(): NetworkReader {
    throw new Error(`The test product ${this.id} makes no reader.`);
  }
}
