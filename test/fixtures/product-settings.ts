import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";

/** The address of the test site of each AI product of the contract. */
export type ProductAddresses = Readonly<Record<Product, URL>>;

/**
 * The development settings of the AI products for a test start of the app
 * (plan of more AI products, rule 10). A test gives the address of a test
 * site to each product of the contract, also to a product that the app does
 * not offer. Thus no test opens a real AI product.
 */
export class ProductSettings {
  /**
   * The products that a test app offers by default: only ChatGPT. Thus the
   * tests of today do not change when the catalog gets a second product.
   */
  static readonly onlyChatGpt: readonly [Product, ...Product[]] = ["chatgpt-webapp"];

  /**
   * `LUCIDIO_PRODUCTS` with the IDs of `offered`, in their order, and the
   * address setting of each product of `addresses`. The name of an address
   * setting has the ID in capital letters, with `_` for `-`. `offered` has at
   * least one product: an empty `LUCIDIO_PRODUCTS` would give the default,
   * the released products.
   */
  static of(addresses: ProductAddresses, offered: readonly [Product, ...Product[]] = ProductSettings.onlyChatGpt): Record<string, string> {
    const settings: Record<string, string> = { LUCIDIO_PRODUCTS: offered.join(",") };
    for (const [id, address] of Object.entries(addresses)) settings[`LUCIDIO_PRODUCT_URL_${id.toUpperCase().replaceAll("-", "_")}`] = address.href;
    return settings;
  }
}
