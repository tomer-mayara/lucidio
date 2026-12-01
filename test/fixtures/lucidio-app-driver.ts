import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, type Page } from "playwright";

/**
 * Starts the built Lucidio app with Playwright and acts as the employee. Each
 * app gets a new data folder, and close() deletes it.
 */
export class LucidioAppDriver {
  /** The folder of package.json. Electron reads the name, the version and the main file of the app there. */
  private static readonly appFolder = fileURLToPath(new URL("../../../", import.meta.url));
  /** Shorter than the step timeout, so that a failed start shows the log of the app. */
  private static readonly startTimeout = 30_000;

  private constructor(
    private readonly application: ElectronApplication,
    private readonly dataFolder: string,
  ) {}

  /** Starts the app with the AI product at `productUrl`. */
  static async start(productUrl: URL): Promise<LucidioAppDriver> {
    const dataFolder = await mkdtemp(join(tmpdir(), "lucidio-app-test-"));
    let driver: LucidioAppDriver | undefined;
    try {
      const application = await _electron.launch({
        args: [LucidioAppDriver.appFolder],
        env: {
          ...LucidioAppDriver.inheritedEnvironment(),
          LUCIDIO_PRODUCT_URL: productUrl.href,
          LUCIDIO_DATA_DIR: dataFolder,
        },
        timeout: LucidioAppDriver.startTimeout,
      });
      driver = new LucidioAppDriver(application, dataFolder);
      await driver.checkDataFolder();
      return driver;
    } catch (error) {
      if (driver === undefined) await rm(dataFolder, { recursive: true, force: true });
      else await driver.close();
      throw error;
    }
  }

  /** The page of the AI product, in the vendor view of the app. */
  vendorPage(): Promise<Page> {
    return this.application.firstWindow();
  }

  /** The number of app windows that the employee can see. */
  visibleWindowCount(): Promise<number> {
    return this.application.evaluate(
      ({ BaseWindow }) => BaseWindow.getAllWindows().filter((window) => window.isVisible()).length,
    );
  }

  async close(): Promise<void> {
    try {
      await this.application.close();
    } finally {
      await rm(this.dataFolder, { recursive: true, force: true });
    }
  }

  /** Makes sure that the app does not use the data folder of the employee. */
  private async checkDataFolder(): Promise<void> {
    const used = await this.application.evaluate(({ app }) => app.getPath("userData"));
    if (used !== this.dataFolder) {
      throw new Error(`The app uses the data folder ${used}, not the test folder ${this.dataFolder}.`);
    }
  }

  private static inheritedEnvironment(): Record<string, string> {
    const environment: Record<string, string> = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (value !== undefined) environment[name] = value;
    }
    return environment;
  }
}
