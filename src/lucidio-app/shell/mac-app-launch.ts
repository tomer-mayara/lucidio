import type { BarProduct } from "./product-bar-page.ts";

export type MacLaunchResult = "opened" | "unavailable" | "failed";
export type MacLaunchFailure = { readonly id: string; readonly reason: "unavailable" | "failed" };

export interface MacApps {
  readonly offered: readonly BarProduct<string>[];
  open(id: string): Promise<MacLaunchResult>;
}

export class MacAppLaunch {
  private static readonly pending = new WeakMap<MacApps, Set<string>>();

  static async request(
    apps: MacApps,
    id: string,
    beforeOpen?: () => void,
  ): Promise<MacLaunchFailure | undefined> {
    if (!apps.offered.some((app) => app.id === id)) return undefined;
    let pending = MacAppLaunch.pending.get(apps);
    if (!pending) {
      pending = new Set();
      MacAppLaunch.pending.set(apps, pending);
    }
    if (pending.has(id)) return undefined;
    pending.add(id);
    try {
      beforeOpen?.();
      const result = await apps.open(id);
      if (result === "opened") return undefined;
      if (result === "unavailable") return { id, reason: result };
    } catch {
      // Discard launcher errors, which can include private paths.
    } finally {
      pending.delete(id);
    }
    return { id, reason: "failed" };
  }
}
