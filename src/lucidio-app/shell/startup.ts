import { app } from "electron";
import type { Product } from "../audit-log/capture-record.ts";
import { AppCapture } from "./app-capture.ts";
import { AppIcon } from "./app-icon.ts";
import { AppShutdown } from "./app-shutdown.ts";
import { AppState } from "./app-state.ts";
import { AppWindow } from "./app-window.ts";
import { ApplicationMenu } from "./application-menu.ts";
import { BundleWatch } from "./bundle-watch.ts";
import { DefaultBrowser } from "./default-browser.ts";
import { ElectronLogTransport } from "./electron-log-transport.ts";
import { ErrorConsole } from "./error-console.ts";
import { LaunchSettings, type OfferedProduct } from "./launch-settings.ts";
import { LoadWarning } from "./load-warning.ts";
import type { MacCatalogEntry } from "./mac-app-catalog.ts";
import type { MacDiscovery } from "./mac-app-launch.ts";
import { ProductCatalog } from "./product-catalog.ts";
import { ProductStorage } from "./product-storage.ts";
import { ProductView } from "./product-view.ts";
import { TrafficFile } from "./traffic-file.ts";
import type { WindowPresentation } from "./window-presentation.ts";
import { WindowStartup } from "./window-startup.ts";

// The main process of the Lucidio app. It starts the app and connects the parts.

/**
 * The console errors of the windows, of the pages and of the start and the
 * stop of the app. Each one is one line with the operation, the product when
 * one product failed, and a safe cause, with no private data of the error
 * (ticket ER24). The capture has a console of the errors of its own: see
 * `AppCapture.open()`.
 */
const consoleErrors = new ErrorConsole(console);

/**
 * Stops the start of the app, for example after a wrong development setting
 * (plan, rule 17): the app writes the error to the console, and exits with
 * code 1. Before "ready", `app.exit()` ends the process at once. Thus no code
 * after it runs, and Electron shows no error dialog.
 */
function stopStart(error: unknown): never {
  console.error(`Lucidio did not start. ${error instanceof Error ? error.message : String(error)}`);
  return exitStart(error);
}

/**
 * Ends the process with code 1, before "ready" (see `stopStart()`). The
 * console error was written before.
 */
function exitStart(error: unknown): never {
  app.exit(1);
  // The process ends in app.exit(). This line only tells the type check that the function gives no value.
  throw error;
}

/**
 * The settings of this start. A wrong development setting stops the start of
 * the app, and so does a command-line argument of a packaged app (macOS plan,
 * rule 4). The arguments come after the path of the executable. In
 * development, the first argument is the folder of the app.
 */
function readSettings(): LaunchSettings {
  try {
    return LaunchSettings.read(app.isPackaged, process.env, process.argv.slice(1), ProductCatalog.ofTheApp());
  } catch (error) {
    return stopStart(error);
  }
}

/**
 * Makes a new file for the traffic recording of this start, in the folder of
 * the development setting (plan, item 12, decisions 1 and 7). It tells the
 * path of the file, and what to do with the file, on the console. A file that
 * the app cannot make, for example with no permission, or when the setting
 * names a file, stops the start of the app with code 1, as a wrong setting
 * does. Its console error names the setting, and has only the safe cause of
 * the file error: the message of a file error has the path (ticket ER24).
 */
function openTrafficFile(folder: string): TrafficFile {
  try {
    const file = TrafficFile.open(folder, new Date());
    console.warn(`Lucidio records the traffic to ${file.path}. Write the test samples, and then delete the file.`);
    return file;
  } catch (error) {
    consoleErrors.report("Lucidio did not start. It cannot make a new traffic file in the folder of LUCIDIO_TRAFFIC_RECORD.", error);
    return exitStart(error);
  }
}

// The name of the app in its menu. The settings give the name of the data folder (macOS plan, rule 7).
app.setName("Lucidio");
// A wrong setting, or an argument of a packaged app, stops the start here: before the app opens its data
// folder or a window, and before it takes the single-instance lock (macOS plan, rule 4).
const settings = readSettings();
app.setPath("userData", settings.dataFolderIn(app.getPath("appData")));
// Only one app at a time uses a data folder, thus the send buffer in it (plan of the policy file and the
// OTEL records, "Risks"). The lock of Electron is on the data folder. A lock that a crash left does not
// stop the next start. A second app with the same data folder stops before it captures or sends.
if (!app.requestSingleInstanceLock()) stopStart(new Error("Another Lucidio app uses the same data folder."));
if (settings.backgroundWindow) app.dock?.hide();
// The app quits when the last window with pages closes: AppWindows calls app.quit() then (plan of more AI products,
// rule 9). Without a listener of its own, Electron also quits when its last window closes, and it counts each window,
// also a sign-in window (ticket T26). This listener stops that rule of Electron, so that AppWindows alone decides.
app.on("window-all-closed", () => {});
// The one flag of the shutdown of the app (ticket ER15). The first quit sets it, also before the app is ready, and so
// does the start of a new version. Then the windows go out of view, and no command opens or changes a page.
const shutdown = AppShutdown.watch(app);

/** Only in development: the file of the traffic recording, or undefined when the app does not record the traffic. */
const trafficFile = settings.trafficRecordFolder === undefined ? undefined : openTrafficFile(settings.trafficRecordFolder);

/**
 * Only in a packaged app: watches the version of the bundle on the disk
 * (macOS plan, rule 8, decision I7). When IT installs a new version while the
 * app runs, the app starts the new version: see
 * `AppShutdown.startNewVersion()`. The watch stops when the app starts to
 * quit. Thus a quit by the person, or by an installer, does not start the app
 * again.
 */
function watchBundle(capture: AppCapture<ProductView> | undefined): void {
  const watch = BundleWatch.start({ executable: process.execPath, version: app.getVersion() }, (version) => {
    console.warn(`Lucidio ${version} is installed. Lucidio ${app.getVersion()} stops, and starts the new version.`);
    shutdown.startNewVersion(capture).catch((error: unknown) => {
      consoleErrors.report("Lucidio could not start the new version.", error);
    });
  });
  app.on("before-quit", () => watch.stop());
}

/** How the windows of the app appear on screen: the windows with pages, and the sign-in windows (ticket T26). */
const presentation: WindowPresentation = settings.backgroundWindow ? "background" : "normal";

/** The storage of each AI product, by its ID. The app makes it at the first page of the product. */
const storages = new Map<Product, ProductStorage>();

/**
 * Makes the page of an AI product that the employee selects in a window
 * (plan of more AI products, rule 5). The page uses the storage of its
 * product, in the partition of the product: see ProductStorage. Thus the
 * sign-in of one product does not sign in another product, and the pages of
 * one product in two windows share its sign-in (rule 4). The page can open a
 * sign-in window on a sign-in host of its product (rule 13, ticket T26).
 */
function newPage({ product, address }: OfferedProduct): ProductView {
  let storage = storages.get(product.id);
  if (storage === undefined) {
    storage = new ProductStorage(product.partition, address);
    storages.set(product.id, storage);
  }
  return new ProductView({
    storage,
    signInHosts: product.signInHosts,
    externalLinks: new DefaultBrowser(consoleErrors.report, product.id),
    presentation,
    log: settings.development ? (message) => console.error(message) : undefined,
  });
}

export class AppStartup {
  static start(macCatalog: readonly MacCatalogEntry[], discover: MacDiscovery, appFolder = app.getAppPath()): void {
    // The process warning of Electron for a failed load has the full address of the page (ticket ER24).
    LoadWarning.hideAddress(process);
    // Do not use a top-level await here. Electron emits "ready" only after this module has run.
    app
      .whenReady()
      .then(() => {
        const appIcon = AppIcon.fromFolder(appFolder, (message) => console.error(message));
        if (!settings.backgroundWindow) appIcon.applyDockIcon(app.dock, app.isPackaged);
        // The parts that all pages share. The first check of the policy file is now, before the capture of a page starts.
        const capture = AppCapture.open(settings, {
          version: app.getVersion(),
          dataFolder: app.getPath("userData"),
          transport: () => ElectronLogTransport.create(),
          trafficFile,
          console,
        });
        // The capture of each page stops, and then the event log or the traffic file closes, before the app quits.
        capture?.holdQuit(app);
        if (app.isPackaged) watchBundle(capture);
        // The product that the employee selected last, from the state file in the data folder (plan of more AI products,
        // rule 5). At the first start, and after a file that is not correct, it is the first product that the app offers.
        const [first, ...others] = settings.products;
        const state = AppState.open(app.getPath("userData"), [first.product.id, ...others.map(({ product }) => product.id)]);
        // Each window shows the product that the employee selected last when it opens, and saves each selection in the
        // state file. It makes the page of a product at the first selection of the product. The capture of the page starts
        // on a blank page, before the AI product loads, so that the tap sees the first requests. With no capture, the page
        // loads in the same way, with the empty page first. The first window and each new window open in the same way, with
        // the same pages, capture and state (ticket T12). The app quits when the last window closes.
        const pages = { newPage, capture, state, reportError: consoleErrors.report };
        return WindowStartup.open({
          platform: process.platform,
          offered: settings.products,
          recordsTraffic: trafficFile !== undefined,
          development: settings.development,
          macCatalog,
          discover,
          reportError: pages.reportError,
          newWindow: (products) => new AppWindow({ icon: appIcon.windowIcon(), presentation, products, pages }),
          setMenu: ApplicationMenu.set,
          shutdown,
          quit: () => app.quit(),
          // The first window cannot open (ticket ER16): the capture stops, the lock is free, and the process ends.
          stopFailedStart: () => {
            shutdown.stopFailedStart(capture).catch((error: unknown) => {
              consoleErrors.report("Lucidio could not stop.", error);
            });
          },
        });
      })
      .catch((error: unknown) => {
        consoleErrors.report("Lucidio could not open the AI product.", error);
      });
  }
}
