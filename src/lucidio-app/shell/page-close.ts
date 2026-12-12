import { once } from "node:events";
import type { WebContents } from "electron";

/** Closes a page of Electron: the page of an AI product, or the page of the product bar. */
export class PageClose {
  /** Closes `contents`, and resolves when the page is gone. Does nothing when the page is gone already. */
  static async close(contents: WebContents): Promise<void> {
    if (contents.isDestroyed()) return;
    const destroyed = once(contents, "destroyed");
    contents.close();
    await destroyed;
  }
}
