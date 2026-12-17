import { AppMenu } from "./app-menu.ts";
import type { WindowProducts } from "./app-window.ts";
import { AppWindows, type ShutdownStart, type WindowWithPages } from "./app-windows.ts";
import type { ConsoleReport } from "./error-console.ts";
import type { MacCatalogEntry } from "./mac-app-catalog.ts";
import type { MacApps, MacDiscovery } from "./mac-app-launch.ts";

interface WindowStartupOptions {
  readonly platform: NodeJS.Platform;
  readonly offered: WindowProducts["offered"];
  readonly recordsTraffic: boolean;
  /** True when the app is not packaged: the same signal that decides the web products. */
  readonly development: boolean;
  /** All Mac apps of the catalog. A packaged app looks only for the released ones. */
  readonly macCatalog: readonly MacCatalogEntry[];
  readonly discover: MacDiscovery;
  /**
   * Writes a console error: `ErrorConsole` in the app (ticket ER24). For a
   * Mac app, gets only the operation `mac-app`, a diagnostic with the reason,
   * and the catalog ID of an app that failed, if any, as the product. For a
   * window that cannot open, gets the message and the error of the window
   * (ticket ER16).
   */
  readonly reportError: ConsoleReport;
  readonly newWindow: (products: WindowProducts) => WindowWithPages;
  readonly setMenu: (menu: AppMenu) => void;
  /** The shutdown of the app. After its start, the app opens no window, and no command opens or changes a page (ticket ER15). */
  readonly shutdown: ShutdownStart;
  readonly quit: () => void;
  /** Stops the app with code 1 when its first window cannot open (ticket ER16). See `AppWindows`. */
  readonly stopFailedStart: () => void;
}

/** Install the menu before opening the first window. All windows use the same offers. */
export class WindowStartup {
  static async open(options: WindowStartupOptions): Promise<void> {
    const { platform, offered, recordsTraffic } = options;
    const macApps = await WindowStartup.discoverMacApps(options);
    if (options.shutdown.hasStarted) return;
    const products = { offered, recordsTraffic, macApps };
    const windows = new AppWindows({
      newWindow: () => options.newWindow(products),
      quit: options.quit,
      shutdown: options.shutdown,
      reportError: options.reportError,
      stopFailedStart: options.stopFailedStart,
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
    const apps = macCatalog.filter(({ availability }) =>
      availability === "released" || (development && availability === "development")
    );
    if (platform !== "darwin" || recordsTraffic || apps.length === 0) return undefined;
    try {
      return await options.discover(apps, ({ id, reason }) => options.reportError("mac-app", { reason }, id));
    } catch {
      options.reportError("mac-app", { reason: "discovery-failed" });
      return undefined;
    }
  }
}
