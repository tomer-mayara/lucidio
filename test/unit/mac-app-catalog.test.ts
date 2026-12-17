import assert from "node:assert/strict";
import { test } from "node:test";
import { supportedMacApps } from "../../src/lucidio-app/shell/mac-app-catalog.ts";

test("the catalog approves only ChatGPT and Claude from their Developer ID teams", () => {
  const teams = ["2DC432GLL2", "Q6L2SF6YDW"];
  assert.deepEqual(
    supportedMacApps.map(({ id, name, icon, bundleIds }) => ({ id, name, icon, bundleIds })),
    [
      { id: "chatgpt-mac", name: "ChatGPT", icon: "chatgpt-webapp", bundleIds: ["com.openai.codex", "com.openai.chat"] },
      { id: "claude-mac", name: "Claude", icon: "claude-webapp", bundleIds: ["com.anthropic.claudefordesktop"] },
    ],
  );
  for (const [index, app] of supportedMacApps.entries()) {
    assert.deepEqual(app.requirement.split(" and "), [
      "anchor apple generic",
      "certificate 1[field.1.2.840.113635.100.6.2.6] exists",
      "certificate leaf[field.1.2.840.113635.100.6.1.13] exists",
      `certificate leaf[subject.OU] = "${teams[index]}"`,
    ], app.name);
  }
});
