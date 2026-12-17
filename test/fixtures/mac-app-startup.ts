import assert from "node:assert/strict";
import { AppCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import type { AppMenu } from "../../src/lucidio-app/shell/app-menu.ts";
import type { WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import { type MacCatalogEntry, supportedMacApps } from "../../src/lucidio-app/shell/mac-app-catalog.ts";
import type { MacDiscovery } from "../../src/lucidio-app/shell/mac-app-launch.ts";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { WindowStartup } from "../../src/lucidio-app/shell/window-startup.ts";
import { FakeApp } from "./fake-app.ts";
import { FakeCaptureOutput } from "./fake-capture-output.ts";
import { FakeMacApps } from "./fake-mac-apps.ts";
import { FakeWindowWithPages } from "./fake-window-with-pages.ts";

/** Keep the offers for each window and the installed menu without starting Electron. */
export class MacAppStartup {
  readonly app = new FakeApp();
  readonly output = new FakeCaptureOutput();
  readonly apps = new FakeMacApps();
  readonly windows: WindowProducts[] = [];
  readonly diagnostics: unknown[][] = [];
  failure?: Error;
  discoveryWait?: Promise<void>;
  /** Replaces the fake launcher, for example with the real launcher and fake tools. */
  discovery?: MacDiscovery;
  developmentProducts = "claude-webapp";
  packaged = false;
  private macCatalog: readonly MacCatalogEntry[] = supportedMacApps;
  private menu: ReturnType<AppMenu["template"]> = [];
  discoveries = 0;

  static withEligibleApps(): MacAppStartup {
    const startup = new MacAppStartup();
    const [chatGpt, claude] = supportedMacApps;
    startup.macCatalog = [{ ...chatGpt, availability: "released" }, { ...claude, availability: "development" }];
    return startup;
  }

  async open(platform: NodeJS.Platform = "darwin", recordsTraffic = false): Promise<void> {
    const environment = this.packaged ? {} : { LUCIDIO_PRODUCTS: this.developmentProducts };
    const settings = LaunchSettings.read(this.packaged, environment, [], ProductCatalog.ofTheApp());
    const capture = new AppCapture(this.output, (...args) => this.diagnostics.push(args));
    capture.holdQuit(this.app);
    await WindowStartup.open({
      platform,
      recordsTraffic,
      offered: settings.products,
      development: settings.development,
      macCatalog: this.macCatalog,
      discover: async (apps, report) => {
        this.discoveries++;
        await this.discoveryWait;
        if (this.failure) throw this.failure;
        return this.discovery ? this.discovery(apps, report) : this.apps;
      },
      reportError: (...args) => this.diagnostics.push(args),
      newWindow: (products) => {
        this.windows.push(products);
        return new FakeWindowWithPages();
      },
      setMenu: (menu) => (this.menu = menu.template()),
      isQuitting: () => capture.isQuitting,
      quit: () => this.app.quit(),
    });
  }

  get hasMenu(): boolean {
    return this.menu.length > 0;
  }

  viewLabels() {
    return this.items("viewMenu").flatMap(({ label }) => label ? [label] : []);
  }

  newWindow(): void {
    const command = this.items("fileMenu").find(({ label }) => label === "New Window");
    assert.ok(command?.click);
    (command.click as () => void)();
  }

  private items(role: "fileMenu" | "viewMenu") {
    const items = this.menu.find((menu) => menu.role === role)?.submenu;
    assert.ok(Array.isArray(items));
    return items;
  }
}
