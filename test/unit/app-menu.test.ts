import assert from "node:assert/strict";
import { test } from "node:test";
import type { MenuItemConstructorOptions } from "electron";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { AppMenu } from "../../src/lucidio-app/shell/app-menu.ts";
import type { BarProduct } from "../../src/lucidio-app/shell/product-bar-page.ts";

// The menu of the app (plan of more AI products, "Windows, the product bar and
// pages", tickets T11 and T12). The menu has one item for each AI product that
// the app offers, and "New Window". It keeps the items of the default menu of
// Electron that the employee uses, and has no item for developer tools. Here
// the test reads the template of the menu, with no Electron. Electron fills a
// role menu that has no items of its own: see the source of Electron 45.5.0,
// shell/browser/api/electron_api_menu_roles.cc, DefaultSubmenu().

const chatGpt: BarProduct = { id: "chatgpt-webapp", name: "ChatGPT" };
const claude: BarProduct = { id: "claude-webapp", name: "Claude" };
const claudeMac = { id: "claude-mac", name: "Claude" };
const defaultViewItems = ["reload", "-", "resetZoom", "zoomIn", "zoomOut"];

/**
 * A menu of the app that offers `products`, on `platform`, with the traffic
 * recorder on or off. Record each product selection, new window and picker.
 */
function appMenu(platform: NodeJS.Platform, products: readonly BarProduct[] = [chatGpt, claude], recordsTraffic = false, macApps?: readonly BarProduct<string>[]) {
  const selections: Product[] = [];
  const opened = { windows: 0, pickers: 0 };
  const menu = new AppMenu({
    platform,
    products,
    macApps,
    select: (product) => selections.push(product),
    openWindow: () => (opened.windows += 1),
    openPicker: () => (opened.pickers += 1),
    recordsTraffic,
  });
  return { selections, opened, template: menu.template() };
}

/** The menus of the menu bar, each as its role, or as its label when it has no role. */
function menusOf(template: readonly MenuItemConstructorOptions[]): string[] {
  return template.map((menu) => menu.role ?? menu.label ?? "");
}

/** The items of the menu with this role. Fails when the template has no such menu. */
function itemsOf(template: readonly MenuItemConstructorOptions[], role: MenuItemConstructorOptions["role"]): MenuItemConstructorOptions[] {
  const menu = template.find((each) => each.role === role);
  assert.ok(menu !== undefined, `The menu has no ${role}.`);
  assert.ok(Array.isArray(menu.submenu), `The ${role} has no items of its own.`);
  return menu.submenu;
}

/** An item as the employee sees it: its role, or its label and its shortcut. A separator is "-". */
function seen(item: MenuItemConstructorOptions): string {
  if (item.type === "separator") return "-";
  if (item.role !== undefined) return item.role;
  return item.accelerator === undefined ? `${item.label}` : `${item.label} (${String(item.accelerator)})`;
}

/** Each item of the template, also the items in the menus. */
function allItems(template: readonly MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return template.flatMap((item) => [item, ...(Array.isArray(item.submenu) ? allItems(item.submenu) : [])]);
}

/** Clicks `item`, as Electron does after a click of the employee. The product items do not read the arguments of the click. */
function click(item: MenuItemConstructorOptions | undefined): void {
  assert.ok(item?.click !== undefined, `The item ${item?.label} has no click.`);
  (item.click as () => void)();
}

for (const platform of ["darwin", "linux"] satisfies NodeJS.Platform[]) {
  test(`on ${platform}, the View menu starts with Switch Agent… and the products in offer order`, () => {
    const { template } = appMenu(platform);

    assert.deepEqual(itemsOf(template, "viewMenu").map(seen), [
      "Switch Agent…",
      "ChatGPT (CommandOrControl+1)",
      "Claude (CommandOrControl+2)",
      "-",
      ...defaultViewItems,
    ]);
  });

  test(`on ${platform}, the File menu starts with New Window, with the shortcut CommandOrControl+N`, () => {
    const { template } = appMenu(platform);

    assert.deepEqual(itemsOf(template, "fileMenu").map(seen), ["New Window (CommandOrControl+N)", "-", platform === "darwin" ? "close" : "quit"]);
  });

  test(`on ${platform}, with the traffic recorder on, the menu has no New Window: the app opens no second window`, () => {
    const { template } = appMenu(platform, [chatGpt], true);

    assert.deepEqual(itemsOf(template, "fileMenu").map(seen), [platform === "darwin" ? "close" : "quit"]);
    assert.equal(
      allItems(template).some((item) => item.label === "New Window"),
      false,
    );
  });

  test(`on ${platform}, the menu has no item for developer tools, no item to force a reload or to change the full screen mode, and no Help menu`, () => {
    const roles = allItems(appMenu(platform).template).map((item) => item.role);

    for (const role of ["toggleDevTools", "forceReload", "togglefullscreen", "help"] as const) assert.equal(roles.includes(role), false, role);
  });
}

test("Switch Agent… opens the picker once without selecting a product or opening a window", () => {
  const { template, opened, selections } = appMenu("darwin");
  const command = itemsOf(template, "viewMenu").find((item) => item.label === "Switch Agent…");
  assert.ok(command, "View has no Switch Agent… command.");

  click(command);

  assert.deepEqual(opened, { windows: 0, pickers: 1 });
  assert.deepEqual(selections, []);
});

test("with both Claude destinations, View opens the picker and offers only Claude Web directly", () => {
  const { template, opened, selections } = appMenu("darwin", [claude], false, [claudeMac]);
  const items = itemsOf(template, "viewMenu");
  assert.deepEqual(items.map(seen), ["Switch Agent…", "Claude (Web) (CommandOrControl+1)", "-", ...defaultViewItems]);

  click(items[0]);
  assert.deepEqual(opened, { windows: 0, pickers: 1 });
  assert.deepEqual(selections, []);

  click(items[1]);
  assert.deepEqual(selections, [claude.id]);
});

test("Mac offers keep the web shortcuts in web offer order", () => {
  const { template } = appMenu("darwin", [chatGpt, claude], false, [claudeMac]);
  const choices = itemsOf(template, "viewMenu").filter((item) => item.accelerator !== undefined);
  assert.deepEqual(choices.map(seen), ["ChatGPT (Web) (CommandOrControl+1)", "Claude (Web) (CommandOrControl+2)"]);
});

test("Mac offers alone or during recording do not enable switching", () => {
  const macApps = [claudeMac, { id: "chatgpt-mac", name: "ChatGPT" }];
  for (const { template } of [appMenu("darwin", [], false, macApps), appMenu("darwin", [claude], true, macApps)]) {
    assert.deepEqual(itemsOf(template, "viewMenu").map(seen), defaultViewItems);
  }
});

test("traffic recording omits the picker and direct product choices", () => {
  const { template } = appMenu("linux", [chatGpt, claude], true);

  assert.deepEqual(itemsOf(template, "viewMenu").map(seen), defaultViewItems);
});

test("a tenth product remains selectable without a number shortcut", () => {
  const products = [...Array<BarProduct>(9).fill(chatGpt), claude];
  const { template, selections } = appMenu("linux", products);
  const choices = itemsOf(template, "viewMenu").filter(({ label }) => label === chatGpt.name || label === claude.name);
  const shortcuts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `CommandOrControl+${digit}`);
  assert.deepEqual(choices.map(({ accelerator }) => accelerator), [...shortcuts, undefined]);

  click(choices[9]);

  assert.deepEqual(selections, [claude.id]);
});

test("a click on a product item selects its product", () => {
  const { template, selections } = appMenu("darwin");
  const [first, second] = itemsOf(template, "viewMenu").filter((item) => item.accelerator !== undefined);

  click(second);
  click(first);
  click(first);

  assert.deepEqual(selections, ["claude-webapp", "chatgpt-webapp", "chatgpt-webapp"]);
});

test("a click on New Window opens a new window, and selects no product", () => {
  const { template, selections, opened } = appMenu("darwin");
  const [newWindow] = itemsOf(template, "fileMenu");

  click(newWindow);
  click(newWindow);

  assert.equal(opened.windows, 2);
  assert.deepEqual(selections, []);
});

test("with one product, the menu has no product item, and still has New Window", () => {
  const { template } = appMenu("darwin", [claude]);

  assert.deepEqual(itemsOf(template, "viewMenu").map(seen), defaultViewItems);
  assert.deepEqual(
    allItems(template)
      .filter((item) => item.click !== undefined)
      .map(seen),
    ["New Window (CommandOrControl+N)"],
  );
});

// On macOS, the app menu of Electron has About, Services, Hide, Hide Others, Show All and Quit (Cmd+Q). The File menu
// has New Window and Close Window (Cmd+W). The Edit menu of Electron has the Edit items, and its Window menu has
// Minimize, Zoom, Bring All to Front and the list of the windows, as in the default menu of today.
test("on macOS, the menu has the app menu of Electron first, then File with New Window and Close Window, the Edit menu of Electron, View and the Window menu of Electron", () => {
  const { template } = appMenu("darwin");

  assert.deepEqual(menusOf(template), ["appMenu", "fileMenu", "editMenu", "viewMenu", "windowMenu"]);
  assert.deepEqual(itemsOf(template, "fileMenu").map(seen), ["New Window (CommandOrControl+N)", "-", "close"]);
  for (const role of ["appMenu", "editMenu", "windowMenu"] as const) assert.equal(template.find((menu) => menu.role === role)?.submenu, undefined, role);
});

// On Linux and Windows, the File menu of the default menu has Quit (Ctrl+Q). The Window menu of Electron has Minimize,
// Zoom and Close (Ctrl+W), as in the default menu of today.
test("on Linux, the menu has File with New Window and Quit, the Edit menu of Electron, View and the Window menu of Electron, with Close", () => {
  const { template } = appMenu("linux");

  assert.deepEqual(menusOf(template), ["fileMenu", "editMenu", "viewMenu", "windowMenu"]);
  assert.deepEqual(itemsOf(template, "fileMenu").map(seen), ["New Window (CommandOrControl+N)", "-", "quit"]);
  for (const role of ["editMenu", "windowMenu"] as const) assert.equal(template.find((menu) => menu.role === role)?.submenu, undefined, role);
});
