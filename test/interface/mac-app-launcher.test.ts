import assert from "node:assert/strict";
import { basename } from "node:path";
import { test, type TestContext } from "node:test";
import { supportedMacApps } from "../../src/lucidio-app/shell/mac-app-catalog.ts";
import type { MacAppIdentity } from "../../src/lucidio-app/shell/mac-app-launch.ts";
import { MacAppLauncher, MacToolRunner } from "../../src/lucidio-app/shell/mac-app-launcher.ts";
import { FakeMacTools } from "../fixtures/fake-mac-tools.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The launcher runs system tools through a port. These tests give it fake
// tools and real, empty bundle folders, so they run on each platform. The Mac
// tests (`mac-app-launcher.macos-test.ts`) use the real tools.

const [chatGpt, claude] = supportedMacApps;

/** Discovers with fake tools, and keeps each failure that the launcher reports. */
async function discover(identities: readonly MacAppIdentity[], folders: readonly string[], tools: FakeMacTools) {
  const failures: unknown[] = [];
  const apps = await MacAppLauncher.discover(identities, { folders, tools, report: (failure) => failures.push(failure) });
  return { apps, failures };
}

/**
 * The requirement of both checks for Claude: its one approved ID as both the
 * signed identifier and the Info.plist ID, its signed name and its signer.
 */
const [claudeId] = claude.bundleIds;
const requirement = `((identifier "${claudeId}" and info[CFBundleIdentifier] = "${claudeId}"))` +
  ` and info[CFBundleName] = "${claude.name}" and (${claude.requirement})`;

/** One app in a temporary folder, found by discovery with fake tools. */
async function discovered(t: TestContext, app: MacAppIdentity, bundle?: Parameters<FakeMacTools["install"]>[2]) {
  const folder = TemporaryFolder.create(t);
  const tools = new FakeMacTools();
  const path = tools.install(folder, app, bundle);
  const { apps, failures } = await discover([app], [folder], tools);
  return { apps, failures, tools, path };
}

test("the tool runner gives the exit code of a tool that ends", async () => {
  assert.equal(await new MacToolRunner().run(process.execPath, ["-e", "process.exitCode = 3"]), 3);
});

for (const [problem, program, args] of [
  ["does not end in time", process.execPath, ["-e", "setTimeout(() => {}, 10_000)"]],
  ["cannot start", "/missing/folder/tool", []],
  ["writes too much output", process.execPath, ["-e", "process.stdout.write('y'.repeat(4_096))"]],
] as const) {
  test(`the tool runner rejects a tool that ${problem}, with no path or output`, async () => {
    const runner = new MacToolRunner({ timeout: 300, maxBuffer: 1_024 });

    await assert.rejects(runner.run(program, args), { message: `${basename(program)} gave no exit code.` });
  });
}

test("discovery offers an app when the check of another app does not end", async (t) => {
  const folder = TemporaryFolder.create(t);
  const tools = new FakeMacTools();
  tools.install(folder, chatGpt, { stalls: true });
  tools.install(folder, claude);

  const { apps, failures } = await discover(supportedMacApps, [folder], tools);

  assert.deepEqual(apps.offered, [{ id: claude.id, name: claude.name, icon: claude.icon }]);
  assert.deepEqual(failures, [{ id: chatGpt.id, reason: "discovery-failed" }]);
});

test("discovery checks the signature and the signer but not the resources, and opening checks the whole bundle first", async (t) => {
  const { apps, tools, path } = await discovered(t, claude);

  assert.deepEqual(apps.offered.map(({ id }) => id), [claude.id]);
  assert.deepEqual(tools.commands, [["/usr/bin/codesign", "--verify", "--strict", "--ignore-resources", "-R=" + requirement, path]]);

  const before = tools.commands.length;
  assert.equal(await apps.open(claude.id), "opened");
  assert.deepEqual(tools.commands.slice(before), [
    ["/usr/bin/codesign", "--verify", "--strict", "-R=" + requirement, path],
    ["/usr/bin/open", path],
  ]);
});

test("discovery offers ChatGPT with its other approved ID, and both checks accept either ID", async (t) => {
  const { apps, failures, tools, path } = await discovered(t, chatGpt, { bundleId: "com.openai.chat" });

  assert.deepEqual(apps.offered.map(({ id }) => id), [chatGpt.id]);
  assert.deepEqual(failures, []);
  assert.equal(await apps.open(chatGpt.id), "opened");
  // For each approved ID, the signed identifier and the Info.plist ID must both be that ID.
  const either = '((identifier "com.openai.codex" and info[CFBundleIdentifier] = "com.openai.codex")' +
    ' or (identifier "com.openai.chat" and info[CFBundleIdentifier] = "com.openai.chat"))';
  const chatGptRequirement = `-R=${either} and info[CFBundleName] = "ChatGPT" and (${chatGpt.requirement})`;
  assert.deepEqual(tools.commands, [
    ["/usr/bin/codesign", "--verify", "--strict", "--ignore-resources", chatGptRequirement, path],
    ["/usr/bin/codesign", "--verify", "--strict", chatGptRequirement, path],
    ["/usr/bin/open", path],
  ]);
});

test("discovery refuses a ChatGPT bundle whose ID the catalog does not approve", async (t) => {
  const { apps, failures, tools } = await discovered(t, chatGpt, { bundleId: "com.openai.chatgpt" });

  assert.deepEqual(apps.offered, []);
  assert.deepEqual(failures, []);
  assert.deepEqual(tools.programs(), ["/usr/bin/codesign"]);
});

test("discovery offers no bundle that fails the requirement or has invalid code", async (t) => {
  const folder = TemporaryFolder.create(t);
  const tools = new FakeMacTools();
  // codesign returns 3 for an unmet requirement and 1 for invalid code.
  tools.install(folder, chatGpt, { signature: 3 });
  tools.install(folder, claude, { signature: 1 });

  const { apps, failures } = await discover(supportedMacApps, [folder], tools);

  assert.deepEqual(apps.offered, []);
  assert.deepEqual(failures, []);
});

test("a bundle that fails the requirement in the first folder does not hide the app in the next folder", async (t) => {
  const [first, second] = [TemporaryFolder.create(t), TemporaryFolder.create(t)];
  const tools = new FakeMacTools();
  tools.install(first, claude, { signature: 3 });
  const path = tools.install(second, claude);

  const { apps, failures } = await discover([claude], [first, second], tools);

  assert.deepEqual(failures, []);
  assert.equal(await apps.open(claude.id), "opened");
  assert.deepEqual(tools.commands.at(-1), ["/usr/bin/open", path]);
});

test("a check that does not end in the first folder settles the app without the next folder", async (t) => {
  const [first, second] = [TemporaryFolder.create(t), TemporaryFolder.create(t)];
  const tools = new FakeMacTools();
  tools.install(first, claude, { stalls: true });
  const later = tools.install(second, claude);

  const { apps, failures } = await discover([claude], [first, second], tools);

  assert.deepEqual(apps.offered, []);
  assert.deepEqual(failures, [{ id: claude.id, reason: "discovery-failed" }]);
  assert.ok(tools.commands.every((command) => !command.at(-1)?.startsWith(later)), "The next folder was checked.");
});

for (const [problem, change, result] of [
  ["fails the signing requirement", { signature: 3 }, "unavailable"],
  ["has invalid code", { signature: 1 }, "unavailable"],
  ["gets no result from codesign", { stalls: true }, "failed"],
] as const) {
  test(`opening an app that ${problem} gives ${result} and does not open it`, async (t) => {
    const { apps, tools, path } = await discovered(t, claude);

    tools.change(path, change);

    assert.equal(await apps.open(claude.id), result);
    assert.equal(tools.programs().at(-1), "/usr/bin/codesign");
    assert.ok(!tools.programs().includes("/usr/bin/open"));
  });
}
