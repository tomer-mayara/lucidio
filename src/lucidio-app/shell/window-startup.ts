import { AppMenu } from "./app-menu.ts";
import type { WindowProducts } from "./app-window.ts";
import { AppWindows, type WindowWithPages } from "./app-windows.ts";
import type { MacCatalogEntry } from "./mac-app-catalog.ts";
import type { MacApps, MacDiscovery, MacDiscoveryFailure } from "./mac-app-launch.ts";

interface WindowStartupOptions {
  readonly platform: NodeJS.Platform;
  readonly offered: WindowProducts["offered"];
  readonly recordsTraffic: boolean;
  /** True when the app is not packaged: the same signal that decides the web products. */
  readonly development: boolean;
  /** All Mac apps of the catalog. A packaged app looks only for the released ones. */
  readonly macCatalog: readonly MacCatalogEntry[];
  readonly discover: MacDiscovery;
  /** Gets only the operation, the catalog ID of an app that failed, if any, and the reason. */
  readonly reportError: (operation: "mac-app", failure: MacDiscoveryFailure | { readonly reason: "discovery-failed" }) => void;
  readonly newWindow: (products: WindowProducts) => WindowWithPages;
  readonly setMenu: (menu: AppMenu) => void;
  readonly isQuitting: () => boolean;
  readonly quit: () => void;
}

/** Install the menu before opening the first window. All windows use the same offers. */
export class WindowStartup {
  static async open(options: WindowStartupOptions): Promise<void> {
    const { platform, offered, recordsTraffic } = options;
    const macApps = await WindowStartup.discoverMacApps(options);
    if (options.isQuitting()) return;
    const products = { offered, recordsTraffic, macApps };
    const windows = new AppWindows({
      newWindow: () => options.newWindow(products),
      quit: options.quit,
    });
    options.setMenu(
      new AppMenu({
        platform,
        products: offered.map(({ product }) => product),
        macApps: macApps?.offered,
        openPicker: () => windows.openPicker(),
        select: (product) => void windows.select(product),
        openWindow: () => void windows.open(),
        recordsTraffic,
      }),
    );
    windows.open();
  }

  private static async discoverMacApps(options: WindowStartupOptions): Promise<MacApps | undefined> {
    const { platform, recordsTraffic, development, macCatalog } = options;
    // As for web products, a packaged app looks only for the released Mac apps. A development build looks for all of them.
    const apps = macCatalog.filter(({ availability }) => development || availability === "released");
    if (platform !== "darwin" || recordsTraffic || apps.length === 0) return undefined;
    try {
      return await options.discover(apps, ({ id, reason }) => options.reportError("mac-app", { id, reason }));
    } catch {
      options.reportError("mac-app", { reason: "discovery-failed" });
      return undefined;
    }
  }
}
