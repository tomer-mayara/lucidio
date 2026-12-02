import { setTimeout as delay } from "node:timers/promises";
import type { ExternalLinkOpener } from "../../src/lucidio-app/shell/vendor-window.ts";

/** Records the links that the app sends to the default browser, and opens none. */
export class FakeExternalLinkOpener implements ExternalLinkOpener {
  readonly links: string[] = [];
  private readonly firstLinkSent = Promise.withResolvers<string>();

  open(url: string): void {
    this.links.push(url);
    this.firstLinkSent.resolve(url);
  }

  /** Resolves with the first link that the app sends to the default browser. */
  async firstLink(timeout = 5_000): Promise<string> {
    const timer = new AbortController();
    const noLink = delay(timeout, undefined, { signal: timer.signal }).then(() => {
      throw new Error(`The app sent no link to the default browser in ${timeout} ms.`);
    });
    try {
      return await Promise.race([this.firstLinkSent.promise, noLink]);
    } finally {
      timer.abort();
    }
  }
}
