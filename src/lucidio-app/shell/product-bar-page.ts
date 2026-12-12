import type { Product } from "../audit-log/capture-record.ts";
import type { WebProduct } from "../capture/web-product.ts";

/** A product in the bar: its ID, and the name that the employee sees. */
export type BarProduct = Pick<WebProduct, "id" | "name">;

/**
 * The page of the product bar (plan of more AI products, rule 7). It makes
 * the HTML of the bar from the products that the app offers, with no input
 * or output:
 *
 * - One link for each product, in the order of the list. The link of the
 *   selected product has `aria-current="page"`.
 * - Each link has an address of its own. A link with only a `#` part would
 *   go to a place in the same page, and Electron gives no `will-navigate`
 *   for such a link. The address is not an address of the network. Thus a
 *   link that the bar does not stop loads nothing.
 * - No script, and no address of the network. The page has a
 *   Content-Security-Policy that loads nothing, also when a later change
 *   adds an address by mistake.
 */
export class ProductBarPage {
  /** The start of the address of each link. Its end is the ID of the product. */
  private static readonly linkStart = "lucidio-product-bar:";
  /** The start of the address of the page: the page is in its own address, so that it loads nothing from the network. */
  private static readonly addressStart = "data:text/html;charset=utf-8,";
  /** The style of the bar: a row of names at the top of the window. The colors follow the light or dark mode of the system. */
  private static readonly style = [
    ":root { color-scheme: light dark; }",
    "body { margin: 0; height: 100vh; box-sizing: border-box; display: flex; align-items: center; padding: 0 8px;",
    "  font: 13px system-ui, sans-serif; background: Canvas; border-bottom: 1px solid color-mix(in srgb, CanvasText 15%, transparent);",
    "  user-select: none; cursor: default; }",
    "nav { display: flex; gap: 4px; }",
    "a { padding: 4px 12px; border-radius: 6px; color: CanvasText; text-decoration: none; -webkit-user-drag: none; }",
    "a:hover { background: color-mix(in srgb, CanvasText 8%, transparent); }",
    'a[aria-current="page"] { background: color-mix(in srgb, CanvasText 14%, transparent); font-weight: 600; }',
  ].join("\n");

  constructor(private readonly products: readonly BarProduct[]) {}

  /** The HTML of the bar, with `selected` marked. */
  html(selected: Product): string {
    const links = this.products.map(({ id, name }) => {
      const current = id === selected ? ' aria-current="page"' : "";
      return `<a href="${ProductBarPage.text(ProductBarPage.linkOf(id))}"${current}>${ProductBarPage.text(name)}</a>`;
    });
    return [
      "<!DOCTYPE html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
      "<title>AI products</title>",
      `<style>\n${ProductBarPage.style}\n</style>`,
      "</head>",
      "<body>",
      `<nav aria-label="AI products">${links.join("")}</nav>`,
      "</body>",
      "</html>",
    ].join("\n");
  }

  /** The address of the page, with `selected` marked: a `data:` address with the HTML of the bar. */
  address(selected: Product): string {
    return `${ProductBarPage.addressStart}${encodeURIComponent(this.html(selected))}`;
  }

  /** The product of a link of the bar, or undefined when `address` is not the address of a link of the bar. */
  productOf(address: string): Product | undefined {
    return this.products.find(({ id }) => ProductBarPage.linkOf(id) === address)?.id;
  }

  private static linkOf(id: Product): string {
    return `${ProductBarPage.linkStart}${id}`;
  }

  /** `value` as text of HTML, also in the value of an attribute. */
  private static text(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
}
