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

/**
 * A menu of the app that offers `products`, on `platform`, with the traffic
 * recorder on or off. Each click on a product item goes to `selections`, and
 * each click on New Window adds one to `openedWindows`.
 */
function appMenu(platform: NodeJS.Platform, products: readonly BarProduct[] = [chatGpt, claude], recordsTraffic = false) {
  const selections: Product[] = [];
  const opened = { windows: 0 };
  const menu = new AppMenu({ platform, products, select: (product) => selections.push(product), openWindow: () => (opened.windows += 1), recordsTraffic });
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
  test(`on ${platform}, the View menu has one item for each product that the app offers, in their order, with the shortcuts CommandOrControl+1 and CommandOrControl+2, and then Reload and the zoom items`, () => {
    const { template } = appMenu(platform);

    assert.deepEqual(itemsOf(template, "viewMenu").map(seen), [
      "ChatGPT (CommandOrControl+1)",
      "Claude (CommandOrControl+2)",
      "-",
      "reload",
      "-",
      "resetZoom",
      "zoomIn",
      "zoomOut",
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

test("a click on a product item selects its product", () => {
  const { template, selections } = appMenu("darwin");
  const [first, second] = itemsOf(template, "viewMenu");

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

  assert.deepEqual(itemsOf(template, "viewMenu").map(seen), ["reload", "-", "resetZoom", "zoomIn", "zoomOut"]);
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
