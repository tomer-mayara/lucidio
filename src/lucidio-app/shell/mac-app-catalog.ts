import type { Availability } from "../capture/web-product.ts";
import type { MacAppIdentity } from "./mac-app-launch.ts";

/** A Mac app of the catalog, and the builds that offer it. */
export interface MacCatalogEntry extends MacAppIdentity {
  /**
   * `released`: a packaged app looks for the app. `development`: only a
   * development build looks for it. On 16 December 2026, the owner decided
   * to keep each entry `development` until the checks with the real vendor
   * app pass. To release an entry, change its value to `released`.
   */
  readonly availability: Availability;
}

const developerId = "anchor apple generic" +
  " and certificate 1[field.1.2.840.113635.100.6.2.6] exists" +
  " and certificate leaf[field.1.2.840.113635.100.6.1.13] exists";

/** Add a Mac app only after its bundle ID and signing identity are approved. */
export const supportedMacApps: readonly MacCatalogEntry[] = [
  {
    id: "chatgpt-mac",
    name: "ChatGPT",
    icon: "chatgpt-webapp",
    bundleId: "com.openai.codex",
    requirement: `${developerId} and certificate leaf[subject.OU] = "2DC432GLL2"`,
    availability: "development",
  },
  {
    id: "claude-mac",
    name: "Claude",
    icon: "claude-webapp",
    bundleId: "com.anthropic.claudefordesktop",
    requirement: `${developerId} and certificate leaf[subject.OU] = "Q6L2SF6YDW"`,
    availability: "development",
  },
];
