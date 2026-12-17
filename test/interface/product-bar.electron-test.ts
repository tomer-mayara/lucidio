import assert from "node:assert/strict";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { setImmediate as nextTurn, setTimeout as delay } from "node:timers/promises";
import { BaseWindow, WebContentsView, nativeTheme, session, webContents, type WebContents, type WebPreferences } from "electron";
import { FakeMacApps } from "../fixtures/fake-mac-apps.ts";
import { ProductBarHarness, type BarClick } from "../fixtures/product-bar-harness.ts";
import { TestSitePage } from "../fixtures/test-site-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

/** The web preferences of a page. Electron 45 has this method, but its types do not name it. */
function webPreferencesOf(contents: WebContents): WebPreferences | null {
  return (contents as WebContents & { getLastWebPreferences(): WebPreferences | null }).getLastWebPreferences();
}

test("the bar loads its page with javascript off and with no preload", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const preferences = webPreferencesOf(harness.contents);

  assert.equal(preferences?.javascript, false);
  assert.equal(preferences.sandbox, true);
  assert.equal(preferences.nodeIntegration, false);
  assert.equal(preferences.contextIsolation, true);
  assert.equal(preferences.preload, undefined);
  assert.deepEqual(harness.contents.session.getPreloadScripts(), []);
  await assert.rejects(harness.contents.executeJavaScript("1 + 1", true));
  assert.deepEqual(await ProductBarHarness.titleOf(harness.contents), { name: "ChatGPT", expanded: false });
  assert.deepEqual(await harness.links(), []);
});

test("the title opens and closes the Web picker without selecting a product or leaving the bar", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const { contents } = harness;

  await ProductBarHarness.toggleTitleIn(contents);
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "ChatGPT", expanded: true });
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("ChatGPT"));
  assert.equal(harness.bar.isOpen, true);

  await ProductBarHarness.toggleTitleIn(contents);
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "ChatGPT", expanded: false });
  assert.deepEqual(await harness.links(), []);
  assert.equal(harness.bar.isOpen, false);
  assert.deepEqual(harness.selections, []);
  for (const address of harness.navigations) assert.match(address, /^data:text\/html/);
});

async function claudeDestinations(t: TestContext) {
  const macApps = new FakeMacApps();
  const harness = ProductBarHarness.create(t, 800, [ProductBarHarness.claude], macApps);
  await harness.bar.load();
  return { harness, contents: harness.contents, macApps };
}

test("choosing Claude for Mac beside Claude Web closes the picker and restores focus before opening the app", async (t) => {
  const { harness, contents, macApps } = await claudeDestinations(t);
  await ProductBarHarness.toggleTitleIn(contents);

  const [web] = await harness.webControls();
  const [mac] = await harness.macControls();
  assert.equal(web.name, "Claude, Web");
  assert.equal(web.selected, true);
  assert.equal(mac?.name, "Open Claude, Mac app");
  assert.equal(mac.tooltip, mac.name);
  assert.equal(mac.selected, false);
  assert.equal(mac.icon?.mark, "logo");
  assert.equal(mac.bounds.y, web.bounds.y);
  assert.ok(mac.bounds.x > web.bounds.x + web.bounds.width + 1);

  const open = macApps.open.bind(macApps);
  const atLaunch: { height: number; pageReturns: number }[] = [];
  t.mock.method(macApps, "open", (id: string) => {
    atLaunch.push({ height: harness.bar.view.getBounds().height, pageReturns: harness.pageReturns });
    return open(id);
  });
  await ProductBarHarness.clickMacIn(contents, "Claude");

  assert.deepEqual(atLaunch, [{ height: 36, pageReturns: 1 }]);
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.deepEqual(harness.selections, []);
  assert.equal(harness.pageReturns, 1);
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "Claude", expanded: false });
});

test("an unavailable Mac app replaces the picker with an accessible alert and reports only its ID and reason", async (t) => {
  const { harness, contents, macApps } = await claudeDestinations(t);
  macApps.result = "unavailable";
  await ProductBarHarness.toggleTitleIn(contents);
  await ProductBarHarness.clickMacIn(contents, "Claude");

  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.deepEqual(await ProductBarHarness.waitForLaunchAlert(contents), {
    name: "Couldn’t open Claude for Mac",
    description: "Check that the app is installed.",
    actions: ["Dismiss", "Try again"],
  });
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "Claude", expanded: false });
  assert.deepEqual(await harness.macControls(), []);
  assert.ok(harness.bar.view.getBounds().height > 36);
  assert.deepEqual(harness.diagnostics, [["mac-app", { id: "claude-mac", reason: "unavailable" }]]);
  assert.deepEqual(harness.selections, []);
});

async function failedLaunch(t: TestContext) {
  const fixture = await claudeDestinations(t);
  const { harness, contents, macApps } = fixture;
  await harness.focusForKeyboard(t);
  macApps.result = "failed";
  await ProductBarHarness.toggleTitleIn(contents);
  await ProductBarHarness.clickMacIn(contents, "Claude");
  const alert = await ProductBarHarness.waitForLaunchAlert(contents);
  assert.equal(alert.description, "Try again or open the app from Applications.");
  await harness.waitForFocus("launchActions", "Dismiss");
  return fixture;
}

for (const action of ["Dismiss", "Escape", "outside click"] as const) {
  test(`${action} closes the Mac launch alert and returns focus to the page`, async (t) => {
    const { harness, contents, macApps } = await failedLaunch(t);
    const closed = once(contents, "did-finish-load", { signal: AbortSignal.timeout(5_000) });

    if (action === "Escape") assert.equal(await harness.pressEscape(), true);
    else if (action === "outside click") harness.clickOutside();
    else await ProductBarHarness.clickLaunchActionIn(contents, action);
    await closed;

    assert.equal(await ProductBarHarness.launchAlertOf(contents), undefined);
    assert.equal(harness.bar.view.getBounds().height, 36);
    assert.equal(harness.pageReturns, 2);
    assert.deepEqual(harness.selections, []);
    assert.deepEqual(macApps.opened, ["claude-mac"]);
  });
}

test("the Mac launch alert fits below the title and Tab then Enter retries the failed app", async (t) => {
  const { harness, contents, macApps } = await failedLaunch(t);
  await harness.resize(320, 145);
  const actions = await ProductBarHarness.launchActionsOf(contents);
  assert.equal(actions.length, 2);
  for (const { bounds } of actions) {
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
    assert.ok(bounds.y >= 36 && bounds.y + bounds.height <= 145);
  }
  macApps.result = "opened";
  harness.press("Tab");
  await harness.waitForFocus("launchActions", "Try again");
  const closed = once(contents, "did-finish-load", { signal: AbortSignal.timeout(5_000) });
  harness.press("Enter");
  await closed;
  assert.equal(await ProductBarHarness.launchAlertOf(contents), undefined);
  assert.equal(harness.bar.view.getBounds().height, 36);
  assert.deepEqual(macApps.opened, ["claude-mac", "claude-mac"]);
  assert.deepEqual(harness.diagnostics, [["mac-app", { id: "claude-mac", reason: "failed" }]]);
  assert.deepEqual(harness.selections, []);
});

test("a repeat click on a pending Mac shortcut leaves focus alone and the first failure shows one alert", async (t) => {
  const { harness, contents, macApps } = await claudeDestinations(t);
  await ProductBarHarness.pinIn(contents);
  const loads = ProductBarHarness.loadsOf(contents);
  const pending = macApps.holdNext();
  await ProductBarHarness.clickMacShortcutIn(contents, "Claude");
  const returns = harness.pageReturns;

  await ProductBarHarness.clickMacShortcutIn(contents, "Claude");
  assert.equal(harness.pageReturns, returns);
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.equal(loads.length, 0);
  assert.deepEqual(harness.diagnostics, []);

  pending.reject(new Error("private path"));
  assert.deepEqual(await ProductBarHarness.waitForLaunchAlert(contents), {
    name: "Couldn’t open Claude for Mac",
    description: "Try again or open the app from Applications.",
    actions: ["Dismiss", "Try again"],
  });
  assert.equal(loads.length, 1);
  assert.deepEqual(harness.diagnostics, [["mac-app", { id: "claude-mac", reason: "failed" }]]);
});

test("a delayed Mac launch failure reports the error without replacing a reopened picker", async (t) => {
  const { harness, contents, macApps } = await claudeDestinations(t);
  const pending = macApps.holdNext();
  await ProductBarHarness.toggleTitleIn(contents);
  await ProductBarHarness.clickMacIn(contents, "Claude");
  await ProductBarHarness.toggleTitleIn(contents);

  pending.resolve("failed");
  await nextTurn();

  assert.deepEqual(harness.diagnostics, [["mac-app", { id: "claude-mac", reason: "failed" }]]);
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "Claude", expanded: true });
  assert.equal(await ProductBarHarness.launchAlertOf(contents), undefined);
});

test("the pinned Mac shortcut works without a redraw and moves into +1 at a narrow width", async (t) => {
  const { harness, contents, macApps } = await claudeDestinations(t);
  await ProductBarHarness.pinIn(contents);
  const loads = ProductBarHarness.loadsOf(contents);
  const [web] = await ProductBarHarness.shortcutsOf(contents);
  const [mac] = await ProductBarHarness.macShortcutsOf(contents);
  assert.equal(web.selected, true);
  assert.equal(mac.name, "Open Claude, Mac app");
  assert.equal(mac.tooltip, mac.name);
  assert.equal(mac.selected, false);
  assert.ok(mac.bounds.x >= web.bounds.x + web.bounds.width);
  assert.deepEqual([mac.bounds.y, mac.bounds.width, mac.bounds.height], [web.bounds.y, 34, 28]);

  await ProductBarHarness.clickMacShortcutIn(contents, "Claude");
  assert.deepEqual(macApps.opened, ["claude-mac"]);
  assert.equal(harness.pageReturns, 2);
  await harness.resize(process.platform === "darwin" ? 315 : 245);
  assert.equal((await harness.overflowControl())?.text, "+1");
  assert.deepEqual(await ProductBarHarness.macShortcutsOf(contents), []);
  assert.equal(loads.length, 0);

  await harness.clickOverflow();
  await ProductBarHarness.clickMacIn(contents, "Claude");
  assert.deepEqual(macApps.opened, ["claude-mac", "claude-mac"]);
  assert.deepEqual(harness.selections, []);
});

test("the picker scrolls to the focused row when its headings and a row cannot fit together", async (t) => {
  const { harness, contents } = await claudeDestinations(t);
  await harness.focusForKeyboard(t);
  await ProductBarHarness.toggleTitleIn(contents);
  await harness.waitForFocus("web", "Claude, Web");
  await harness.resize(300, 100);
  harness.press("Tab");
  await harness.waitForFocus("mac", "Open Claude, Mac app");

  const [, , , , list] = await harness.pickerBounds();
  const [{ bounds }] = await harness.macControls();
  assert.ok(list.height >= bounds.height);
  assert.ok(bounds.y >= 40 && bounds.y + bounds.height <= 96);
  assert.ok((await harness.titleControl()).bounds.y >= 0);
});

test("a short picker keeps the Web and Mac headings and a full row in each group visible", async (t) => {
  const { harness, contents } = await claudeDestinations(t);
  await ProductBarHarness.toggleTitleIn(contents);
  await harness.resize(300, 145);
  await harness.focusForKeyboard(t);
  const [webChoice] = await harness.webControls();
  const [macChoice] = await harness.macControls();
  const [heading, webHeading, webList, macHeading, macList] = await harness.pickerBounds();
  assert.ok(heading.y >= 36);
  for (const [label, list, choice] of [[webHeading, webList, webChoice.bounds], [macHeading, macList, macChoice.bounds]]) {
    assert.ok(label.y >= heading.y + heading.height && label.y + label.height <= list.y);
    assert.equal(choice.height, 40);
    assert.ok(list.height >= choice.height, `The picker shows only ${list.height}px of a 40px row.`);
    assert.ok(list.y + list.height <= 145);
    assert.ok(choice.y >= list.y && choice.y + choice.height <= list.y + list.height);
  }
});

for (const location of ["picker", "row"] as const) {
  test(`pinning and unpinning from the ${location} each close the open picker in one redraw`, async (t) => {
    const harness = await ProductBarHarness.open(t);
    const { contents } = harness;
    assert.deepEqual(await ProductBarHarness.shortcutsOf(contents), []);
    await ProductBarHarness.toggleTitleIn(contents);
    const loads = ProductBarHarness.loadsOf(contents);

    await ProductBarHarness.clickPinIn(contents, "picker", "Pin menu");

    assert.equal(loads.length, 1);
    assert.equal(harness.bar.view.getBounds().height, 36);
    assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "ChatGPT", expanded: false });
    assert.equal(harness.pageReturns, 1);
    await ProductBarHarness.toggleTitleIn(contents);
    assert.deepEqual(await harness.links(), ProductBarHarness.marking("ChatGPT"));
    assert.equal((await ProductBarHarness.shortcutsOf(contents)).length, 2);

    await ProductBarHarness.clickPinIn(contents, location, "Unpin menu");

    assert.equal(loads.length, 3);
    assert.equal(harness.bar.view.getBounds().height, 36);
    assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: "ChatGPT", expanded: false });
    assert.deepEqual(await ProductBarHarness.shortcutsOf(contents), []);
    assert.equal(harness.pageReturns, 2);
    assert.deepEqual(harness.selections, []);
  });
}

test("an outside click shrinks the picker without selecting a product", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  const loads = ProductBarHarness.loadsOf(harness.contents);

  harness.clickOutside();

  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  assert.equal(harness.bar.view.getBounds().height, 36);
  assert.deepEqual(harness.selections, []);
  assert.equal(harness.pageReturns, 0);
  assert.equal(loads.length, 1);
  for (const address of harness.requests) assert.match(address, /^data:/);
});

test("Escape returns to the title that opened the picker, even after a repeated View command", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await harness.focusForKeyboard(t);
  harness.press("Tab");
  await harness.waitForFocus("title", "ChatGPT, Web");
  harness.press("Enter");
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  await harness.waitForFocus("web", "ChatGPT, Web");
  harness.bar.openPicker();
  harness.press("Down");
  await harness.waitForFocus("web", "Claude, Web");

  assert.equal(await harness.pressEscape(), true);

  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  await harness.waitForFocus("title", "ChatGPT, Web");
  assert.equal(harness.bar.view.getBounds().height, 36);
  assert.equal(harness.pageReturns, 0);
  assert.deepEqual(harness.selections, []);
});

test("a second title press restores focus to the title, while reselecting leaves it unfocused", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await harness.focusForKeyboard(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);

  await ProductBarHarness.toggleTitleIn(harness.contents);
  await harness.waitForFocus("title", "ChatGPT, Web");

  await harness.click("ChatGPT");
  assert.equal(await harness.focusedLink(), undefined);
  assert.equal(harness.pageReturns, 0);
  assert.deepEqual(harness.selections, ["chatgpt-webapp"]);
});

test("Escape returns to the page once when the View command opened the picker", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await harness.focusForKeyboard(t);
  harness.bar.openPicker();
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  await harness.waitForFocus("web", "ChatGPT, Web");

  assert.equal(await harness.pressEscape(), true);

  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  assert.equal(await harness.focusedLink(), undefined);
  assert.equal(await harness.pressEscape(), false);
  assert.equal(harness.pageReturns, 1);
  assert.deepEqual(harness.selections, []);
});

test("Escape in an unfocused bar and dismissal on blur never request focus", async (t) => {
  const harness = await ProductBarHarness.open(t);
  harness.bar.openPicker();
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  assert.equal(harness.contents.isFocused(), false);

  assert.equal(await harness.pressEscape(), false);
  assert.equal(harness.bar.isOpen, true);
  harness.bar.dismissOverlay();

  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  assert.equal(harness.pageReturns, 0);
  assert.deepEqual(harness.selections, []);
});

test("the keyboard moves focus between the title and the Web choices and Enter selects once", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await harness.focusForKeyboard(t);
  harness.press("Tab");
  await harness.waitForFocus("title", "ChatGPT, Web");

  harness.bar.openPicker();
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  await harness.waitForFocus("web", "ChatGPT, Web");
  harness.press("Down");
  await harness.waitForFocus("web", "Claude, Web");
  harness.press("Shift+Tab");
  await harness.waitForFocus("pickerPin", "Pin menu");
  harness.press("Shift+Tab");
  await harness.waitForFocus("title", "ChatGPT, Web");
  harness.press("Tab");
  await harness.waitForFocus("pickerPin", "Pin menu");
  harness.press("Tab");
  await harness.waitForFocus("web", "Claude, Web");
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("ChatGPT"));
  assert.deepEqual(harness.selections, []);

  harness.press("Enter");
  await ProductBarHarness.waitForTitle(harness.contents, "Claude", false);
  assert.deepEqual(harness.selections, ["claude-webapp"]);

  harness.bar.openPicker();
  await ProductBarHarness.waitForTitle(harness.contents, "Claude", true);
  await harness.waitForFocus("web", "Claude, Web");
  harness.press("Up");
  await harness.waitForFocus("web", "ChatGPT, Web");
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("Claude"));
  harness.press("Enter");
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  assert.deepEqual(harness.selections, ["claude-webapp", "chatgpt-webapp"]);
});

function useAppearance(t: TestContext, appearance: "light" | "dark"): void {
  const original = nativeTheme.themeSource;
  t.after(() => {
    nativeTheme.themeSource = original;
  });
  nativeTheme.themeSource = appearance;
}

async function tabThroughFirstTwoShortcuts(harness: ProductBarHarness): Promise<void> {
  harness.press("Tab");
  await harness.waitForFocus("title", "ChatGPT, Web");
  harness.press("Tab");
  await harness.waitForFocus("shortcuts", "ChatGPT, Web");
  harness.press("Tab");
  await harness.waitForFocus("shortcuts", "Claude, Web");
}

for (const appearance of ["light", "dark"] as const) {
  test(`service marks, names and keyboard focus fit the title and Web rows in ${appearance} mode`, async (t) => {
    useAppearance(t, appearance);
    const harness = await ProductBarHarness.open(t, 320);
    await harness.focusForKeyboard(t);
    assert.equal(harness.bar.view.getBounds().height, 36);
    harness.press("Tab");
    await harness.waitForFocus("title", "ChatGPT, Web");
    const title = await harness.titleControl();
    assert.equal(title.tooltip, "ChatGPT, Web");
    assert.equal(title.icon?.mark, "logo");
    assert.deepEqual([title.icon?.bounds.width, title.icon?.bounds.height], [16, 16]);
    assert.ok(process.platform === "darwin" ? title.bounds.x >= 78 : title.bounds.x < 20);
    assert.ok(title.bounds.y >= 0 && title.bounds.y + title.bounds.height <= 36);
    assert.ok(title.bounds.x + title.bounds.width <= 320 - 28);

    harness.press("Enter");
    await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
    await harness.waitForFocus("web", "ChatGPT, Web");
    for (const width of [320, 736, 1024]) {
      harness.bar.view.setBounds({ ...harness.bar.view.getBounds(), width });
      assert.deepEqual((await harness.titleControl()).bounds, title.bounds);
      const choices = await harness.webControls();
      assert.deepEqual(choices.map(({ name }) => name), ["ChatGPT, Web", "Claude, Web"]);
      assert.ok(choices[0].bounds.y >= 36);
      assert.ok(choices[0].bounds.y + choices[0].bounds.height <= choices[1].bounds.y);
      for (const { bounds, icon, name, tooltip } of choices) {
        assert.equal(tooltip, name);
        assert.equal(bounds.height, 40);
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
        assert.equal(icon?.mark, "logo");
        assert.deepEqual(icon.bounds, { x: bounds.x + 10, y: bounds.y + 10, width: 20, height: 20 });
      }
    }
    harness.press("Down");
    await harness.waitForFocus("web", "Claude, Web");
    harness.press("Enter");
    await ProductBarHarness.waitForTitle(harness.contents, "Claude", false);
    const next = await harness.titleControl();
    assert.equal(next.tooltip, "Claude, Web");
    assert.deepEqual(next.bounds, title.bounds);
    assert.deepEqual(next.icon, title.icon);
    for (const request of harness.requests) assert.match(request, /^data:/);
  });

  test(`the pinned row fits and supports keyboard navigation and unpinning in ${appearance} mode`, async (t) => {
    useAppearance(t, appearance);
    const harness = await ProductBarHarness.open(t, 320);
    const { contents } = harness;
    await harness.focusForKeyboard(t);
    harness.bar.openPicker();
    await ProductBarHarness.waitForTitle(contents, "ChatGPT", true);
    await harness.waitForFocus("web", "ChatGPT, Web");
    harness.press("Shift+Tab");
    await harness.waitForFocus("pickerPin", "Pin menu");
    harness.press("Enter");
    await ProductBarHarness.waitForTitle(contents, "ChatGPT", false);

    for (const width of [320, 736, 1024]) {
      harness.bar.view.setBounds({ x: 0, y: 0, width, height: 36 });
      const compact = width === 320;
      const title = await harness.titleControl(compact);
      assert.equal(title.name, "ChatGPT, Web");
      assert.equal(title.bounds.width, compact ? 48 : 103);
      if (compact) assert.equal(title.icon?.mark, "logo");
      if (process.platform === "darwin") assert.ok(title.bounds.x >= 78);
      const shortcuts = await ProductBarHarness.shortcutsOf(contents);
      assert.deepEqual(shortcuts.map(({ name, selected }) => ({ name, selected })), ProductBarHarness.marking("ChatGPT"));
      let right = title.bounds.x + title.bounds.width;
      for (const { name, tooltip, icon, bounds } of shortcuts) {
        assert.equal(tooltip, name);
        assert.equal(icon?.mark, "logo");
        assert.deepEqual([bounds.width, bounds.height], [34, 28]);
        assert.deepEqual(icon.bounds, { x: bounds.x + 8, y: bounds.y + 5, width: 18, height: 18 });
        assert.ok(bounds.x >= right && bounds.y >= 0 && bounds.y + bounds.height <= 36);
        right = bounds.x + bounds.width;
      }
      const unpin = await ProductBarHarness.pinControl(contents, "row");
      assert.equal(unpin.tooltip, "Unpin menu");
      assert.ok(unpin.bounds.x >= right && unpin.bounds.x + unpin.bounds.width <= width - 28);
    }

    await tabThroughFirstTwoShortcuts(harness);
    harness.press("Tab");
    await harness.waitForFocus("rowPin", "Unpin menu");
    const loaded = once(contents, "did-finish-load", { signal: AbortSignal.timeout(5_000) });
    harness.press("Enter");
    await loaded;
    assert.deepEqual(await ProductBarHarness.shortcutsOf(contents), []);
    assert.equal(harness.pageReturns, 2);
    assert.deepEqual(harness.selections, []);
    for (const request of harness.requests) assert.match(request, /^data:/);
  });
}

const twoShortcuts = process.platform === "darwin" ? 349 : 279;
const allShortcuts = process.platform === "darwin" ? 519 : 449;
const noShortcuts = process.platform === "darwin" ? 314 : 244;

async function pinnedEight(t: TestContext, products = ProductBarHarness.eightChoices, macApps?: FakeMacApps) {
  const harness = ProductBarHarness.create(t, 800, products, macApps);
  await harness.bar.load();
  await harness.focusForKeyboard(t);
  await ProductBarHarness.pinIn(harness.contents);
  await harness.resize(twoShortcuts);
  return harness;
}

test("Enter opens +6 and Escape restores focus to the count", async (t) => {
  const harness = await pinnedEight(t);
  const count = await harness.overflowControl();
  assert.equal(count?.text, "+6");
  assert.equal(count.name, "Show 6 more agents");
  assert.equal(count.tooltip, count.name);
  assert.equal(count.expanded, "false");
  await tabThroughFirstTwoShortcuts(harness);
  harness.press("Tab");
  await harness.waitForFocus("overflow", count.name);
  harness.press("Enter");
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  await harness.waitForFocus("web", "ChatGPT, Web");
  assert.equal((await harness.overflowControl())?.expanded, "true");
  assert.equal(await harness.pressEscape(), true);
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  await harness.waitForFocus("overflow", count.name);
  assert.deepEqual(harness.selections, []);
});

test("+6 reaches hidden Web and Mac choices and widening restores both groups in offer order", async (t) => {
  const products = ProductBarHarness.eightChoices.slice(0, 5);
  const macApps = new FakeMacApps([
    { id: "claude-mac", name: "Claude" },
    { id: "notes", name: "Notes" },
    { id: "mail", name: "Mail" },
  ]);
  const harness = await pinnedEight(t, products, macApps);
  const { contents } = harness;
  const prefix = await ProductBarHarness.shortcutsOf(contents);
  assert.deepEqual(prefix.map(({ name }) => name), ["ChatGPT, Web", "Claude, Web"]);
  assert.deepEqual(await ProductBarHarness.macShortcutsOf(contents), []);
  const count = await harness.overflowControl();
  assert.equal(count?.text, "+6");
  assert.equal(count.bounds.x, prefix[1].bounds.x + prefix[1].bounds.width);
  await harness.clickOverflow();
  const webNames = products.map(({ name }) => `${name}, Web`);
  const macNames = macApps.offered.map(({ name }) => `Open ${name}, Mac app`);
  assert.deepEqual((await harness.links()).map(({ name }) => name), webNames);
  assert.deepEqual((await harness.macControls()).map(({ name }) => name), macNames);
  assert.deepEqual(harness.selections, []);
  assert.deepEqual(macApps.opened, []);

  const fifth = products[4];
  await ProductBarHarness.clickIn(contents, fifth.name);
  assert.deepEqual(await ProductBarHarness.titleOf(contents), { name: fifth.name, expanded: false });
  assert.deepEqual((await ProductBarHarness.shortcutsOf(contents)).map(({ bounds }) => bounds), prefix.map(({ bounds }) => bounds));
  await harness.clickOverflow();
  const marked = webNames.map((name, index) => ({ name, selected: index === 4 }));
  assert.deepEqual(await harness.links(), marked);
  await harness.waitForFocus("web", webNames[4]);
  harness.press("Tab");
  await harness.waitForFocus("mac", "Open Claude, Mac app");
  harness.press("Down");
  await harness.waitForFocus("mac", "Open Notes, Mac app");
  await harness.resize(320, 145);
  const [, , , heading, list] = await harness.pickerBounds();
  const notes = (await harness.macControls())[1].bounds;
  assert.ok(heading.y + heading.height <= list.y && list.y + list.height <= 145);
  assert.ok(notes.y >= list.y && notes.y + notes.height <= list.y + list.height);
  harness.press("Enter");
  await ProductBarHarness.waitForTitle(contents, fifth.name, false);

  const loads = ProductBarHarness.loadsOf(contents);
  await harness.resize(800);
  const web = await ProductBarHarness.shortcutsOf(contents);
  const mac = await ProductBarHarness.macShortcutsOf(contents);
  assert.deepEqual(web.map(({ name, selected }) => ({ name, selected })), marked);
  assert.deepEqual(mac.map(({ name }) => name), macNames);
  assert.ok(mac.every(({ selected }) => !selected));
  assert.ok(mac[0].bounds.x >= web[4].bounds.x + web[4].bounds.width);
  assert.equal(await harness.overflowControl(), undefined);
  assert.equal(loads.length, 0);
  assert.deepEqual(harness.selections, [fifth.id]);
  assert.deepEqual(macApps.opened, ["notes"]);
});

test("widening an open picker keeps focus and Escape falls back to the title", async (t) => {
  const harness = await pinnedEight(t);
  await harness.clickOverflow();
  await harness.waitForFocus("web", "ChatGPT, Web");
  harness.press("Down");
  await harness.waitForFocus("web", "Claude, Web");
  const loads = ProductBarHarness.loadsOf(harness.contents);
  await harness.resize(allShortcuts);
  assert.equal(await harness.overflowControl(), undefined);
  await harness.waitForFocus("web", "Claude, Web");
  assert.equal(loads.length, 0);
  assert.equal(await harness.pressEscape(), true);
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  await harness.waitForFocus("title", "ChatGPT, Web");
  assert.deepEqual(harness.selections, []);
});

test("the first shortcuts stay in place until only the title and pin fit", async (t) => {
  const harness = await pinnedEight(t);
  const { contents } = harness;
  const loads = ProductBarHarness.loadsOf(contents);
  const title = await harness.titleControl();
  const prefix = await ProductBarHarness.shortcutsOf(contents);
  const count = await harness.overflowControl();
  assert.ok(count);
  assert.equal(prefix.length, 2);
  const pin = await ProductBarHarness.pinControl(contents, "row");
  let right = title.bounds.x + title.bounds.width;
  for (const { bounds } of [...prefix, count, pin]) {
    assert.ok(bounds.x >= right && bounds.y >= 0 && bounds.y + bounds.height <= 36);
    right = bounds.x + bounds.width;
  }
  assert.ok(right <= twoShortcuts - 28);
  await harness.resize(allShortcuts);
  const full = await ProductBarHarness.shortcutsOf(contents);
  assert.equal(full.length, 8);
  assert.deepEqual(full.slice(0, 2), prefix);
  assert.ok(full.every(({ bounds }) => bounds.y === prefix[0].bounds.y));
  await harness.resize(noShortcuts);
  assert.deepEqual(await ProductBarHarness.shortcutsOf(contents), []);
  assert.equal(await harness.overflowControl(), undefined);
  assert.deepEqual(await harness.titleControl(), title);
  const unpin = await ProductBarHarness.pinControl(contents, "row");
  assert.equal(unpin.name, "Unpin menu");
  assert.ok(unpin.bounds.x + unpin.bounds.width <= noShortcuts - 28);
  assert.equal(loads.length, 0);
  assert.deepEqual(harness.selections, []);
  harness.press("Tab");
  await harness.waitForFocus("title", "ChatGPT, Web");
  harness.press("Tab");
  await harness.waitForFocus("rowPin", "Unpin menu");
});

test("arrows scroll the Web choices below the fixed picker headings", async (t) => {
  const harness = await pinnedEight(t);
  await harness.clickOverflow();
  await harness.resize(twoShortcuts, 220);
  const before = await harness.pickerBounds();
  const [heading, web, list] = before;
  assert.ok(heading.y >= 36 && heading.y + heading.height <= web.y);
  assert.ok(web.y + web.height <= list.y && list.y + list.height <= 220);
  const choices = await harness.webControls();
  assert.ok(choices[7].bounds.y > 220);
  for (const choice of choices.slice(1)) {
    harness.press("Down");
    await harness.waitForFocus("web", choice.name);
  }
  assert.deepEqual(await harness.pickerBounds(), before);
  const last = (await harness.webControls())[7].bounds;
  assert.ok(last.y >= list.y && last.y + last.height <= list.y + list.height);
  assert.deepEqual(harness.selections, []);
});

for (const [name, initials] of [["Wide World", "WW"], ["東京 京都", "東京"]]) {
  test(`the initials ${initials} fit the logo space in both controls`, async (t) => {
    const missing = { ...ProductBarHarness.chatGpt, name, icon: "missing" };
    const harness = ProductBarHarness.create(t, 320, [missing, ProductBarHarness.claude]);
    await harness.bar.load();
    const title = await harness.titleControl();
    assert.equal(title.icon?.mark, initials);
    assert.deepEqual([title.icon.bounds.width, title.icon.bounds.height], [16, 16]);
    await ProductBarHarness.toggleTitleIn(harness.contents);
    const [choice] = await harness.webControls();
    assert.equal(choice.icon?.mark, initials);
    assert.deepEqual([choice.icon.bounds.width, choice.icon.bounds.height], [20, 20]);
    assert.equal(choice.name, `${name}, Web`);
    for (const { bounds, text } of [title.icon, choice.icon]) {
      assert.ok(text);
      assert.ok(text.x > bounds.x && text.x + text.width < bounds.x + bounds.width, `Text width ${text.width} in a ${bounds.width}px badge`);
      assert.ok(text.y >= bounds.y && text.y + text.height <= bounds.y + bounds.height);
    }
  });
}

test("the bar has a session of its own, which is not the default session and is not on disk", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const barSession = harness.contents.session;

  assert.notEqual(barSession, session.defaultSession);
  assert.equal(barSession.isPersistent(), false);
});

test("the bar sends no request to the network", async (t) => {
  const harness = await ProductBarHarness.open(t);

  await harness.click("Claude");
  await harness.click("ChatGPT", "new-window-key");

  assert.ok(harness.requests.length > 0, "The session of the bar gave no request.");
  for (const request of harness.requests) assert.match(request, /^data:/);
});

test("the session of the bar refuses each permission", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const site = await TestSite.start();
  t.after(() => site.close());
  // A page with a script, in the session of the bar. The page of the bar has no script, so it cannot ask itself.
  const probe = new WebContentsView({ webPreferences: { session: harness.contents.session } });
  t.after(() => probe.webContents.close());
  await probe.webContents.loadURL(site.url.href);
  const page = new TestSitePage(probe.webContents);

  assert.equal(await page.runInPage("Notification.requestPermission()"), "denied");
  for (const permission of ["geolocation", "clipboard-write", "camera"]) assert.equal(await page.permissionState(permission), "denied", permission);
});

test("the bar has no developer tools", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const opened = once(harness.contents, "devtools-opened").then(() => true);

  harness.contents.openDevTools({ mode: "detach" });

  assert.equal(await Promise.race([opened, delay(1_000, false)]), false);
  assert.equal(harness.contents.isDevToolsOpened(), false);
});

test("a click on a link gives one selection with the ID of the product, and the bar shows its own page", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const navigations = harness.navigations.length;

  await harness.click("Claude");

  assert.deepEqual(harness.selections, ["claude-webapp"]);
  const after = harness.navigations.slice(navigations);
  assert.ok(after.length > 0, "The bar did not load its page again.");
  for (const address of after) assert.match(address, /^data:text\/html/);
  assert.match(harness.contents.getURL(), /^data:text\/html/);
});

test("a Web choice closes the picker and moves the check on reopening", async (t) => {
  const harness = await ProductBarHarness.open(t);

  await harness.click("Claude");

  assert.deepEqual(await ProductBarHarness.titleOf(harness.contents), { name: "Claude", expanded: false });
  await ProductBarHarness.toggleTitleIn(harness.contents);
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("Claude"));
});

test("marking the current product from the app menu closes the picker without another selection", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);

  harness.bar.mark("chatgpt-webapp");

  assert.equal(harness.bar.isOpen, false);
  assert.equal(harness.bar.view.getBounds().height, 36);
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  assert.deepEqual(harness.selections, []);
});

for (const click of ["new-window-key", "middle-button"] satisfies BarClick[]) {
  test(`a click with ${click === "new-window-key" ? "Cmd (Ctrl on Linux)" : "the middle button"} gives one selection, marks the product, and opens no window`, async (t) => {
    const harness = await ProductBarHarness.open(t);
    const [windows, pages] = [BaseWindow.getAllWindows().length, webContents.getAllWebContents().length];

    await harness.click("Claude", click);

    assert.deepEqual(harness.selections, ["claude-webapp"]);
    assert.deepEqual(await ProductBarHarness.titleOf(harness.contents), { name: "Claude", expanded: false });
    // A new window would come a short time after the click.
    await delay(200);
    assert.equal(BaseWindow.getAllWindows().length, windows);
    assert.equal(webContents.getAllWebContents().length, pages);
    assert.match(harness.contents.getURL(), /^data:text\/html/);
  });
}

test("a click on the selected product gives a selection again", async (t) => {
  const harness = await ProductBarHarness.open(t);

  await harness.click("ChatGPT");
  await harness.click("Claude");
  await harness.click("Claude");

  assert.deepEqual(harness.selections, ["chatgpt-webapp", "claude-webapp", "claude-webapp"]);
  assert.deepEqual(await ProductBarHarness.titleOf(harness.contents), { name: "Claude", expanded: false });
});

async function pinnedClaude(t: TestContext) {
  const harness = await ProductBarHarness.open(t);
  await harness.click("Claude");
  await ProductBarHarness.pinIn(harness.contents);
  const shortcuts = await ProductBarHarness.shortcutsOf(harness.contents);
  assert.deepEqual(shortcuts.map(({ name, selected }) => ({ name, selected })), ProductBarHarness.marking("Claude"));
  return { harness, shortcuts };
}

test("a picker crash releases the page and keeps the selection and pinned shortcuts", async (t) => {
  const { harness, shortcuts } = await pinnedClaude(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  const before = harness.loadHeights.length;
  assert.ok(harness.bar.view.getBounds().height > 36);

  await harness.crash();

  assert.deepEqual(harness.loadHeights.slice(before), [36]);
  assert.equal(harness.bar.isOpen, false);
  assert.equal(harness.pageReturns, 2);
  await ProductBarHarness.waitForTitle(harness.contents, "Claude", false);
  assert.deepEqual(await ProductBarHarness.shortcutsOf(harness.contents), shortcuts);
  assert.deepEqual(harness.diagnostics, [["title-bar", { product: "claude-webapp", reason: "renderer-gone" }]]);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("Claude"));
  assert.deepEqual(harness.selections, ["claude-webapp"]);
});

test("focus returns to the draft once after the replacement title starts loading and before it finishes", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  const retry = Promise.withResolvers<void>();
  const returnsAtLoad: number[] = [];
  t.mock.method(harness.contents, "loadURL", () => {
    returnsAtLoad.push(harness.pageReturns);
    return retry.promise;
  });

  await harness.crash();

  assert.deepEqual(returnsAtLoad, [0]);
  assert.equal(harness.pageReturns, 1);
  assert.equal(harness.bar.view.getBounds().height, 36);
  retry.resolve();
  await nextTurn();

  assert.equal(harness.pageReturns, 1);
  assert.deepEqual(harness.selections, []);
});

test("a superseded successful title recovery leaves a newly focused picker in control", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  const retry = ProductBarHarness.holdNextLoad(harness.contents);
  await harness.crash();
  assert.equal(harness.pageReturns, 1);
  harness.bar.openPicker();
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  t.mock.method(harness.contents, "isFocused", () => true);

  retry.resolve();
  await nextTurn();

  assert.equal(harness.pageReturns, 1);
  assert.equal(harness.bar.isOpen, true);
  assert.deepEqual(harness.selections, []);
});

test("a failed picker load releases the page and reports only a fixed reason and product", async (t) => {
  const { harness, shortcuts } = await pinnedClaude(t);
  const before = harness.loadHeights.length;
  const picker = ProductBarHarness.holdNextLoad(harness.contents);
  harness.bar.openPicker();
  assert.ok(harness.bar.view.getBounds().height > 36);

  picker.reject(new Error("Private conversation at https://example.test/draft"));
  await nextTurn();

  assert.equal(harness.bar.view.getBounds().height, 36);
  assert.deepEqual(harness.loadHeights.slice(before), [36]);
  assert.equal(harness.pageReturns, 2);
  assert.deepEqual(harness.diagnostics, [["title-bar", { product: "claude-webapp", reason: "load-failed" }]]);
  await ProductBarHarness.waitForTitle(harness.contents, "Claude", false);
  assert.deepEqual(await ProductBarHarness.shortcutsOf(harness.contents), shortcuts);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("Claude"));
  assert.deepEqual(harness.selections, ["claude-webapp"]);
});

test("a failed closed retry stops after one attempt and allows reopening", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const picker = ProductBarHarness.holdNextLoad(harness.contents);
  harness.bar.openPicker();
  const retry = ProductBarHarness.holdNextLoad(harness.contents);
  const attempts = ProductBarHarness.loadsOf(harness.contents);

  picker.reject("private failure");
  await nextTurn();
  assert.equal(attempts.length, 1);
  assert.equal(harness.bar.view.getBounds().height, 36);
  retry.reject(new Error("Private recovery failure"));
  await nextTurn();

  assert.deepEqual(harness.loadHeights, [36]);
  assert.equal(harness.pageReturns, 1);
  assert.deepEqual(harness.diagnostics, [["title-bar", { product: "chatgpt-webapp", reason: "load-failed" }]]);
  harness.bar.openPicker();
  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", true);
  assert.deepEqual(harness.selections, []);
});

test("a failed initial load recovers the closed title without requesting focus", async (t) => {
  const harness = ProductBarHarness.create(t);
  const first = ProductBarHarness.holdNextLoad(harness.contents);
  const started = harness.bar.load();

  first.reject(new Error("Private startup error"));
  await started;

  assert.deepEqual(await ProductBarHarness.titleOf(harness.contents), { name: "ChatGPT", expanded: false });
  assert.equal(harness.pageReturns, 0);
  assert.deepEqual(harness.diagnostics, [["title-bar", { product: "chatgpt-webapp", reason: "load-failed" }]]);
});

test("a renderer crash that interrupts a picker load triggers one recovery", async (t) => {
  const harness = await ProductBarHarness.open(t);
  const picker = ProductBarHarness.holdNextLoad(harness.contents);
  harness.bar.openPicker();

  await harness.crash();
  picker.reject(new Error("The renderer has stopped"));

  await ProductBarHarness.waitForTitle(harness.contents, "ChatGPT", false);
  assert.deepEqual(harness.loadHeights, [36, 36]);
  assert.equal(harness.pageReturns, 1);
  assert.deepEqual(harness.diagnostics, [["title-bar", { product: "chatgpt-webapp", reason: "renderer-gone" }]]);
});

test("when the page of the bar stops, the bar loads it again, with the selected product marked", async (t) => {
  const harness = await ProductBarHarness.open(t);
  await harness.click("Claude");

  await harness.crash();

  await ProductBarHarness.waitForTitle(harness.contents, "Claude", false);
  assert.equal(harness.pageReturns, 0);
  await ProductBarHarness.toggleTitleIn(harness.contents);
  assert.deepEqual(await harness.links(), ProductBarHarness.marking("Claude"));
  assert.deepEqual(harness.selections, ["claude-webapp"]);
});

test("Reselecting the active Web shortcut suppresses a late Mac alert without a redraw", async (t) => {
  const { harness, contents, macApps } = await claudeDestinations(t);
  await ProductBarHarness.pinIn(contents);
  const pending = macApps.holdNext();
  await ProductBarHarness.clickMacShortcutIn(contents, "Claude");
  const loads = ProductBarHarness.loadsOf(contents);

  await ProductBarHarness.clickShortcutIn(contents, "Claude");
  pending.resolve("failed");
  await nextTurn();

  assert.deepEqual(harness.selections, ["claude-webapp"]);
  assert.deepEqual(harness.diagnostics, [["mac-app", { id: "claude-mac", reason: "failed" }]]);
  assert.equal(loads.length, 0);
  assert.equal(harness.bar.isOpen, false);
});

for (const [latest, firstToFinish] of [["opened", "Claude"], ["opened", "ChatGPT"], ["failed", "Claude"], ["failed", "ChatGPT"]] as const) {
  test(`Pinned launches respect the latest choice (Claude ${latest}, ${firstToFinish} finished first)`, async (t) => {
    const apps = new FakeMacApps([{ id: "chatgpt-mac", name: "ChatGPT" }, { id: "claude-mac", name: "Claude" }]);
    const harness = ProductBarHarness.create(t, 800, [ProductBarHarness.chatGpt], apps);
    const { contents } = harness;
    await harness.bar.load();
    await ProductBarHarness.pinIn(contents);
    const loads = ProductBarHarness.loadsOf(contents);
    const chatGpt = apps.holdNext();
    await ProductBarHarness.clickMacShortcutIn(contents, "ChatGPT");
    const claude = apps.holdNext();
    await ProductBarHarness.clickMacShortcutIn(contents, "Claude");
    // An ignored repeat cannot make the earlier request current again.
    await ProductBarHarness.clickMacShortcutIn(contents, "ChatGPT");
    assert.deepEqual(apps.opened, ["chatgpt-mac", "claude-mac"]);

    const finishChatGpt = () => chatGpt.resolve("unavailable");
    const finishClaude = () => claude.resolve(latest);
    const order = firstToFinish === "ChatGPT" ? [finishChatGpt, finishClaude] : [finishClaude, finishChatGpt];
    for (const finish of order) {
      finish();
      await nextTurn();
    }

    const oldError = ["mac-app", { id: "chatgpt-mac", reason: "unavailable" }];
    if (latest === "opened") {
      assert.deepEqual(harness.diagnostics, [oldError]);
      assert.equal(loads.length, 0);
      return;
    }
    const newError = ["mac-app", { id: "claude-mac", reason: "failed" }];
    assert.deepEqual(harness.diagnostics, firstToFinish === "Claude" ? [newError, oldError] : [oldError, newError]);
    assert.equal(loads.length, 1);
    assert.equal((await ProductBarHarness.waitForLaunchAlert(contents)).name, "Couldn’t open Claude for Mac");
    await ProductBarHarness.clickLaunchActionIn(contents, "Try again");
    assert.deepEqual(apps.opened, ["chatgpt-mac", "claude-mac", "claude-mac"]);
  });
}
