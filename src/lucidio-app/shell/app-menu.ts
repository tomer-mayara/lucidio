import type { MenuItemConstructorOptions } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import type { BarProduct } from "./product-bar-page.ts";

export interface AppMenuOptions {
  /** The system of the app, as `process.platform` gives it. On macOS, the menu of the app comes first. */
  readonly platform: NodeJS.Platform;
  /** The products that the app offers, in their order. The menu has an item for each, when it offers more than one. */
  readonly products: readonly BarProduct[];
  /** Gets the ID of the product of each click on a product item. */
  readonly select: (product: Product) => void;
}

/**
 * The menu of the app (plan of more AI products, "Windows, the product bar
 * and pages", ticket T11). It makes the template of the menu, with no input
 * or output. `ApplicationMenu` gives the template to Electron.
 *
 * When the app offers more than one product, the View menu starts with one
 * item for each product, in their order, with the shortcuts
 * `CommandOrControl+1`, `CommandOrControl+2` and so on: Cmd on macOS, and
 * Ctrl on Linux. The name of an item is the name of its product in the bar.
 * A click on an item, or its shortcut, gives a selection with the ID of its
 * product. The item does not read the window or the page of the click: the
 * app selects the product in the window in front (`AppWindows`).
 *
 * The app had the default menu of Electron. The menu keeps the items that the
 * employee uses there: Quit, Close Window, the Edit items, Reload, the zoom
 * items and the Window items. It has no item for developer tools, and no item
 * to force a reload or to change the full screen mode. Electron fills each
 * role menu that has no items of its own, as in its default menu:
 *
 * - On macOS, the app menu has About, Services, Hide, Hide Others, Show All
 *   and Quit (Cmd+Q). The Window menu has Minimize, Zoom, Bring All to Front
 *   and the list of the windows.
 * - On Linux and Windows, the Window menu has Minimize, Zoom and Close
 *   (Ctrl+W).
 * - The Edit menu has the Edit items of the system.
 *
 * The File menu is as in the default menu: Close Window (Cmd+W) on macOS,
 * and Quit (Ctrl+Q) on the other systems.
 */
export class AppMenu {
  constructor(private readonly options: AppMenuOptions) {}

  /** The template of the menu, for `Menu.buildFromTemplate()` of Electron. */
  template(): MenuItemConstructorOptions[] {
    const macOs = this.options.platform === "darwin";
    return [
      ...(macOs ? [{ role: "appMenu" } as const] : []),
      { role: "fileMenu", submenu: [{ role: macOs ? "close" : "quit" }] },
      { role: "editMenu" },
      { role: "viewMenu", submenu: [...this.productItems(), { role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }] },
      { role: "windowMenu" },
    ];
  }

  /** One item for each product, and a separator after them. None when the app offers only one product. */
  private productItems(): MenuItemConstructorOptions[] {
    const { products, select } = this.options;
    if (products.length < 2) return [];
    const items = products.map(({ id, name }, index): MenuItemConstructorOptions => ({
      label: name,
      accelerator: `CommandOrControl+${index + 1}`,
      click: () => select(id),
    }));
    return [...items, { type: "separator" }];
  }
}
