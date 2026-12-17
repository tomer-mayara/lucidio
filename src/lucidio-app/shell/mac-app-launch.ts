import type { BarProduct } from "./product-bar-page.ts";

/** Trusted catalog entry. The requirement identifies the approved signer. */
export interface MacAppIdentity {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  /** The approved bundle IDs. A bundle must have one of them as both its signed identifier and its Info.plist ID. */
  readonly bundleIds: readonly [string, ...string[]];
  readonly requirement: string;
}

export type MacLaunchResult = "opened" | "unavailable" | "failed";
export type MacLaunchFailure = { readonly id: string; readonly reason: "unavailable" | "failed" };
/** A Mac app whose check at startup gave no result. It is not offered in this run. */
export type MacDiscoveryFailure = { readonly id: string; readonly reason: "discovery-failed" };
/** Finds which of `apps` to offer. Reports each app that it could not check, and still offers the others. */
export type MacDiscovery = (
  apps: readonly MacAppIdentity[],
  report: (failure: MacDiscoveryFailure) => void,
) => Promise<MacApps>;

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
