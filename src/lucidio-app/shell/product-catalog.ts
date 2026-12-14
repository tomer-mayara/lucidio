import { ChatGptProduct } from "../capture/chatgpt/chatgpt-product.ts";
import { ClaudeProduct } from "../capture/claude/claude-product.ts";
import type { WebProduct } from "../capture/web-product.ts";
import { ZlibMessageCompression } from "./message-compression.ts";

/**
 * The AI products of the app, in the order of the product bar (plan of more
 * AI products, rule 1). In `src/`, only this file imports the folder of a
 * product from outside `capture/`. The other files get each product from a
 * catalog. Each ID is in a catalog one time. The app offers the released
 * products (rule 3).
 */
export class ProductCatalog {
  /** Throws an error when two products have the same ID. */
  constructor(readonly products: readonly WebProduct[]) {
    for (const [index, product] of products.entries()) {
      if (products.findIndex((other) => other.id === product.id) !== index) throw new Error(`The catalog has the product ${product.id} two times.`);
    }
  }

  /**
   * The catalog of the app: ChatGPT, and then Claude, which is a product of a
   * development build. Claude gets the class that removes the compression of
   * a frame of its answer stream (ticket T15).
   */
  static ofTheApp(): ProductCatalog {
    return new ProductCatalog([new ChatGptProduct(), new ClaudeProduct(new ZlibMessageCompression())]);
  }

  /**
   * The released products, in the order of the catalog. A packaged app
   * offers these products. A development build offers them when
   * `LUCIDIO_PRODUCTS` gives no other list.
   */
  get released(): readonly WebProduct[] {
    return this.products.filter((product) => product.availability === "released");
  }

  /** The product with this ID, or undefined when the catalog does not have it. */
  find(id: string): WebProduct | undefined {
    return this.products.find((product) => product.id === id);
  }
}
