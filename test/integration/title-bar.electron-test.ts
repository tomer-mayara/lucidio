import assert from "node:assert/strict";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { WebContentsView } from "electron";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { ScreenPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";
import { FakeMacApps } from "../fixtures/fake-mac-apps.ts";
import { FakePageCaptures } from "../fixtures/fake-page-captures.ts";
import { Poll } from "../fixtures/poll.ts";
import { ProductBarHarness } from "../fixtures/product-bar-harness.ts";
import { ProductPageHarness } from "../fixtures/product-page-harness.ts";
import { SelectionWindow } from "../fixtures/selection-window.ts";
import { HeldAnswers } from "../fixtures/signed-in-requests-harness.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

async function openWindow(t: TestContext, captures?: FakePageCaptures<ProductView>, macApps?: FakeMacApps) {
  const chatGpt = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.test.example/");
  const claude = new TestWebProduct("claude-webapp", "Claude", "https://claude.test.example/");
  const diagnostics: unknown[][] = [];
  const window = await SelectionWindow.open(t, captures, [chatGpt, claude], (...args) => diagnostics.push(args), "background", chatGpt.id, macApps);
  const bar = window.bar();
  await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);
  return { window, chatGpt, claude, bar, diagnostics };
}

function mockActiveWindow(t: TestContext, window: SelectionWindow): void {
  t.mock.getter(ScreenPresentation.prototype, "givesFocus", () => true);
  t.mock.method(window.electronWindow(), "isFocused", () => true);
}

function holdPickerLoad(window: SelectionWindow): PromiseWithResolvers<void> {
  const pending = ProductBarHarness.holdNextLoad(window.bar());
  window.window.openPicker();
  return pending;
}

async function assertWindow(window: SelectionWindow, product: TestWebProduct, pinned: boolean): Promise<void> {
  assert.deepEqual(window.shownProducts(), [product.id]);
  await ProductBarHarness.waitForTitle(window.bar(), product.name, false);
  const shortcuts = await ProductBarHarness.shortcutsOf(window.bar());
  assert.deepEqual(shortcuts.map(({ name, selected }) => ({ name, selected })), pinned ? ProductBarHarness.marking(product.name) : []);
}

async function chooseClaudeForMac(window: SelectionWindow, pinned: boolean): Promise<void> {
  const bar = window.bar();
  if (pinned) return ProductBarHarness.clickMacShortcutIn(bar, "Claude");
  await ProductBarHarness.toggleTitleIn(bar);
  await ProductBarHarness.clickMacIn(bar, "Claude");
}

test("a vendor page cannot activate an offered Mac link while the picker is open", async (t) => {
  const macApps = new FakeMacApps();
  const { window, chatGpt, bar } = await openWindow(t, undefined, macApps);
  const contents = window.page(chatGpt.id).webContents;
  await ProductBarHarness.toggleTitleIn(bar);
  const link = new Promise<string>((resolve) => bar.once("will-navigate", ({ url }) => resolve(url)));
  await ProductBarHarness.clickMacIn(bar, "Claude");
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  await ProductBarHarness.toggleTitleIn(bar);
  const attempted = once(contents, "will-navigate", { signal: AbortSignal.timeout(5_000) });

  await new TestSitePage(contents).startNavigation(new URL(await link));
  await attempted;

  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.equal(contents.getURL(), window.site(chatGpt.id).url.href);
  assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "ChatGPT", expanded: true });
});

for (const pinned of [false, true]) {
  test(`the ${pinned ? "pinned row" : "picker"} opens Claude for Mac without changing the conversation and selects Claude Web separately`, async (t) => {
    const captures = new FakePageCaptures<ProductView>();
    const macApps = new FakeMacApps();
    const { window, chatGpt, claude, bar, diagnostics } = await openWindow(t, captures, macApps);
    const page = new TestSitePage(window.page(chatGpt.id).webContents);
    await page.runInPage('document.body.appendChild(document.createElement("textarea")).value = "Hello"');

    if (pinned) await ProductBarHarness.pinIn(bar);
    await chooseClaudeForMac(window, pinned);

    assert.deepEqual(macApps.opened, ["claude-mac"]);
    await assertWindow(window, chatGpt, pinned);
    assert.equal(window.electronWindow().getTitle(), "ChatGPT");
    assert.equal(await page.draft(), "Hello");
    assert.deepEqual(window.savedProducts(), []);
    assert.deepEqual(window.pinChanges(), pinned ? [true] : []);
    assert.deepEqual(captures.ends(), [0]);
    assert.deepEqual(window.site(chatGpt.id).received.map(({ path }) => path), ["/"]);
    assert.deepEqual(window.site(claude.id).received, []);

    if (pinned) await ProductBarHarness.clickShortcutIn(bar, "Claude");
    else {
      await ProductBarHarness.toggleTitleIn(bar);
      await ProductBarHarness.clickIn(bar, "Claude");
    }

    await assertWindow(window, claude, pinned);
    assert.deepEqual(macApps.opened, ["claude-mac"]);
    assert.deepEqual(window.savedProducts(), [claude.id]);
    assert.deepEqual(captures.ends(), [0, 0]);
    assert.deepEqual(diagnostics, []);
  });
}

test("Try again after a Mac launch failure opens the same app and keeps the conversation", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  const macApps = new FakeMacApps();
  const { window, chatGpt, claude, bar, diagnostics } = await openWindow(t, captures, macApps);
  const barFocus = t.mock.method(bar, "focus", () => undefined);
  const chat = window.page(chatGpt.id);
  const bounds = chat.view.getBounds();
  const page = new TestSitePage(chat.webContents);
  await page.runInPage('document.body.appendChild(document.createElement("textarea")).value = "Hello"');

  await ProductBarHarness.toggleTitleIn(bar);
  macApps.result = "unavailable";
  await ProductBarHarness.clickMacIn(bar, "Claude");
  await ProductBarHarness.waitForLaunchAlert(bar);
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.deepEqual(chat.view.getBounds(), bounds);
  assert.equal(barFocus.mock.callCount(), 0);
  assert.deepEqual(window.focusRequests(), []);

  macApps.result = "opened";
  await ProductBarHarness.clickLaunchActionIn(bar, "Try again");
  await assertWindow(window, chatGpt, false);
  assert.equal(await ProductBarHarness.launchAlertOf(bar), undefined);
  assert.deepEqual(macApps.opened, ["claude-mac", "claude-mac"]);
  assert.deepEqual(diagnostics, [["mac-app", { id: "claude-mac", reason: "unavailable" }]]);
  assert.equal(window.electronWindow().getTitle(), "ChatGPT");
  assert.deepEqual(chat.view.getBounds(), bounds);
  assert.equal(await page.draft(), "Hello");
  assert.deepEqual(window.savedProducts(), []);
  assert.deepEqual(window.pinChanges(), []);
  assert.deepEqual(captures.ends(), [0]);
  assert.deepEqual(window.site(claude.id).received, []);
});

for (const pinned of [false, true]) {
  test(`after dismissing a Mac launch failure, the ${pinned ? "pinned row" : "picker"} retries the same app`, async (t) => {
    const macApps = new FakeMacApps();
    const { window, chatGpt, bar, diagnostics } = await openWindow(t, undefined, macApps);
    if (pinned) await ProductBarHarness.pinIn(bar);

    const barFocus = t.mock.method(bar, "focus", () => undefined);
    mockActiveWindow(t, window);
    macApps.result = "failed";
    await chooseClaudeForMac(window, pinned);
    await ProductBarHarness.waitForLaunchAlert(bar);
    assert.equal(barFocus.mock.callCount(), 1);
    const beforeDismiss = window.focusRequests();
    await ProductBarHarness.clickLaunchActionIn(bar, "Dismiss");
    assert.deepEqual(window.focusRequests(), [...beforeDismiss, chatGpt.id]);
    assert.equal(await ProductBarHarness.launchAlertOf(bar), undefined);
    assert.deepEqual(macApps.opened, ["claude-mac"]);

    macApps.result = "opened";
    await chooseClaudeForMac(window, pinned);
    await assertWindow(window, chatGpt, pinned);
    assert.deepEqual(macApps.opened, ["claude-mac", "claude-mac"]);
    assert.deepEqual(diagnostics, [["mac-app", { id: "claude-mac", reason: "failed" }]]);
    assert.deepEqual(window.pinChanges(), pinned ? [true] : []);
    assert.deepEqual(window.savedProducts(), []);
    assert.equal(await ProductBarHarness.launchAlertOf(bar), undefined);
  });
}

test("two windows share one pending Mac launch and ignore its failure when the first closes", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  t.after(() => captures.releaseEnds());
  const macApps = new FakeMacApps();
  const { window: first, bar, chatGpt, diagnostics } = await openWindow(t, captures, macApps);
  await ProductBarHarness.pinIn(bar);
  const second = await first.openNewWindow();
  await assertWindow(second, chatGpt, true);
  mockActiveWindow(t, second);
  const barFocus = t.mock.fn(() => undefined);
  t.mock.method(bar, "focus", barFocus);
  t.mock.method(second.bar(), "focus", barFocus);
  const pending = macApps.holdNext();
  t.after(() => pending.resolve("opened"));
  await chooseClaudeForMac(first, true);
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  const firstFocus = first.focusRequests();

  await chooseClaudeForMac(second, true);
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  captures.holdEnds();
  const closed = first.close();
  assert.equal(first.window.isClosing, true);
  pending.resolve("failed");
  await nextTurn();

  await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);
  await assertWindow(second, chatGpt, true);
  assert.equal(barFocus.mock.callCount(), 0);
  assert.deepEqual(first.focusRequests(), firstFocus);
  assert.deepEqual(second.focusRequests(), []);
  assert.deepEqual(diagnostics, []);
  assert.equal(await ProductBarHarness.launchAlertOf(bar), undefined);
  assert.equal(await ProductBarHarness.launchAlertOf(second.bar()), undefined);
  captures.releaseEnds();
  await closed;

  await chooseClaudeForMac(second, true);
  assert.deepEqual(macApps.opened, ["claude-mac", "claude-mac"]);
  await assertWindow(second, chatGpt, true);
  assert.deepEqual(second.savedProducts(), []);
  assert.deepEqual(second.pinChanges(), [true]);
});

test("one window changes the default without changing its neighbor", async (t) => {
  const { window: first, chatGpt, claude, diagnostics } = await openWindow(t);
  const second = await first.openNewWindow();
  await second.select(claude.id);
  await assertWindow(second, claude, false);
  const firstPage = first.page(chatGpt.id);
  const secondPage = second.page(claude.id);

  await ProductBarHarness.pinIn(first.bar());
  assert.deepEqual(await ProductBarHarness.shortcutsOf(second.bar()), []);
  await ProductBarHarness.toggleTitleIn(second.bar());
  await ProductBarHarness.crashIn(second.bar());
  await ProductBarHarness.waitForTitle(second.bar(), "Claude", false);

  const third = await first.openNewWindow();
  await assertWindow(third, claude, true);
  await assertWindow(first, chatGpt, true);
  await assertWindow(second, claude, false);
  assert.equal(first.page(chatGpt.id), firstPage);
  assert.equal(second.page(claude.id), secondPage);
  assert.notEqual(third.page(claude.id), secondPage);
  assert.deepEqual(first.savedProducts(), [claude.id]);
  assert.deepEqual(first.pinChanges(), [true]);
  assert.deepEqual(diagnostics, [["title-bar", { product: claude.id, reason: "renderer-gone" }]]);
});

test("failed saves keep the draft and pass the product and pin choices to new windows", async (t) => {
  const { window, bar, claude, diagnostics } = await openWindow(t);
  window.failSaves(new Error("EACCES: /private/app-state.json"));
  const failure = ["app-state", { reason: "save-failed" }];

  await window.select(claude.id);
  await assertWindow(window, claude, false);
  assert.deepEqual(diagnostics, [failure]);
  const page = new TestSitePage(window.page(claude.id).webContents);
  await page.runInPage('document.body.appendChild(document.createElement("textarea")).value = "Hello"');

  await ProductBarHarness.pinIn(bar);

  await assertWindow(window, claude, true);
  assert.equal(await page.draft(), "Hello");
  await assertWindow(await window.openNewWindow(), claude, true);
  assert.deepEqual(diagnostics, [failure, failure]);

  await ProductBarHarness.clickPinIn(bar, "row", "Unpin menu");

  await assertWindow(window, claude, false);
  assert.equal(await page.draft(), "Hello");
  await assertWindow(await window.openNewWindow(), claude, false);
  assert.deepEqual(diagnostics, [failure, failure, failure]);
});

test("a pinned shortcut switches in place and shares the picker selection with the title", async (t) => {
  const { window, bar, chatGpt, claude, diagnostics } = await openWindow(t);
  await ProductBarHarness.pinIn(bar);
  const before = await ProductBarHarness.shortcutsOf(bar);
  const view = window.electronWindow().contentView.children.at(-1);
  assert.ok(view instanceof WebContentsView && view.webContents === bar);
  const heights: number[] = [];
  ProductBarHarness.observeLoads(bar, () => heights.push(view.getBounds().height));
  assert.deepEqual(window.savedProducts(), []);

  await ProductBarHarness.clickShortcutIn(bar, "Claude");

  assert.deepEqual(window.savedProducts(), [claude.id]);
  assert.deepEqual(window.shownProducts(), [claude.id]);
  await ProductBarHarness.waitForTitle(bar, "Claude", false);
  assert.deepEqual(heights, [36]);
  const after = await ProductBarHarness.shortcutsOf(bar);
  assert.deepEqual(after.map(({ bounds }) => bounds), before.map(({ bounds }) => bounds));
  assert.deepEqual(after.map(({ name, selected }) => ({ name, selected })), ProductBarHarness.marking("Claude"));

  await ProductBarHarness.clickShortcutIn(bar, "Claude");
  assert.deepEqual(window.savedProducts(), [claude.id, claude.id]);
  assert.deepEqual(heights, [36]);

  await ProductBarHarness.toggleTitleIn(bar);
  assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("Claude"));
  assert.ok(view.getBounds().height > 36);
  heights.length = 0;

  await ProductBarHarness.clickShortcutIn(bar, "ChatGPT");

  await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);
  assert.deepEqual(heights, [36]);
  assert.deepEqual(window.savedProducts(), [claude.id, claude.id, chatGpt.id]);
  assert.deepEqual(window.shownProducts(), [chatGpt.id]);
  assert.deepEqual(await ProductBarHarness.shortcutsOf(bar), before);
  assert.deepEqual(window.focusRequests(), []);
  assert.deepEqual(diagnostics, []);
});

test("the title reaches a hidden shortcut and widening restores the original order with the new selection", async (t) => {
  const { window, bar, chatGpt, claude, diagnostics } = await openWindow(t);
  const native = window.electronWindow();
  const { width, height } = native.getContentBounds();
  const narrow = process.platform === "darwin" ? 300 : 235;
  const chat = window.page(chatGpt.id);
  const draft = new TestSitePage(chat.webContents);
  await draft.runInPage('document.body.appendChild(document.createElement("textarea")).value = "Hello"');
  await ProductBarHarness.pinIn(bar);
  await assertWindow(window, chatGpt, true);

  const loads = ProductBarHarness.loadsOf(bar);
  async function resize(page: ProductView, target: number, count: number) {
    const before = loads.length;
    native.setContentSize(target, height);
    await Poll.until(`page at ${target}px with ${count} shortcuts`, async () => {
      if (page.view.getBounds().width !== target) return undefined;
      return (await ProductBarHarness.shortcutsOf(bar)).length === count ? true : undefined;
    });
    const bounds = { x: 0, y: 36, width: target, height: height - 36 };
    assert.deepEqual(page.view.getBounds(), bounds);
    assert.equal(loads.length, before);
    return bounds;
  }

  const inset = await resize(chat, narrow, 0);
  assert.equal((await ProductBarHarness.pinControl(bar, "row")).name, "Unpin menu");
  assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "ChatGPT", expanded: false });
  assert.deepEqual(window.shownProducts(), [chatGpt.id]);
  assert.deepEqual(window.savedProducts(), []);
  assert.equal(await draft.draft(), "Hello");

  await ProductBarHarness.toggleTitleIn(bar);
  assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("ChatGPT"));
  assert.deepEqual(chat.view.getBounds(), inset);
  await ProductBarHarness.clickIn(bar, "Claude");
  await ProductBarHarness.waitForTitle(bar, "Claude", false);
  const selected = window.page(claude.id);
  await Poll.until("loaded Claude page", () =>
    selected.webContents.getURL() === window.site(claude.id).url.href && !selected.webContents.isLoading() ? true : undefined,
  );
  const page = new TestSitePage(selected.webContents);
  const documentStart = await page.runInPage("performance.timeOrigin");
  assert.deepEqual(selected.view.getBounds(), inset);
  assert.deepEqual(window.shownProducts(), [claude.id]);
  assert.deepEqual(window.savedProducts(), [claude.id]);
  assert.equal(native.getTitle(), "Claude");

  const wide = await resize(selected, width, 2);
  await assertWindow(window, claude, true);
  assert.equal(await page.runInPage("performance.timeOrigin"), documentStart);
  assert.equal(native.getTitle(), "Claude");
  await ProductBarHarness.toggleTitleIn(bar);
  assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("Claude"));
  assert.deepEqual(selected.view.getBounds(), wide);
  assert.deepEqual(window.savedProducts(), [claude.id]);
  assert.deepEqual(window.pinChanges(), [true]);
  assert.equal(await draft.draft(), "Hello");
  assert.deepEqual(diagnostics, []);
});

test("the picker marks the visible page immediately and a slow first load cannot undo a later choice", async (t) => {
  const { window, chatGpt, claude, bar, diagnostics } = await openWindow(t);
  const held = new HeldAnswers();
  window.site(claude.id).answer("/", held.answer);
  await ProductBarHarness.toggleTitleIn(bar);
  const loads = ProductBarHarness.loadsOf(bar);

  await ProductBarHarness.clickIn(bar, "Claude");
  await held.waitFor(1);

  assert.deepEqual(window.shownProducts(), [claude.id]);
  assert.deepEqual(window.savedProducts(), [claude.id]);
  assert.equal(window.electronWindow().getTitle(), "Claude");
  assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "Claude", expanded: false });
  assert.equal(loads.length, 1);

  await ProductBarHarness.toggleTitleIn(bar);
  assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("Claude"));
  await ProductBarHarness.clickIn(bar, "ChatGPT");
  const loaded = once(window.page(claude.id).webContents, "did-finish-load");
  held.release(ProductPageHarness.startPage);
  await loaded;

  assert.deepEqual(window.shownProducts(), [chatGpt.id]);
  assert.deepEqual(window.savedProducts(), [claude.id, chatGpt.id]);
  assert.equal(window.electronWindow().getTitle(), "ChatGPT");
  assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "ChatGPT", expanded: false });
  assert.deepEqual(window.focusRequests(), []);
  assert.deepEqual(diagnostics, []);
});

for (const result of ["success", "failure", "failed retry"]) {
  test(`a superseded title load (${result}) leaves the newer picker open without moving focus`, async (t) => {
    const { window, bar, chatGpt, claude, diagnostics } = await openWindow(t);
    const first = holdPickerLoad(window);
    let pending = first;
    if (result === "failed retry") {
      pending = ProductBarHarness.holdNextLoad(bar);
      first.reject(new Error("Private initial failure"));
      await nextTurn();
    }
    await window.select(claude.id);
    await ProductBarHarness.waitForTitle(bar, "Claude", false);
    window.window.openPicker();
    await ProductBarHarness.waitForTitle(bar, "Claude", true);
    const loads = ProductBarHarness.loadsOf(bar);
    mockActiveWindow(t, window);

    if (result === "success") pending.resolve();
    else pending.reject(new Error("Superseded picker"));
    await nextTurn();

    assert.equal(loads.length, 0);
    assert.deepEqual(diagnostics, result === "failed retry" ? [["title-bar", { product: chatGpt.id, reason: "load-failed" }]] : []);
    assert.deepEqual(window.focusRequests(), []);
    assert.deepEqual(window.savedProducts(), [claude.id]);
    assert.deepEqual(window.shownProducts(), [claude.id]);
    assert.equal(window.electronWindow().getTitle(), "Claude");
    assert.deepEqual(await ProductBarHarness.titleOf(bar), { name: "Claude", expanded: true });
    assert.deepEqual(await ProductBarHarness.linksOf(bar), ProductBarHarness.marking("Claude"));
  });
}

test("a late success cannot start a second recovery when the current retry fails", async (t) => {
  const { window, bar, claude, diagnostics } = await openWindow(t);
  const earlier = holdPickerLoad(window);
  await window.select(claude.id);
  await ProductBarHarness.waitForTitle(bar, "Claude", false);
  const loads = ProductBarHarness.loadsOf(bar);
  const picker = holdPickerLoad(window);
  const retry = ProductBarHarness.holdNextLoad(bar);
  picker.reject(new Error("Current picker failed"));
  await nextTurn();

  earlier.resolve();
  await nextTurn();
  retry.reject(new Error("Current retry failed"));
  await nextTurn();

  assert.equal(loads.length, 0);
  assert.deepEqual(diagnostics, [["title-bar", { product: claude.id, reason: "load-failed" }]]);
  assert.deepEqual(window.focusRequests(), []);
});

test("a pending picker failure during shutdown leaves the product page alive until capture ends", async (t) => {
  const captures = new FakePageCaptures<ProductView>();
  t.after(() => captures.releaseEnds());
  const { window, bar, chatGpt, diagnostics } = await openWindow(t, captures);
  const page = window.page(chatGpt.id);
  const loads = ProductBarHarness.loadsOf(bar);
  const pending = holdPickerLoad(window);
  captures.holdEnds();
  const closed = window.close();
  assert.equal(window.window.isClosing, true);

  pending.reject(new Error("The window is closing"));
  await nextTurn();

  assert.equal(loads.length, 0);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(window.focusRequests(), []);
  assert.equal(page.webContents.isDestroyed(), false);
  assert.equal(bar.isDestroyed(), false);
  captures.releaseEnds();
  await closed;
  assert.equal(page.webContents.isDestroyed(), true);
  assert.equal(bar.isDestroyed(), true);
});

for (const state of ["active", "inactive", "background"]) {
  test(`a current picker failure reports only the operation, product and reason and respects focus (${state})`, async (t) => {
    const { window, bar, claude, diagnostics } = await openWindow(t);
    await window.select(claude.id);
    await ProductBarHarness.waitForTitle(bar, "Claude", false);
    const pending = holdPickerLoad(window);
    if (state !== "background") t.mock.getter(ScreenPresentation.prototype, "givesFocus", () => true);
    t.mock.method(window.electronWindow(), "isFocused", () => state !== "inactive");

    pending.reject(new Error("Private draft at https://example.test/private"));
    await nextTurn();

    assert.deepEqual(diagnostics, [["title-bar", { product: claude.id, reason: "load-failed" }]]);
    assert.deepEqual(window.focusRequests(), state === "active" ? [claude.id] : []);
    assert.deepEqual(window.savedProducts(), [claude.id]);
    await ProductBarHarness.waitForTitle(bar, "Claude", false);
  });
}

for (const overlay of ["picker", "launch alert"]) {
  test(`a synchronous ${overlay} failure never sends focus back to the collapsed title`, async (t) => {
    const macApps = new FakeMacApps();
    const { window, bar, chatGpt, diagnostics } = await openWindow(t, undefined, macApps);
    if (overlay === "launch alert") await ProductBarHarness.pinIn(bar);
    const barFocus = t.mock.method(bar, "focus", () => undefined);
    mockActiveWindow(t, window);
    t.mock.method(bar, "loadURL", () => {
      throw new Error("Private failure");
    }, { times: 1 });

    if (overlay === "picker") window.window.openPicker();
    else {
      macApps.result = "failed";
      await ProductBarHarness.clickMacShortcutIn(bar, "Claude");
    }

    await ProductBarHarness.waitForTitle(bar, "ChatGPT", false);
    assert.equal(barFocus.mock.callCount(), 0);
    const titleError = ["title-bar", { product: chatGpt.id, reason: "load-failed" }];
    if (overlay === "picker") {
      assert.deepEqual(window.focusRequests(), [chatGpt.id]);
      assert.deepEqual(diagnostics, [titleError]);
    } else {
      assert.equal(window.focusRequests().at(-1), chatGpt.id);
      assert.deepEqual(diagnostics, [["mac-app", { id: "claude-mac", reason: "failed" }], titleError]);
    }
  });
}

for (const [before, after, restore] of [
  ["page", "title", true],
  ["page", "page", false],
  ["title", "title", false],
] as const) {
  test(`a closed title crash restores focus only if the retry took it from the page (${before} to ${after})`, async (t) => {
    const { window, bar, claude, diagnostics } = await openWindow(t);
    await window.select(claude.id);
    await ProductBarHarness.waitForTitle(bar, "Claude", false);
    let focus: "page" | "title" = before;
    mockActiveWindow(t, window);
    t.mock.method(window.page(claude.id).webContents, "isFocused", () => focus === "page");
    t.mock.method(bar, "isFocused", () => focus === "title");
    const load = bar.loadURL.bind(bar);
    t.mock.method(bar, "loadURL", (url: string) => {
      // Starting the replacement renderer can change focus before loadURL returns on macOS.
      focus = after;
      return load(url);
    });

    await ProductBarHarness.crashIn(bar);

    const expected = restore ? [claude.id] : [];
    assert.deepEqual(window.focusRequests(), expected);
    await ProductBarHarness.waitForTitle(bar, "Claude", false);
    assert.deepEqual(window.focusRequests(), expected);
    assert.deepEqual(window.savedProducts(), [claude.id]);
    assert.deepEqual(diagnostics, [["title-bar", { product: claude.id, reason: "renderer-gone" }]]);
  });
}
