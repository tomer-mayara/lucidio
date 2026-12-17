import type { MenuItemConstructorOptions } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import { ProductBarPage, type BarProduct } from "./product-bar-page.ts";

export interface AppMenuOptions {
  /** The system of the app, as `process.platform` gives it. On macOS, the menu of the app comes first. */
  readonly platform: NodeJS.Platform;
  /** Web products in menu order. */
  readonly products: readonly BarProduct[];
  /** Mac apps are available only through the picker. */
  readonly macApps?: readonly BarProduct<string>[];
  /** Gets the ID of the product of each click on a product item. */
  readonly select: (product: Product) => void;
  /** Opens the picker in the front window. */
  readonly openPicker: () => void;
  /** Opens a new window, at each click on "New Window" (ticket T12). */
  readonly openWindow: () => void;
  /**
   * True when the app records the traffic of one page. Then the app opens no
   * second window, so the menu has no "New Window" (rule 10).
   */
  readonly recordsTraffic: boolean;
}

/**
 * The menu of the app (plan of more AI products, "Windows, the product bar
 * and pages", tickets T11 and T12). It makes the template of the menu, with
 * no input or output. `ApplicationMenu` gives the template to Electron.
 *
 * The File menu starts with "New Window", with the shortcut
 * `CommandOrControl+N`, on each system. A click on it, or its shortcut, opens
 * a window with its own product bar and its own pages (M8). With the traffic
 * recorder on, the menu has no "New Window" (rule 10).
 *
 * When the title has a picker, the View menu starts with "Switch Agent…"
 * and one item for each web product in offer order. The first nine web products
 * have shortcuts from `CommandOrControl+1` to `CommandOrControl+9`.
 * `AppWindows` routes these commands to the window in front.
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
 * After "New Window", the File menu is as in the default menu: Close Window
 * (Cmd+W) on macOS, and Quit (Ctrl+Q) on the other systems.
 */
export class AppMenu {
  constructor(private readonly options: AppMenuOptions) {}

  /** The template of the menu, for `Menu.buildFromTemplate()` of Electron. */
  template(): MenuItemConstructorOptions[] {
    const macOs = this.options.platform === "darwin";
    return [
      ...(macOs ? [{ role: "appMenu" } as const] : []),
      { role: "fileMenu", submenu: [...this.newWindowItems(), { role: macOs ? "close" : "quit" }] },
      { role: "editMenu" },
      { role: "viewMenu", submenu: [...this.productItems(), { role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }] },
      { role: "windowMenu" },
    ];
  }

  /** "New Window", and a separator after it. None with the traffic recorder on. */
  private newWindowItems(): MenuItemConstructorOptions[] {
    const { openWindow, recordsTraffic } = this.options;
    if (recordsTraffic) return [];
    return [{ label: "New Window", accelerator: "CommandOrControl+N", click: () => openWindow() }, { type: "separator" }];
  }

  /** The picker and direct choices share a section of the View menu. */
  private productItems(): MenuItemConstructorOptions[] {
    const { products, macApps, select, openPicker, recordsTraffic } = this.options;
    if (!ProductBarPage.hasPicker(products.length, macApps?.length, recordsTraffic)) return [];
    const items = products.map(({ id, name }, index): MenuItemConstructorOptions => ({
      label: macApps?.length ? `${name} (Web)` : name,
      accelerator: index < 9 ? `CommandOrControl+${index + 1}` : undefined,
      click: () => select(id),
    }));
    return [{ label: "Switch Agent…", click: () => openPicker() }, ...items, { type: "separator" }];
  }
}
