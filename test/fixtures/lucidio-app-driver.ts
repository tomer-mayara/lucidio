import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, type Page } from "playwright";
import { EventLogFile } from "./event-log-file.ts";

/**
 * Starts the built Lucidio app with Playwright and acts as the employee. Each
 * driver gets a new data folder, with the event log of the app in it. A
 * restart keeps the folder, and close() deletes it.
 */
export class LucidioAppDriver {
  /** The folder of package.json. Electron reads the name, the version and the main file of the app there. */
  private static readonly appFolder = fileURLToPath(new URL("../../../", import.meta.url));
  /** Shorter than the step timeout, so that a failed start shows the log of the app. */
  private static readonly startTimeout = 30_000;

  /** The event log that the app writes. */
  readonly eventLog: EventLogFile;

  private constructor(
    private application: ElectronApplication,
    private readonly productUrl: URL,
    private readonly dataFolder: string,
  ) {
    this.eventLog = new EventLogFile(LucidioAppDriver.eventLogPath(dataFolder));
  }

  /** Starts the app with the AI product at `productUrl`, and a new data folder. */
  static async start(productUrl: URL): Promise<LucidioAppDriver> {
    const dataFolder = await mkdtemp(join(tmpdir(), "lucidio-app-test-"));
    try {
      const application = await LucidioAppDriver.launch(productUrl, dataFolder);
      return new LucidioAppDriver(application, productUrl, dataFolder);
    } catch (error) {
      await rm(dataFolder, { recursive: true, force: true });
      throw error;
    }
  }

  /** The page of the AI product, in the vendor view of the app. */
  vendorPage(): Promise<Page> {
    return this.application.firstWindow();
  }

  /** The page of the AI product, when it has loaded the start page. */
  async startPage(): Promise<Page> {
    const page = await this.vendorPage();
    await page.waitForURL(this.productUrl.href, { waitUntil: "load" });
    return page;
  }

  /** The number of app windows that the employee can see. */
  visibleWindowCount(): Promise<number> {
    return this.application.evaluate(
      ({ BaseWindow }) => BaseWindow.getAllWindows().filter((window) => window.isVisible()).length,
    );
  }

  /** The pixel size of the app icon loaded from the running app folder, or undefined when empty. */
  appIconSize(): Promise<{ width: number; height: number } | undefined> {
    const fileName = process.platform === "win32" ? "lucidio.ico" : "lucidio-icon-512.png";
    const relativePath = join("assets", "icons", fileName);
    return this.application.evaluate(({ app, nativeImage }, iconPath) => {
      const separator = process.platform === "win32" ? "\\" : "/";
      const fullPath = `${app.getAppPath()}${separator}${iconPath}`;
      const image = nativeImage.createFromPath(fullPath);
      return image.isEmpty() ? undefined : image.getSize();
    }, relativePath);
  }

  /**
   * Quits the app, and starts it again with the same data folder. The quit is
   * clean: Playwright calls `app.quit()` in the app, and waits until the app
   * process stops. A clean quit writes the cookies to disk. A killed process
   * does not write the cookies that are still in memory.
   */
  async restart(): Promise<void> {
    await this.application.close();
    this.application = await LucidioAppDriver.launch(this.productUrl, this.dataFolder);
  }

  /** Quits the app, and deletes its data folder. */
  async close(): Promise<void> {
    try {
      await this.application.close();
    } finally {
      await rm(this.dataFolder, { recursive: true, force: true });
    }
  }

  /** Starts the app. Quits it again if it does not use `dataFolder`. */
  private static async launch(productUrl: URL, dataFolder: string): Promise<ElectronApplication> {
    const application = await _electron.launch({
      args: [LucidioAppDriver.appFolder],
      env: {
        ...LucidioAppDriver.inheritedEnvironment(),
        LUCIDIO_PRODUCT_URL: productUrl.href,
        LUCIDIO_DATA_DIR: dataFolder,
      },
      timeout: LucidioAppDriver.startTimeout,
    });
    try {
      await LucidioAppDriver.checkDataFolder(application, dataFolder);
      return application;
    } catch (error) {
      await application.close();
      throw error;
    }
  }

  /** Makes sure that the app does not use the data folder of the employee. */
  private static async checkDataFolder(application: ElectronApplication, dataFolder: string): Promise<void> {
    const used = await application.evaluate(({ app }) => app.getPath("userData"));
    if (used !== dataFolder) {
      throw new Error(`The app uses the data folder ${used}, not the test folder ${dataFolder}.`);
    }
  }

  /** The default file of the event log, in the data folder. */
  private static eventLogPath(dataFolder: string): string {
    return join(dataFolder, "event-log.jsonl");
  }

  /** The environment of the test, with no LUCIDIO_EVENT_LOG, so that the app uses the default file. */
  private static inheritedEnvironment(): Record<string, string> {
    const environment: Record<string, string> = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (value !== undefined && name !== "LUCIDIO_EVENT_LOG") environment[name] = value;
    }
    return environment;
  }
}
