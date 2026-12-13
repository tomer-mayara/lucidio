import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Menu, type MenuItem } from "electron";
import { AppMenu } from "../../src/lucidio-app/shell/app-menu.ts";
import type { AppWindow } from "../../src/lucidio-app/shell/app-window.ts";
import { AppWindows } from "../../src/lucidio-app/shell/app-windows.ts";
import { ApplicationMenu } from "../../src/lucidio-app/shell/application-menu.ts";
import { ProductBarHarness } from "../fixtures/product-bar-harness.ts";
import { SelectionWindow } from "../fixtures/selection-window.ts";
import { SignInHost } from "../fixtures/sign-in-host.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// The menu of the app (plan of more AI products, ticket T11). Electron makes
// the menu from the template of AppMenu, and fills its role menus. A click on
// a product item selects the product in the window in front (AppWindows): the
// window that had the focus last, or the newest window when no window had the
// focus. The windows of the tests are in the background, so no window has the
// focus, and no test asks the system for the focus.
//
// A test clicks an item with `MenuItem.click()`, as Electron does after a
// click of the employee or a shortcut. Then Electron calls the click function
// of the item (Electron 45.5.0, shell/browser/api/electron_api_menu_item.cc,
// MenuItem::ClickThunk). No menu of the system opens.

const chatGpt = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.test.example/");
const claude = new TestWebProduct("claude-webapp", "Claude", "https://claude.test.example/");

/** The menu of the app in a test, and each selection that its product items gave to the windows of the app. */
interface TestMenu {
  /** Each selection of a product item. Each resolves when the window in front has done the selection. */
  readonly selections: Promise<void>[];
}

/**
 * The windows of the app in a test. `AppWindows` makes each window with a
 * function. Here the function gives the window that the test opened last,
 * because a window of a test opens with its test sites, after a wait. The
 * quit function only counts its calls: a test does not quit the test run.
 */
class TestWindows {
  readonly windows = new AppWindows<AppWindow>({ newWindow: () => this.take(), quit: () => (this.quits += 1) });
  /** The number of calls of the quit function. */
  quits = 0;
  /** The window that the test opened, and that `windows` did not get yet. */
  private opened: AppWindow | undefined;

  /** Gives `window`, which the test opened, to the windows of the app, as `main.ts` gives each window that it makes. */
  add(window: AppWindow): void {
    this.opened = window;
    this.windows.open();
  }

  private take(): AppWindow {
    const window = this.opened;
    assert.ok(window !== undefined, "The test opened no window.");
    this.opened = undefined;
    return window;
  }
}

/**
 * Makes the menu of an app that offers ChatGPT and Claude the menu of the
 * test runner. Its product items select in `windows`. "New Window" does
 * nothing here. The test runner gets its menu back when the test ends.
 */
function useAppMenu(t: TestContext, windows: AppWindows<AppWindow>): TestMenu {
  const before = Menu.getApplicationMenu();
  t.after(() => Menu.setApplicationMenu(before));
  const selections: Promise<void>[] = [];
  ApplicationMenu.set(
    new AppMenu({
      platform: process.platform,
      products: [chatGpt, claude],
      select: (product) => selections.push(windows.select(product)),
      openWindow: () => undefined,
      recordsTraffic: false,
    }),
  );
  return { selections };
}

/** Each item of `menu`, also the items in its menus. */
function itemsOf(menu: Menu | null): MenuItem[] {
  return (menu?.items ?? []).flatMap((item) => [item, ...itemsOf(item.submenu ?? null)]);
}

/** The role of `item` in small letters, or undefined when it has no role. */
function roleOf(item: MenuItem): string | undefined {
  return item.role?.toLowerCase();
}

/** Clicks the item with the label `label` in the menu of the app, and waits until the window in front has done the selection. */
async function clickItem(menu: TestMenu, label: string): Promise<void> {
  const item = itemsOf(Menu.getApplicationMenu()).find((each) => each.label === label);
  assert.ok(item !== undefined, `The menu of the app has no item ${label}.`);
  item.click();
  await Promise.all(menu.selections);
}

/**
 * Opens a window in the background that offers ChatGPT and Claude, and
 * shows ChatGPT, and adds it to `windows`. The test fails when the window
 * writes a console error. With `hasFocus`, the Electron window says that it
 * has the focus when it is added, as a `normal` window does after it opened.
 * The test does not ask the system for the focus.
 */
async function openWindow(t: TestContext, windows: TestWindows, hasFocus = false): Promise<SelectionWindow> {
  const errors: string[] = [];
  const window = await SelectionWindow.open(t, undefined, [chatGpt, claude], (message, error) => errors.push(`${message} ${String(error)}`));
  t.after(() => assert.deepEqual(errors, []));
  if (hasFocus) window.electronWindow().isFocused = () => true;
  windows.add(window.window);
  return window;
}

/** The menu of the app, and two windows of the app in the order that they opened. Each window shows ChatGPT. */
async function twoWindows(t: TestContext): Promise<{ menu: TestMenu; first: SelectionWindow; second: SelectionWindow }> {
  const windows = new TestWindows();
  const menu = useAppMenu(t, windows.windows);
  return { menu, first: await openWindow(t, windows), second: await openWindow(t, windows) };
}

test("the app has the menu of AppMenu: New Window first in the File menu, an item for each product in the View menu, each with its shortcut, and the items of the default menu that the employee uses, with no item for developer tools", (t) => {
  useAppMenu(t, new TestWindows().windows);
  const items = itemsOf(Menu.getApplicationMenu());
  const roles = new Set(items.map(roleOf));

  const file = Menu.getApplicationMenu()?.items.find((menu) => roleOf(menu) === "filemenu");
  assert.equal(file?.label, "File");
  const [newWindow] = file?.submenu?.items ?? [];
  assert.deepEqual({ label: newWindow?.label, accelerator: newWindow?.accelerator }, { label: "New Window", accelerator: "CommandOrControl+N" });

  const view = Menu.getApplicationMenu()?.items.find((menu) => roleOf(menu) === "viewmenu");
  assert.equal(view?.label, "View");
  assert.deepEqual(
    view?.submenu?.items.slice(0, 2).map(({ label, accelerator }) => ({ label, accelerator })),
    [
      { label: "ChatGPT", accelerator: "CommandOrControl+1" },
      { label: "Claude", accelerator: "CommandOrControl+2" },
    ],
  );
  for (const role of ["quit", "close", "undo", "redo", "cut", "copy", "paste", "selectall", "reload", "resetzoom", "zoomin", "zoomout", "minimize"]) {
    assert.ok(roles.has(role), `The menu has no item with the role ${role}.`);
  }
  for (const role of ["toggledevtools", "forcereload", "togglefullscreen", "help"]) assert.ok(!roles.has(role), `The menu has an item with the role ${role}.`);
  assert.equal(items.find((item) => roleOf(item) === "quit")?.accelerator, "CommandOrControl+Q");
  assert.equal(items.find((item) => roleOf(item) === "close")?.accelerator, "CommandOrControl+W");
});

test("when no window had the focus, a click on a product item selects the product in the newest window, and the other window gets no page of the product", async (t) => {
  const { menu, first, second } = await twoWindows(t);

  await clickItem(menu, "Claude");

  assert.deepEqual(second.shownProducts(), ["claude-webapp"]);
  assert.deepEqual(first.shownProducts(), ["chatgpt-webapp"]);
  assert.throws(() => first.page("claude-webapp"), /no page of claude-webapp/);
  assert.deepEqual(first.site("claude-webapp").received, []);
});

// The test does not ask the system for the focus. It gives the window the event of Electron for a focus.
test("a click on a product item selects the product in the window that had the focus last", async (t) => {
  const { menu, first, second } = await twoWindows(t);
  second.electronWindow().emit("focus");
  first.electronWindow().emit("focus");

  await clickItem(menu, "Claude");

  assert.deepEqual(first.shownProducts(), ["claude-webapp"]);
  assert.deepEqual(second.shownProducts(), ["chatgpt-webapp"]);
});

// A `normal` window gets the focus when it opens, and Electron sends its "focus" event later. The window that has the
// focus when it is added is in front at once (review of PR #70).
test("a window that has the focus when it is added is the window in front, also before its focus event", async (t) => {
  const windows = new TestWindows();
  const menu = useAppMenu(t, windows.windows);
  const first = await openWindow(t, windows);
  first.electronWindow().emit("focus");
  const second = await openWindow(t, windows, true);

  await clickItem(menu, "Claude");

  assert.deepEqual(second.shownProducts(), ["claude-webapp"]);
  assert.deepEqual(first.shownProducts(), ["chatgpt-webapp"]);
});

test("a closed window is not the window in front: a click on a product item selects the product in the other window", async (t) => {
  const { menu, first, second } = await twoWindows(t);
  second.electronWindow().emit("focus");

  await second.close();
  await clickItem(menu, "Claude");

  assert.deepEqual(first.shownProducts(), ["claude-webapp"]);
});

test("after a selection in the menu, the bar of the window marks the product, and loads its page one time", async (t) => {
  const windows = new TestWindows();
  const menu = useAppMenu(t, windows.windows);
  const window = await openWindow(t, windows);
  const bar = window.bar();
  assert.deepEqual(await ProductBarHarness.linksWhen(bar, ProductBarHarness.marking("ChatGPT")), ProductBarHarness.marking("ChatGPT"));
  const loads = ProductBarHarness.loadsOf(bar);

  await clickItem(menu, "Claude");

  assert.deepEqual(await ProductBarHarness.linksWhen(bar, ProductBarHarness.marking("Claude")), ProductBarHarness.marking("Claude"));
  assert.equal(loads.length, 1);
});

test("a selection in the menu saves the product, as a click in the bar does", async (t) => {
  const windows = new TestWindows();
  const menu = useAppMenu(t, windows.windows);
  const window = await openWindow(t, windows);

  await clickItem(menu, "Claude");
  await clickItem(menu, "ChatGPT");

  assert.deepEqual(window.savedProducts(), ["claude-webapp", "chatgpt-webapp"]);
});

// A sign-in window (plan of more AI products, rule 13, ticket T26). The page of a product opens it, not the windows of
// the app. Thus it is not the window in front, and it does not keep the app open.
test("with a sign-in window in front, a click on a product item selects the product in the window with pages that had the focus last, and the app quits when the last window with pages closes", async (t) => {
  const host = await SignInHost.start();
  t.after(() => host.close());
  const withSignIn = new TestWebProduct("chatgpt-webapp", "ChatGPT", "https://chatgpt.test.example/");
  withSignIn.signInHosts = [host.url.host];
  const windows = new TestWindows();
  const menu = useAppMenu(t, windows.windows);
  const [first, second] = [
    await SelectionWindow.open(t, undefined, [withSignIn, claude], () => undefined, "hidden"),
    await SelectionWindow.open(t, undefined, [withSignIn, claude], () => undefined, "hidden"),
  ];
  windows.add(first.window);
  windows.add(second.window);
  first.electronWindow().emit("focus");
  const signInWindow = await SignInHost.openWindowFrom(second.page("chatgpt-webapp").webContents, host.signInPage);
  t.after(() => {
    if (!signInWindow.isDestroyed()) signInWindow.destroy();
  });
  // The employee clicks in the sign-in window. The test does not ask the system for the focus.
  signInWindow.emit("focus");

  await clickItem(menu, "Claude");

  assert.deepEqual([first.shownProducts(), second.shownProducts()], [["claude-webapp"], ["chatgpt-webapp"]]);
  assert.equal(SignInHost.shows(signInWindow.webContents, host.signInPage), true);
  await first.close();
  assert.equal(windows.quits, 0);
  await second.close();
  assert.deepEqual({ quits: windows.quits, signInWindowClosed: signInWindow.isDestroyed() }, { quits: 1, signInWindowClosed: true });
});
