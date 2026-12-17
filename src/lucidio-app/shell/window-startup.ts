import { AppMenu } from "./app-menu.ts";
import type { WindowProducts } from "./app-window.ts";
import { AppWindows, type WindowWithPages } from "./app-windows.ts";
import type { MacApps } from "./mac-app-launch.ts";

interface WindowStartupOptions {
  readonly platform: NodeJS.Platform;
  readonly offered: WindowProducts["offered"];
  readonly recordsTraffic: boolean;
  readonly discover: () => Promise<MacApps>;
  readonly reportError: (operation: "mac-app", failure: { reason: "discovery-failed" }) => void;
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
    if (options.platform !== "darwin" || options.recordsTraffic) return undefined;
    try {
      return await options.discover();
    } catch {
      options.reportError("mac-app", { reason: "discovery-failed" });
      return undefined;
    }
  }
}
