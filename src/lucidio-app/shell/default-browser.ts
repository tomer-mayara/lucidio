import { shell } from "electron";
import type { ExternalLinkOpener } from "./vendor-window.ts";

/** Opens links in the employee's default browser. */
export class DefaultBrowser implements ExternalLinkOpener {
  open(url: string): void {
    shell.openExternal(url).catch((error: unknown) => {
      console.error("Lucidio could not open a link in the default browser.", error);
    });
  }
}
