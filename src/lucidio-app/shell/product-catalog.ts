import { ChatGptProduct } from "../capture/chatgpt/chatgpt-product.ts";
import type { WebProduct } from "../capture/web-product.ts";

/**
 * The AI products of the app, in the order of the product bar (plan of more
 * AI products, rule 1). In `src/`, only this file imports the folder of a
 * product from outside `capture/`. The other files get each product from a
 * catalog. Each ID is in a catalog one time.
 */
export class ProductCatalog {
  /** Throws an error when two products have the same ID. */
  constructor(readonly products: readonly WebProduct[]) {
    for (const [index, product] of products.entries()) {
      if (products.findIndex((other) => other.id === product.id) !== index) throw new Error(`The catalog has the product ${product.id} two times.`);
    }
  }

  /** The catalog of the app. */
  static ofTheApp(): ProductCatalog {
    return new ProductCatalog([new ChatGptProduct()]);
  }

  /** The product with this ID, or undefined when the catalog does not have it. */
  find(id: string): WebProduct | undefined {
    return this.products.find((product) => product.id === id);
  }
}
