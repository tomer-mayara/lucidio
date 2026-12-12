import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { WebProduct } from "../../src/lucidio-app/capture/web-product.ts";
import { AppCapture, type CaptureOutput, EventLogOutput, type PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { EventLogFile } from "./event-log-file.ts";
import { FakeApp } from "./fake-app.ts";
import { FakeLogTransport } from "./fake-log-transport.ts";
import { ProductPageHarness } from "./product-page-harness.ts";
import { SelectionWindow } from "./selection-window.ts";
import { TemporaryFolder } from "./temporary-folder.ts";
import type { TestWebProduct } from "./test-web-product.ts";

/**
 * The output of the capture of a test: the real output of the event log, and
 * the facts of its close. `stops()` gives the number of stops that the
 * readers have now.
 */
class WatchedOutput implements CaptureOutput<ProductView> {
  /** The number of calls of `close()`. */
  closes = 0;
  /** The stops that the readers had at the first close. Undefined while the output is open. */
  stopsAtClose: number | undefined;

  constructor(
    private readonly output: EventLogOutput,
    private readonly stops: () => number,
  ) {}

  session(page: ProductView, product: WebProduct, address: URL): PageCapture {
    return this.output.session(page, product, address);
  }

  close(): Promise<void> {
    this.closes += 1;
    this.stopsAtClose ??= this.stops();
    return this.output.close();
  }
}

/**
 * The capture of the app with the pages of test products, for the
 * integration tests of `AppCapture`. It has the real parts: the event log in
 * a temporary folder, the policy with the policy file of the test, and the
 * sender. The network of the sender is a fake that is offline, so the lines
 * stay in the event log. The app is a fake app at quit, whose quit the
 * capture holds. Runs only in Electron.
 */
export class AppCaptureBench {
  /** The ID of the policy in the policy file of the test. */
  static readonly policyId = "app-capture-test";

  readonly app = new FakeApp();
  /** The console errors of the capture, each with its error, in their order. */
  readonly errors: string[] = [];
  readonly log: EventLogFile;
  readonly output: WatchedOutput;
  readonly capture: AppCapture<ProductView>;
  /** The test product of each page, in the order of the pages. */
  private readonly products: TestWebProduct[] = [];
  /** Writes a console error of the capture to `errors`. */
  private readonly reportError = (message: string, error?: unknown): void => {
    this.errors.push(error === undefined ? message : `${message} ${String(error)}`);
  };

  private constructor(
    private readonly t: TestContext,
    folder: string,
  ) {
    const eventLogFolder = join(folder, "event-log");
    const policyFile = join(folder, "policy.json");
    // An OTEL host that is not on the laptop: the sender does not send while the network is offline.
    writeFileSync(policyFile, JSON.stringify({ formatVersion: 1, id: AppCaptureBench.policyId, otel: { logsEndpoint: "https://otel.example.com/v1/logs" }, rules: [] }));
    const transport = new FakeLogTransport();
    transport.online = false;
    const output = EventLogOutput.open(
      { folder: eventLogFolder, version: "0.0.0-test", transport: () => transport, settings: { policyFile, policyCheckMs: 60_000, otelRetryMs: 300_000 } },
      this.reportError,
    );
    this.output = new WatchedOutput(output, () => this.readerStops().flat().length);
    this.capture = new AppCapture(this.output, this.reportError);
    this.capture.holdQuit(this.app);
    this.log = new EventLogFile(eventLogFolder);
    // Also when the test fails before its quit: the policy file source and the sender stop, and the event log closes.
    t.after(() => this.capture.quit());
  }

  static open(t: TestContext): AppCaptureBench {
    return new AppCaptureBench(t, TemporaryFolder.create(t));
  }

  /** Opens a page of `product`, with its session of the capture. */
  async page(product: TestWebProduct): Promise<ProductPageHarness> {
    this.products.push(product);
    return ProductPageHarness.inCapture(this.t, this.capture, product);
  }

  /**
   * Opens a window that offers `products`, as the app opens it, with this
   * capture. The window makes the page of a product at the first selection
   * of the product. It shows the first product at once. Resolves when its
   * page has loaded.
   */
  async window(products: readonly [TestWebProduct, ...TestWebProduct[]]): Promise<SelectionWindow> {
    this.products.push(...products);
    return SelectionWindow.open(this.t, this.capture, products, this.reportError);
  }

  /** The causes of the stops of the readers of each page, in the order of the pages. */
  readerStops(): string[][] {
    return this.products.flatMap((product) => product.readers.map((reader) => [...reader.stops]));
  }
}
