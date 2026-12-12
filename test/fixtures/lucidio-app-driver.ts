import { chmod, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { WebContents } from "electron";
import { _electron, type ElectronApplication, type Page } from "playwright";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { EventLogFile } from "./event-log-file.ts";
import { Poll } from "./poll.ts";
import { ProductSettings, type ProductAddresses } from "./product-settings.ts";

/** The state of the page of the AI product, as a script in the page reads it. */
export interface PageState {
  readonly url: string;
  readonly title: string;
  /** The text of the first heading. */
  readonly heading: string;
  /** True when the document and its resources have loaded. */
  readonly loaded: boolean;
}

/** How the driver starts the app. A restart uses the same options. */
export interface AppOptions {
  /**
   * The AI products that the app offers, in their order, with
   * `LUCIDIO_PRODUCTS`. The app shows the first one (plan of more AI
   * products, ticket T07). The default is only ChatGPT. Thus the scenarios
   * of today do not change when the catalog gets a second product.
   */
  readonly products?: readonly [Product, ...Product[]];
  /** False to start the app with the capture off, with `LUCIDIO_CAPTURE=off`. The default is true. */
  readonly capture?: boolean;
  /**
   * A folder. The app records the traffic in a new file in this folder, with
   * `LUCIDIO_TRAFFIC_RECORD` (plan, item 12). The default is no recording.
   * The driver does not make or delete the folder.
   */
  readonly trafficRecord?: string;
  /**
   * The placeholder key of the traffic recording, with
   * `LUCIDIO_PLACEHOLDER_KEY` (plan of Phase 0 task 6, rule 10): 64 hex
   * digits. The app accepts it only with `trafficRecord`. The default is no
   * key: the placeholders have numbers.
   */
  readonly placeholderKey?: string;
  /**
   * The policy file, as a JSON value, that the driver writes before the
   * first start of the app: see `writePolicyFile()`. The default is no
   * file. A restart does not write it again.
   */
  readonly policyFile?: unknown;
}

/**
 * Starts the built Lucidio app with Playwright and acts as the employee. Each
 * driver gets a new data folder, with the event log of the app in it. A
 * restart and a quit keep the folder, and close() deletes it.
 *
 * The app reads its policy file from `policy.json` in the data folder, with
 * the development setting `LUCIDIO_POLICY_FILE` (plan of the policy file and
 * the OTEL records, rule 13). No file is there unless the options or a step
 * write one. Thus a real policy file on the Mac of a developer does not
 * change a test. The app checks the file each 100 ms, so that no step waits
 * 60 seconds. The app waits at most 500 ms before it sends again to OTEL,
 * so that no step waits for a wait of up to 5 minutes (rules 11 and 13).
 *
 * By default, the driver opens the app window in the background with
 * `LUCIDIO_WINDOW=background`, so acceptance tests do not take focus or
 * disturb the desktop. Set `LUCIDIO_WINDOW=normal` to show the window when
 * debugging.
 */
export class LucidioAppDriver {
  /** The folder of package.json. Electron reads the name, the version and the main file of the app there. */
  private static readonly appFolder = fileURLToPath(new URL("../../../", import.meta.url));
  /** Shorter than the step timeout, so that a failed start shows the log of the app. */
  private static readonly startTimeout = 30_000;
  /** The longest wait for a script in the page that reads its state, in ms. */
  private static readonly scriptTimeout = 1000;
  /**
   * The variables of the person who runs the tests that the app does not get,
   * and also each variable whose name starts with `droppedPrefix`. Thus the
   * app offers only the products of the options, at the addresses of the
   * driver, uses the default folder of the event log, captures unless the
   * options turn the capture off, records the traffic only when the options
   * give a folder, has keyed placeholders only when the options give a key,
   * reads the policy file of the driver at the check time of the driver, and
   * sends again to OTEL after the wait of the driver.
   */
  private static readonly droppedVariables: ReadonlySet<string> = new Set([
    "LUCIDIO_EVENT_LOG",
    "LUCIDIO_CAPTURE",
    "LUCIDIO_TRAFFIC_RECORD",
    "LUCIDIO_PLACEHOLDER_KEY",
    "LUCIDIO_POLICY_FILE",
    "LUCIDIO_POLICY_CHECK_MS",
    "LUCIDIO_OTEL_RETRY_MS",
  ]);
  /** The start of the names of the product settings: `LUCIDIO_PRODUCTS`, and the address setting of each product. */
  private static readonly droppedPrefix = "LUCIDIO_PRODUCT";
  /** The name of the policy file in the data folder. */
  private static readonly policyFileName = "policy.json";
  /** The usual mode of a policy file: only its owner can write to it. */
  private static readonly policyFileMode = 0o644;
  /** The time between two checks of the policy file, in ms. */
  private static readonly policyCheckMs = 100;
  /** The longest wait before the app sends again to OTEL, in ms. */
  private static readonly otelRetryMs = 500;
  /** The longest wait for the capture to read the page again after a stop, in ms. */
  private static readonly captureTimeout = 10_000;
  /** The number of last lines of the error output of the app that `crashReport()` shows. */
  private static readonly outputLines = 40;
  /** The AI products of the app, with the name of each in the product bar. */
  private static readonly catalog = ProductCatalog.ofTheApp();

  /** The event log that the app writes. */
  readonly eventLog: EventLogFile;
  /** False after a quit, until a restart. */
  private running = true;
  /**
   * The AI product that the window shows: the product that the employee
   * selected last, or the first product that the app offers when the
   * employee selected none (plan of more AI products, rule 5). A restart
   * keeps it, because the app keeps the product that the employee selected
   * last in its data folder (ticket T10).
   */
  private shownProduct: Product;
  /**
   * Each line of the error output of the app since the driver started it,
   * also after a restart, with no lines about the D-Bus of Linux. The
   * console errors of the app go there.
   */
  private readonly output: string[] = [];

  private constructor(
    private application: ElectronApplication,
    private readonly addresses: ProductAddresses,
    private readonly dataFolder: string,
    private readonly options: AppOptions,
  ) {
    this.eventLog = new EventLogFile(LucidioAppDriver.eventLogPath(dataFolder));
    this.shownProduct = this.firstProduct;
    this.keepOutput(application);
  }

  /**
   * Starts the app with a new data folder. The app gets the address of the
   * test site of each AI product in `addresses`, also of a product that it
   * does not offer. Thus no test opens a real AI product.
   */
  static async start(addresses: ProductAddresses, options: AppOptions = {}): Promise<LucidioAppDriver> {
    const dataFolder = await mkdtemp(join(tmpdir(), "lucidio-app-test-"));
    try {
      if (options.policyFile !== undefined) await LucidioAppDriver.writePolicy(dataFolder, options.policyFile, LucidioAppDriver.policyFileMode);
      const application = await LucidioAppDriver.launch(addresses, dataFolder, options);
      return new LucidioAppDriver(application, addresses, dataFolder, options);
    } catch (error) {
      await rm(dataFolder, { recursive: true, force: true });
      throw error;
    }
  }

  /**
   * Replaces the policy file of the app with `document`, as JSON, as an admin
   * or MDM replaces it: the new file takes the place of the old file in one
   * step. Thus the app never reads a part of the file. The new file has the
   * mode `mode`, as it is, with no change by the umask.
   */
  async writePolicyFile(document: unknown, mode = LucidioAppDriver.policyFileMode): Promise<void> {
    await LucidioAppDriver.writePolicy(this.dataFolder, document, mode);
  }

  /** The path of the policy file of the app. */
  get policyFilePath(): string {
    return LucidioAppDriver.policyPath(this.dataFolder);
  }

  /** The number of lines that the app wrote to its error output since the driver started it. */
  get consoleLineCount(): number {
    return this.output.length;
  }

  /**
   * Waits for a line of the error output of the app that matches `match`,
   * after the first `skip` lines. Resolves with the line. `what` names the
   * line for the error message.
   */
  waitForConsoleLine(what: string, match: (line: string) => boolean, skip = 0): Promise<string> {
    return Poll.until(what, () => this.output.slice(skip).find(match));
  }

  /**
   * The page of the AI product, when it has loaded the start page of
   * `product`. The default is the product that the window shows. The page can
   * be a page that the window does not show.
   */
  async startPage(product: Product = this.shownProduct): Promise<Page> {
    const address = this.addresses[product];
    // The window can also have the product bar. The page of the product is the page on the origin of its test site.
    const page = await Poll.until(
      `page of ${product}`,
      () => this.application.windows().find((each) => LucidioAppDriver.originOf(each.url()) === address.origin),
      LucidioAppDriver.startTimeout,
    );
    await page.waitForURL(address.href, { waitUntil: "load" });
    return page;
  }

  /**
   * Makes the process of the page of the AI product crash: the main process
   * kills it, as the system can do when it has no memory. Resolves when the
   * process is gone. When the page has no process, rejects and kills
   * nothing. After a crash, Playwright cannot use the page again, because it
   * closes a page when its process crashes. Then use `runInPage()` and
   * `pageState()`.
   *
   * Do not use `forcefullyCrashRenderer()`: on Linux, the process crashes
   * itself, and it can take more than 10 seconds to end. See
   * `CaptureSessionHarness.crashPage()`.
   */
  async crashPage(): Promise<void> {
    await this.inProductPage(async (page) => {
      const pid = page.getOSProcessId();
      // On POSIX, the process ID 0 kills the process group, thus also the app. The ID -1 kills all processes of the user.
      if (pid <= 0) throw new Error(`The page has no process: its process ID is ${pid}.`);
      // The events of the page after the kill, with their time in ms, for `crashReport()`.
      const start = Date.now();
      const events: string[] = [];
      (globalThis as { lucidioCrashEvents?: string[] }).lucidioCrashEvents = events;
      const note = (event: string): void => void events.push(`${Date.now() - start} ms ${event}`);
      page.on("render-process-gone", (_event, details) => note(`render-process-gone ${details.reason}`));
      page.on("did-start-navigation", (details) => {
        if (details.isMainFrame) note(`did-start-navigation ${details.url}`);
      });
      page.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
        if (isMainFrame) note(`did-fail-load ${url} ${code} ${description}`);
      });
      page.on("did-finish-load", () => note(`did-finish-load ${page.getURL()}`));
      page.on("did-stop-loading", () => note("did-stop-loading"));
      const gone = new Promise<void>((resolve) => page.once("render-process-gone", () => resolve()));
      process.kill(pid, "SIGKILL");
      await gone;
    }, undefined);
  }

  /**
   * What the app did after `crashPage()`, for the message of a failed step:
   * the events of the page, the state of each page, and the last lines of
   * the error output of the app.
   */
  async crashReport(): Promise<string> {
    const state = await this.application.evaluate(({ webContents }) => {
      const events = (globalThis as { lucidioCrashEvents?: string[] }).lucidioCrashEvents ?? [];
      const pages = webContents
        .getAllWebContents()
        .map((contents) =>
          contents.isDestroyed()
            ? "destroyed"
            : `${contents.getURL()}: crashed ${contents.isCrashed()}, loading ${contents.isLoading()}, main frame loading ${contents.isLoadingMainFrame()}, waits for a response ${contents.isWaitingForResponse()}`,
        );
      return `Events after the crash: [${events.join("; ")}]. Pages: [${pages.join("; ")}].`;
    });
    return `${state} Error output of the app: [${this.output.slice(-LucidioAppDriver.outputLines).join(" | ")}].`;
  }

  /**
   * Runs a script in the page of the AI product, as if the employee started
   * it, and resolves with its result. It goes through the main process of
   * the app, not through Playwright. Rejects when the page has no document
   * that can run the script, for example after a crash.
   */
  async runInPage(script: string): Promise<unknown> {
    return this.inProductPage((page, code) => page.executeJavaScript(code, true) as Promise<unknown>, script);
  }

  /**
   * The state of the page of the AI product, through the main process: see
   * `runInPage()`. Undefined when the page cannot run a script in 1 second,
   * for example while it loads again after a crash.
   */
  async pageState(): Promise<PageState | undefined> {
    const script = `({ url: location.href, title: document.title, heading: document.querySelector("h1")?.textContent ?? "", loaded: document.readyState === "complete" })`;
    let state: JsonObject | undefined;
    try {
      state = JsonObject.from(await Promise.race([this.runInPage(script), delay(LucidioAppDriver.scriptTimeout, undefined)]));
    } catch {
      return undefined;
    }
    const [url, title, heading] = [state?.string("url"), state?.string("title"), state?.string("heading")];
    if (url === undefined || title === undefined || heading === undefined) return undefined;
    return { url, title, heading, loaded: state?.field("loaded") === true };
  }

  /**
   * The names of the links of the product bar, in their order (plan of more
   * AI products, rule 7). Waits until the app shows the bar, and rejects
   * when it shows none. The bar has no script, but Playwright can read it:
   * it reads a page in a world of its own.
   */
  async productBarNames(): Promise<string[]> {
    const bar = await Poll.until("product bar", () => this.productBarPage());
    await bar.waitForLoadState("load");
    return bar.getByRole("link").allTextContents();
  }

  /** True when the app shows a product bar now. */
  showsProductBar(): boolean {
    return this.productBarPage() !== undefined;
  }

  /**
   * Clicks the name of `product` in the product bar, as the employee does,
   * and waits until the window shows the page of the product (plan of more
   * AI products, rule 5). Rejects when the window does not show it. The bar
   * has no script, but Playwright can click it. The click waits for the
   * navigation that the bar stops. It ends because the bar loads its page
   * again after a selection.
   */
  async selectInProductBar(product: Product): Promise<void> {
    const name = LucidioAppDriver.nameOf(product);
    const bar = await Poll.until("product bar", () => this.productBarPage());
    await bar.waitForLoadState("load");
    await bar.getByRole("link", { name, exact: true }).click();
    await this.waitForShownProduct(product);
  }

  /**
   * Clicks the item of `product` in the menu of the app, and waits until the
   * window shows the page of the product (plan of more AI products, ticket
   * T11). Rejects when the menu has no item with the name of the product, or
   * the window does not show it. Playwright cannot click a menu of the
   * system, and the window of a test has no keyboard focus. Thus the main
   * process of the app clicks the item, as the menu does after a click of the
   * employee: Electron calls the click function of the item.
   */
  async selectInMenu(product: Product): Promise<void> {
    const name = LucidioAppDriver.nameOf(product);
    const clicked = await this.application.evaluate(({ Menu }, label) => {
      const items = (Menu.getApplicationMenu()?.items ?? []).flatMap((menu) => menu.submenu?.items ?? []);
      const item = items.find((each) => each.label === label);
      item?.click();
      return item !== undefined;
    }, name);
    if (!clicked) throw new Error(`The menu of the app has no item ${name}.`);
    await this.waitForShownProduct(product);
  }

  /** True when the app offers more than one AI product. Then each window has a product bar (plan of more AI products, rule 7). */
  get offersMoreThanOneProduct(): boolean {
    return (this.options.products ?? ProductSettings.onlyChatGpt).length > 1;
  }

  /**
   * Waits until the product bar marks only `product`, as the employee sees
   * it. The bar loads its page again after each selection, so the mark comes
   * a short time after the window shows the product. Rejects with the names
   * that the bar marks when it does not mark `product` in 10 seconds.
   */
  async waitForProductBarMark(product: Product): Promise<void> {
    const name = LucidioAppDriver.nameOf(product);
    // While the bar loads its page again, Playwright cannot read the page. Then the poll reads again.
    const marked = async (): Promise<string[] | undefined> =>
      this.productBarPage()
        ?.locator('a[aria-current="page"]')
        .allTextContents()
        .catch(() => undefined);
    // A timeout is not the result: the check below names the marked products.
    await Poll.until(`product bar that marks ${name}`, async () => (isDeepStrictEqual(await marked(), [name]) ? true : undefined)).catch(() => undefined);
    const last = await marked();
    if (!isDeepStrictEqual(last, [name])) throw new Error(`The product bar marks ${JSON.stringify(last)}, not ${name}.`);
  }

  /**
   * The AI products whose pages the windows show now: each visible page on
   * the origin of the test site of a product. A page that the window does
   * not show, and a page that has not loaded its product yet, are not in the
   * list. It goes through the main process of the app.
   */
  async shownProducts(): Promise<Product[]> {
    const addresses = await this.application.evaluate(({ BaseWindow, WebContentsView }) =>
      BaseWindow.getAllWindows()
        .flatMap((window) => window.contentView.children)
        .flatMap((view) => (view instanceof WebContentsView && view.getVisible() ? [view.webContents.getURL()] : [])),
    );
    const origins = new Set(addresses.map((address) => LucidioAppDriver.originOf(address)));
    return (Object.entries(this.addresses) as [Product, URL][]).filter(([, address]) => origins.has(address.origin)).map(([product]) => product);
  }

  /** The number of app windows that the employee can see. */
  visibleWindowCount(): Promise<number> {
    return this.application.evaluate(
      ({ BaseWindow }) => BaseWindow.getAllWindows().filter((window) => window.isVisible()).length,
    );
  }

  /**
   * Quits the app, and starts it again with the same data folder. The quit is
   * clean: Playwright calls `app.quit()` in the app, and waits until the app
   * process stops. A clean quit writes the cookies to disk. A killed process
   * does not write the cookies that are still in memory. After the restart,
   * the app shows the product that the employee selected last, as before the
   * restart.
   */
  async restart(): Promise<void> {
    await this.quit();
    this.application = await LucidioAppDriver.launch(this.addresses, this.dataFolder, this.options);
    this.running = true;
    this.keepOutput(this.application);
  }

  /**
   * Quits the app with a clean quit, as restart() does, and keeps its data
   * folder, so that a step can read the files of the app. Does nothing when
   * the app has quit.
   */
  async quit(): Promise<void> {
    if (!this.running) return;
    await this.application.close();
    this.running = false;
  }

  /**
   * True when a debugger is attached to the page of the AI product, as the
   * capture attaches one (plan, rule 17). The `webContents.debugger` of the
   * page tells this. Playwright does not use that debugger.
   */
  async debuggerAttached(): Promise<boolean> {
    const attached = await this.application.evaluate(
      ({ webContents }, origin) =>
        webContents
          .getAllWebContents()
          .filter((contents) => URL.canParse(contents.getURL()) && new URL(contents.getURL()).origin === origin)
          .map((contents) => contents.debugger.isAttached()),
      this.addresses[this.shownProduct].origin,
    );
    const [page, ...others] = attached;
    if (page === undefined || others.length > 0) throw new Error(`The app has ${attached.length} pages of the AI product, not one.`);
    return page;
  }

  /**
   * Detaches the debugger of the page of the AI product, as another tool can
   * do. It goes through the main process of the app. Then the capture of the
   * app stops, and attaches the debugger again: see `waitForCapture()`.
   */
  async detachDebugger(): Promise<void> {
    await this.inProductPage((page) => page.debugger.detach(), undefined);
  }

  /**
   * Waits until the capture reads the page again after a stop: the debugger
   * of the page is attached, and the `Network` domain is on. To know that
   * the domain is on, the page requests `path`, a page that the app does not
   * read, until the debugger gives the `Network.requestWillBeSent` event of
   * that request. The script only listens to the debugger. It sends no
   * command, so it does not change the capture.
   */
  async waitForCapture(path: string): Promise<void> {
    await Poll.until("attached debugger of the page", async () => ((await this.debuggerAttached()) ? true : undefined));
    const probe = `${path}?capture-check=${Date.now()}`;
    await this.inProductPage(
      async (page, { probe, timeout }) => {
        let seen = false;
        const listener = (_event: unknown, method: string, params: { request?: { url?: string } }): void => {
          if (method === "Network.requestWillBeSent" && params.request?.url?.endsWith(probe) === true) seen = true;
        };
        page.debugger.on("message", listener);
        try {
          const deadline = Date.now() + timeout;
          while (!seen) {
            if (Date.now() > deadline) throw new Error(`The debugger gave no Network event in ${timeout} ms.`);
            await page.executeJavaScript(`fetch(${JSON.stringify(probe)}).then((response) => response.text())`, true);
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        } finally {
          page.debugger.removeListener("message", listener);
        }
      },
      { probe, timeout: LucidioAppDriver.captureTimeout },
    );
  }

  /**
   * Runs `action` in the main process of the app, with the page of the AI
   * product that the window shows, and resolves with its result. The page of
   * the product is the page on the origin of its test site. Thus the action
   * never gets the product bar. Rejects when the app has no such page, for
   * example while the page loads the empty page again after a crash.
   */
  private async inProductPage<Result, Argument>(action: (page: WebContents, argument: Argument) => Result | Promise<Result>, argument: Argument): Promise<Result> {
    const page = await this.application.evaluateHandle(({ webContents }, origin) => {
      const found = webContents
        .getAllWebContents()
        .find((contents) => !contents.isDestroyed() && URL.canParse(contents.getURL()) && new URL(contents.getURL()).origin === origin);
      if (found === undefined) throw new Error("The app has no page of the AI product.");
      return found;
    }, this.addresses[this.shownProduct].origin);
    try {
      // Playwright gives the action the argument with each handle in it unboxed. TypeScript cannot compare that type
      // with a type parameter. The arguments of the driver have no handle, so the action gets the argument as it is.
      return await page.evaluate(action as (page: WebContents, argument: unknown) => Result | Promise<Result>, argument);
    } finally {
      await page.dispose();
    }
  }

  /**
   * The page of the product bar, or undefined when the app shows no bar. The
   * bar is the one page of the app with a `data:` address: it loads nothing
   * from the network.
   */
  private productBarPage(): Page | undefined {
    return this.application.windows().find((page) => page.url().startsWith("data:"));
  }

  /** Waits until the window shows the page of `product`, and no other page, after a selection of the employee. */
  private async waitForShownProduct(product: Product): Promise<void> {
    await Poll.until(`window that shows ${product}`, async () => (isDeepStrictEqual(await this.shownProducts(), [product]) ? true : undefined));
    this.shownProduct = product;
  }

  /** The name of `product` in the product bar and in the menu of the app. */
  private static nameOf(product: Product): string {
    const name = LucidioAppDriver.catalog.find(product)?.name;
    if (name === undefined) throw new Error(`The catalog has no product ${product}.`);
    return name;
  }

  /** The AI product that the window shows at the first start of the app, with a new data folder: the first product that the app offers. */
  private get firstProduct(): Product {
    return (this.options.products ?? ProductSettings.onlyChatGpt)[0];
  }

  /** The origin of `address`, or undefined when it is not an address with an origin. */
  private static originOf(address: string): string | undefined {
    return URL.canParse(address) ? new URL(address).origin : undefined;
  }

  /** Quits the app, if it still runs, and deletes its data folder. */
  async close(): Promise<void> {
    try {
      await this.quit();
    } finally {
      await rm(this.dataFolder, { recursive: true, force: true });
    }
  }

  /**
   * Keeps each line of the error output of the app, for `crashReport()` and
   * `waitForConsoleLine()`. A line can come in more than one piece of data.
   */
  private keepOutput(application: ElectronApplication): void {
    const stderr = application.process().stderr;
    let start = "";
    const keep = (line: string): void => {
      if (line.trim() !== "" && !line.includes("dbus")) this.output.push(line.trim());
    };
    stderr?.on("data", (chunk: Buffer) => {
      const lines = (start + chunk.toString("utf8")).split("\n");
      // The last part has no line end yet: the next data continues it.
      start = lines.pop() ?? "";
      for (const line of lines) keep(line);
    });
    stderr?.on("end", () => keep(start));
  }

  /** Starts the app. Quits it again if it does not use `dataFolder`. */
  private static async launch(addresses: ProductAddresses, dataFolder: string, options: AppOptions): Promise<ElectronApplication> {
    const application = await _electron.launch({
      args: [LucidioAppDriver.appFolder],
      env: {
        ...LucidioAppDriver.inheritedEnvironment(),
        ...ProductSettings.of(addresses, options.products),
        LUCIDIO_DATA_DIR: dataFolder,
        LUCIDIO_WINDOW: process.env.LUCIDIO_WINDOW || "background",
        ...(options.capture === false ? { LUCIDIO_CAPTURE: "off" } : {}),
        ...(options.trafficRecord === undefined ? {} : { LUCIDIO_TRAFFIC_RECORD: options.trafficRecord }),
        ...(options.placeholderKey === undefined ? {} : { LUCIDIO_PLACEHOLDER_KEY: options.placeholderKey }),
        LUCIDIO_POLICY_FILE: LucidioAppDriver.policyPath(dataFolder),
        LUCIDIO_POLICY_CHECK_MS: String(LucidioAppDriver.policyCheckMs),
        LUCIDIO_OTEL_RETRY_MS: String(LucidioAppDriver.otelRetryMs),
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

  /** The default folder of the event log, the send buffer, in the data folder. */
  private static eventLogPath(dataFolder: string): string {
    return join(dataFolder, "event-log");
  }

  /** The policy file of the app, in the data folder. */
  private static policyPath(dataFolder: string): string {
    return join(dataFolder, LucidioAppDriver.policyFileName);
  }

  /** Writes a new policy file next to the policy file of the app, and then renames it to the name of the policy file. */
  private static async writePolicy(dataFolder: string, document: unknown, mode: number): Promise<void> {
    const path = LucidioAppDriver.policyPath(dataFolder);
    const newFile = `${path}.new`;
    await writeFile(newFile, `${JSON.stringify(document, null, 2)}\n`);
    // The umask can remove bits from the mode of a new file. chmod() sets the mode as it is.
    await chmod(newFile, mode);
    await rename(newFile, path);
  }

  /** The environment of the test, with no variable of `droppedVariables`. */
  private static inheritedEnvironment(): Record<string, string> {
    const environment: Record<string, string> = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (value !== undefined && !LucidioAppDriver.droppedVariables.has(name) && !name.startsWith(LucidioAppDriver.droppedPrefix)) environment[name] = value;
    }
    return environment;
  }
}
