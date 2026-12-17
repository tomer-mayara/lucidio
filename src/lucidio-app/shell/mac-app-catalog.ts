import type { MacAppIdentity } from "./mac-app-launcher.ts";

const developerId = "anchor apple generic" +
  " and certificate 1[field.1.2.840.113635.100.6.2.6] exists" +
  " and certificate leaf[field.1.2.840.113635.100.6.1.13] exists";

/** Add a Mac app only after its bundle ID and signing identity are approved. */
export const supportedMacApps: readonly MacAppIdentity[] = [
  {
    id: "chatgpt-mac",
    name: "ChatGPT",
    icon: "chatgpt-webapp",
    bundleId: "com.openai.codex",
    requirement: `${developerId} and certificate leaf[subject.OU] = "2DC432GLL2"`,
  },
  {
    id: "claude-mac",
    name: "Claude",
    icon: "claude-webapp",
    bundleId: "com.anthropic.claudefordesktop",
    requirement: `${developerId} and certificate leaf[subject.OU] = "Q6L2SF6YDW"`,
  },
];
