import type { Availability } from "../capture/web-product.ts";
import type { MacAppIdentity } from "./mac-app-launch.ts";

/** A Mac app of the catalog, and the builds that offer it. */
export interface MacCatalogEntry extends MacAppIdentity {
  /** Disabled apps are skipped in every build. */
  readonly availability: Availability | "disabled";
}

const developerId = "anchor apple generic" +
  " and certificate 1[field.1.2.840.113635.100.6.2.6] exists" +
  " and certificate leaf[field.1.2.840.113635.100.6.1.13] exists";

/**
 * Add a Mac app or one more bundle ID only after the owner approves it and
 * its signing identity. An entry can approve more than one bundle ID, and it
 * is still one app in the picker. The owner approved `com.openai.chat` for
 * ChatGPT on 16 December 2026. No build with that ID was checked on a Mac yet.
 */
export const supportedMacApps: readonly MacCatalogEntry[] = [
  {
    id: "chatgpt-mac",
    name: "ChatGPT",
    icon: "chatgpt-webapp",
    bundleIds: ["com.openai.codex", "com.openai.chat"],
    requirement: `${developerId} and certificate leaf[subject.OU] = "2DC432GLL2"`,
    availability: "disabled",
  },
  {
    id: "claude-mac",
    name: "Claude",
    icon: "claude-webapp",
    bundleIds: ["com.anthropic.claudefordesktop"],
    requirement: `${developerId} and certificate leaf[subject.OU] = "Q6L2SF6YDW"`,
    availability: "disabled",
  },
];
