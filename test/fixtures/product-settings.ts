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
  /** Expected Web choices when the development app receives no product list. */
  static readonly developmentDefaults = ["chatgpt-webapp", "claude-webapp"] as const;

  /** Set all test URLs. Omit LUCIDIO_PRODUCTS to exercise the development defaults. */
  static of(addresses: ProductAddresses, offered?: readonly [Product, ...Product[]]): Record<string, string> {
    const settings: Record<string, string> = {};
    if (offered) settings.LUCIDIO_PRODUCTS = offered.join(",");
    for (const [id, address] of Object.entries(addresses)) settings[`LUCIDIO_PRODUCT_URL_${id.toUpperCase().replaceAll("-", "_")}`] = address.href;
    return settings;
  }
}
