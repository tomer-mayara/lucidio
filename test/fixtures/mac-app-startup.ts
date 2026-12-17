import assert from "node:assert/strict";
import { AppCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import type { AppMenu } from "../../src/lucidio-app/shell/app-menu.ts";
import { AppShutdown } from "../../src/lucidio-app/shell/app-shutdown.ts";
import type { WindowProducts } from "../../src/lucidio-app/shell/app-window.ts";
import type { WindowWithPages } from "../../src/lucidio-app/shell/app-windows.ts";
import type { OfferedProduct } from "../../src/lucidio-app/shell/launch-settings.ts";
import { type MacCatalogEntry, supportedMacApps } from "../../src/lucidio-app/shell/mac-app-catalog.ts";
import type { MacDiscovery } from "../../src/lucidio-app/shell/mac-app-launch.ts";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { WindowStartup } from "../../src/lucidio-app/shell/window-startup.ts";
import { FakeApp } from "./fake-app.ts";
import { FakeCaptureOutput } from "./fake-capture-output.ts";
import { FakeMacApps } from "./fake-mac-apps.ts";
import { FakeWindowWithPages } from "./fake-window-with-pages.ts";

/** The capture of the app, as the start of the app uses it. `AppCapture` is one, also with the pages of Electron. */
type StartupCapture = Pick<AppCapture<unknown>, "holdQuit" | "quit">;

/**
 * Keep the offers for each window and the installed menu without starting
 * Electron. By default each window is a fake, and the capture has a fake
 * output. A test in Electron can give windows of the app with pages, the
 * products of its test sites, and a capture with real sessions.
 */
export class MacAppStartup {
  readonly app = new FakeApp();
  /** The shutdown of the app, which the first quit of `app` starts, as in `main.ts`. */
  readonly shutdown = AppShutdown.watch(this.app);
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
  /** The products that the app offers. The default is the products of the settings of the start. */
  offered?: readonly OfferedProduct[];
  /** Makes each window of the app. The default is a fake window. */
  makeWindow: (products: WindowProducts) => WindowWithPages = () => new FakeWindowWithPages();
  /** The capture of the app. Its quit holds the quit of the app. The default has the fake output. */
  capture: StartupCapture = new AppCapture(this.output, (...args) => this.diagnostics.push(args));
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
    this.capture.holdQuit(this.app);
    await WindowStartup.open({
      platform,
      recordsTraffic,
      offered: this.offered ?? settings.products,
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
        return this.makeWindow(products);
      },
      setMenu: (menu) => (this.menu = menu.template()),
      shutdown: this.shutdown,
      quit: () => this.app.quit(),
      stopFailedStart: () => void this.shutdown.stopFailedStart(this.capture),
    });
  }

  get hasMenu(): boolean {
    return this.menu.length > 0;
  }

  viewLabels() {
    return this.items("viewMenu").flatMap(({ label }) => label ? [label] : []);
  }

  /** Starts a new version, as the app does when IT installed one. Resolves when the process ended. */
  startNewVersion(): Promise<void> {
    return this.shutdown.startNewVersion(this.capture);
  }

  newWindow(): void {
    this.click("fileMenu", "New Window");
  }

  /** Clicks the item of a web product in the View menu, as its shortcut does, for example Cmd+2. */
  selectInMenu(label: string): void {
    this.click("viewMenu", label);
  }

  private click(role: "fileMenu" | "viewMenu", label: string): void {
    const command = this.items(role).find((item) => item.label === label);
    assert.ok(command?.click, `The menu has no item ${label}.`);
    (command.click as () => void)();
  }

  private items(role: "fileMenu" | "viewMenu") {
    const items = this.menu.find((menu) => menu.role === role)?.submenu;
    assert.ok(Array.isArray(items));
    return items;
  }
}
