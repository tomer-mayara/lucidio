import { shell } from "electron";
import type { ConsoleReport } from "./error-console.ts";
import type { ExternalLinkOpener } from "./product-view.ts";

/**
 * Opens links in the employee's default browser. A link that does not open
 * gives one console error with the product of the page, and no part of the
 * link (ticket ER24).
 */
export class DefaultBrowser implements ExternalLinkOpener {
  constructor(
    /** Writes a console error: `ErrorConsole` in the app. */
    private readonly reportError: ConsoleReport,
    /** The ID of the product of the page. */
    private readonly product: string,
  ) {}

  open(url: string): void {
    shell.openExternal(url).catch((error: unknown) => {
      this.reportError("Lucidio could not open a link in the default browser.", error, this.product);
    });
  }
}
