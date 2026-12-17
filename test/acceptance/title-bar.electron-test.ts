import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import { FakeMacApps } from "../fixtures/fake-mac-apps.ts";
import { ProductBarHarness } from "../fixtures/product-bar-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";
import { WindowInput } from "../fixtures/window-input.ts";

test("Repeated choices during startup open one app", async (t) => {
  const macApps = new FakeMacApps();
  const { bar, contents } = ProductBarHarness.create(t, 800, [ProductBarHarness.claude], macApps);
  await bar.load();
  await ProductBarHarness.pinIn(contents);
  const first = macApps.holdNext();
  try {
    await ProductBarHarness.clickMacShortcutIn(contents, "Claude");
    assert.deepEqual(macApps.opened, ["claude-mac"]);

    await ProductBarHarness.clickMacShortcutIn(contents, "Claude");

    assert.deepEqual(macApps.opened, ["claude-mac"]);
  } finally {
    first.resolve("opened");
  }
});

test("Claude disappears after the picker opens", async (t) => {
  const site = await TestSite.start();
  t.after(() => site.close());
  const macApps = new FakeMacApps();
  const { page, bar, chat } = await ProductBarHarness.openWithPage(t, site.url, ProductBarHarness.chatGpt, { macApps });
  await chat.prepareDraft("Hello", page.view.getBounds(), "Send");
  await ProductBarHarness.toggleTitleIn(bar.webContents);
  macApps.result = "unavailable";

  await ProductBarHarness.clickMacIn(bar.webContents, "Claude");

  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.deepEqual(await ProductBarHarness.waitForLaunchAlert(bar.webContents), {
    name: "Couldn’t open Claude for Mac",
    description: "Check that the app is installed.",
    actions: ["Dismiss", "Try again"],
  });
  assert.deepEqual(await ProductBarHarness.titleOf(bar.webContents), { name: "ChatGPT", expanded: false });
  assert.equal(await chat.draft(), "Hello");
});

test("Reach retry controls in a very short window", async (t) => {
  const macApps = new FakeMacApps();
  macApps.result = "failed";
  const harness = ProductBarHarness.create(t, 300, [ProductBarHarness.claude], macApps);
  await harness.bar.load();
  await harness.focusForKeyboard(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  await ProductBarHarness.clickMacIn(harness.contents, "Claude");
  await harness.waitForFocus("launchActions", "Dismiss");
  await harness.resize(300, 100);

  harness.press("Tab");
  await harness.waitForFocus("launchActions", "Try again");
  const actions = await ProductBarHarness.launchActionsOf(harness.contents);
  assert.deepEqual(actions.map(({ name }) => name), ["Dismiss", "Try again"]);
  for (const { bounds } of actions) assert.ok(bounds.y >= 40 && bounds.y + bounds.height <= 96);
  macApps.result = "opened";
  // The alert has the same title as the closed bar. Thus wait for the page that the retry loads.
  const retried = once(harness.contents, "did-finish-load", { signal: AbortSignal.timeout(5_000) });
  harness.press("Enter");
  await retried;
  await ProductBarHarness.waitForTitle(harness.contents, "Claude", false);
  assert.deepEqual(macApps.opened, ["claude-mac", "claude-mac"]);
});

test("Open Claude for Mac while keeping a Claude web draft", async (t) => {
  const site = await ClaudeTestSite.start();
  t.after(() => site.close());
  const macApps = new FakeMacApps();
  const { page, bar, chat } = await ProductBarHarness.openWithPage(t, site.url, ProductBarHarness.claude, {
    web: [ProductBarHarness.claude],
    macApps,
  });
  await chat.prepareDraft("Hello", page.view.getBounds(), "draft");
  await ProductBarHarness.toggleTitleIn(bar.webContents);

  await ProductBarHarness.clickMacIn(bar.webContents, "Claude");

  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.deepEqual(await ProductBarHarness.titleOf(bar.webContents), { name: "Claude", expanded: false });
  assert.equal(await chat.draft(), "Hello");
  await ProductBarHarness.toggleTitleIn(bar.webContents);
  assert.deepEqual(await ProductBarHarness.linksOf(bar.webContents), [{ name: "Claude, Web", selected: true }]);
});

test("The first outside click only closes the picker", async (t) => {
  const site = await TestSite.start({ keepReceived: true });
  t.after(() => site.close());
  const { page, window, bar, chat } = await ProductBarHarness.openWithPage(t, site.url, ProductBarHarness.chatGpt);
  const prompts = async () => (await site.takeReceivedRequests()).filter((request) => request.target === ChatBackend.conversationPath);
  const bounds = page.view.getBounds();
  const send = await chat.prepareDraft("Hello", bounds, "Send");
  await ProductBarHarness.toggleTitleIn(bar.webContents);
  await ProductBarHarness.waitForTitle(bar.webContents, "ChatGPT", true);
  assert.deepEqual(page.view.getBounds(), bounds);

  WindowInput.click(window, send);

  await ProductBarHarness.waitForTitle(bar.webContents, "ChatGPT", false);
  assert.deepEqual(page.view.getBounds(), bounds);
  assert.equal(await chat.draft(), "Hello");
  assert.deepEqual(await prompts(), []);

  WindowInput.click(window, send);
  await site.answer("Hi");
  await chat.waitForAnswer("Hi");
  const sent = await prompts();
  assert.equal(sent.length, 1);
  assert.match(sent[0].body.toString(), /Hello/);
});

test("The conversation remains usable after the open picker stops", async (t) => {
  const site = await ClaudeTestSite.start();
  t.after(() => site.close());
  const { page, window, bar, chat } = await ProductBarHarness.openWithPage(t, site.url, ProductBarHarness.claude);
  const closed = bar.getBounds();
  const bounds = page.view.getBounds();
  const documentStart = await chat.runInPage("performance.timeOrigin");
  const draft = await chat.prepareDraft("Hello", bounds, "draft");
  await ProductBarHarness.toggleTitleIn(bar.webContents);
  await ProductBarHarness.waitForTitle(bar.webContents, "Claude", true);
  assert.ok(bar.getBounds().height > draft.y);
  assert.notEqual(bar.webContents.getOSProcessId(), page.webContents.getOSProcessId());

  await ProductBarHarness.crashIn(bar.webContents);

  assert.deepEqual(bar.getBounds(), closed);
  assert.deepEqual(page.view.getBounds(), bounds);
  assert.equal(await chat.draft(), "Hello");
  WindowInput.click(window, draft);
  await chat.typeInDraft("!", "Hello!");
  assert.equal(await chat.runInPage("performance.timeOrigin"), documentStart);
  await ProductBarHarness.waitForTitle(bar.webContents, "Claude", false);
  await ProductBarHarness.toggleTitleIn(bar.webContents);
  assert.deepEqual(await ProductBarHarness.linksOf(bar.webContents), ProductBarHarness.marking("Claude"));
});

test("Recognize a service even when its logo is missing", async (t) => {
  const claude = { ...ProductBarHarness.claude, icon: "no-artwork" };
  const harness = ProductBarHarness.create(t, 800, [ProductBarHarness.chatGpt, claude]);
  await harness.bar.load();

  await ProductBarHarness.toggleTitleIn(harness.contents);

  const choices = await harness.webControls();
  assert.deepEqual(choices.map(({ icon }) => icon?.mark), ["logo", "C"]);
  assert.deepEqual(choices.map(({ name }) => name), ["ChatGPT, Web", "Claude, Web"]);
});

test("Keep the focused choice visible when the picker gets shorter", async (t) => {
  const offers = ProductBarHarness.eightChoices;
  const harness = ProductBarHarness.create(t, 800, offers);
  await harness.bar.load();
  await harness.focusForKeyboard(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  await harness.waitForFocus("web", "ChatGPT, Web");
  for (const { name } of offers.slice(1, 5)) {
    harness.press("Down");
    await harness.waitForFocus("web", `${name}, Web`);
  }

  await harness.resize(320, 145);

  const fifth = offers[4];
  await harness.waitForFocus("web", `${fifth.name}, Web`);
  const [, heading, list] = await harness.pickerBounds();
  const { bounds } = (await harness.webControls())[4];
  assert.ok(heading.y + heading.height <= list.y);
  assert.ok(bounds.y >= list.y && bounds.y + bounds.height <= list.y + list.height);
  harness.press("Enter");
  await ProductBarHarness.waitForTitle(harness.contents, fifth.name, false);
  assert.deepEqual(harness.selections, [fifth.id]);
});

test("Reach a hidden web choice through the overflow count", async (t) => {
  const offers = ProductBarHarness.eightChoices;
  const names = offers.map(({ name }) => `${name}, Web`);
  const fifth = offers[4];
  const harness = ProductBarHarness.create(t, 800, offers);
  const { contents } = harness;
  await harness.bar.load();
  await ProductBarHarness.pinIn(contents);
  assert.deepEqual((await ProductBarHarness.shortcutsOf(contents)).map(({ name }) => name), names);

  await harness.resize(process.platform === "darwin" ? 360 : 290);
  const count = await harness.overflowControl();
  assert.equal(count?.text, "+6");
  assert.match(count.name, /6 more agents/i);
  const before = await ProductBarHarness.shortcutsOf(contents);
  assert.deepEqual(before.map(({ name }) => name), names.slice(0, 2));

  await harness.clickOverflow();
  assert.deepEqual((await harness.links()).map(({ name }) => name), names);
  await ProductBarHarness.clickIn(contents, fifth.name);

  assert.deepEqual(harness.selections, [fifth.id]);
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: fifth.name, expanded: false });
  const after = await ProductBarHarness.shortcutsOf(contents);
  assert.deepEqual(after, before.map((shortcut) => ({ ...shortcut, selected: false })));
  await harness.clickOverflow();
  const expected = names.map((name, index) => ({ name, selected: index === 4 }));
  assert.deepEqual(await harness.links(), expected);
  await ProductBarHarness.toggleTitleIn(contents);
  await harness.resize(800);
  assert.equal(await harness.overflowControl(), undefined);
  const wide = await ProductBarHarness.shortcutsOf(contents);
  assert.deepEqual(wide.map(({ name, selected }) => ({ name, selected })), expected);
  assert.deepEqual(harness.selections, [fifth.id]);
});

test("A late Mac error respects the latest choice in that window", async (t) => {
  const site = await TestSite.start();
  t.after(() => site.close());
  const macApps = new FakeMacApps();
  const current = ProductBarHarness.chatGpt;
  const { page, bar, chat } = await ProductBarHarness.openWithPage(t, site.url, current, { macApps });
  await ProductBarHarness.pinIn(bar.webContents);
  const closed = bar.getBounds();
  await chat.prepareDraft("Hello", page.view.getBounds(), "Send");
  const pending = macApps.holdNext();
  await ProductBarHarness.clickMacShortcutIn(bar.webContents, "Claude");

  await ProductBarHarness.clickShortcutIn(bar.webContents, current.name);
  pending.resolve("failed");

  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.equal(await chat.draft(), "Hello");
  assert.deepEqual(bar.getBounds(), closed);
  assert.equal(await ProductBarHarness.launchAlertOf(bar.webContents), undefined);
});
