import type { ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import type { NetworkReader } from "../../src/lucidio-app/capture/network-event.ts";
import { NetworkTap } from "../../src/lucidio-app/shell/network-tap.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import { SignedInRequests } from "../../src/lucidio-app/shell/signed-in-requests.ts";
import { TrafficFile } from "../../src/lucidio-app/shell/traffic-file.ts";
import { TrafficRecorder } from "../../src/lucidio-app/traffic-record/traffic-recorder.ts";
import { ProductWindow } from "./product-window.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";
import { RecordingServer } from "./signed-in-requests-harness.ts";
import type { TestWebProduct } from "./test-web-product.ts";

/**
 * The page of a test product, with the capture that `main.ts` connects to it:
 * a window of the app with a page in the partition of the product and with
 * its sign-in hosts, and a `NetworkTap` that gives the traffic of the page to
 * the reader of the product, or to the traffic recorder. Runs only in
 * Electron. The product is
 * a local `RecordingServer`, at the address that a development setting gives
 * in the app. The page and the server close when the test ends.
 */
export class ProductPageHarness {
  /** The lines that the reader of the product writes. */
  readonly sink = new RecordingRecordSink();
  /** The errors that the capture reported. */
  readonly errors: unknown[] = [];
  private readonly window: ProductWindow;
  private tap: NetworkTap | undefined;
  private file: TrafficFile | undefined;
  /** The first call of `quit()`. Undefined before it. */
  private quitting: Promise<void> | undefined;

  private constructor(
    /** The test product, which records each request that it receives. */
    readonly site: RecordingServer,
    product: TestWebProduct,
  ) {
    site.answer("/", (response) => ProductPageHarness.startPage(response));
    this.window = new ProductWindow(new ProductStorage(product.partition, site.url), { signInHosts: product.signInHosts });
  }

  /**
   * Opens the start page with the capture of the app. The reader of the
   * product writes its lines to `sink`, and sends its own requests with the
   * sign-in of the page, as the product declares them.
   */
  static async capture(t: TestContext, product: TestWebProduct): Promise<ProductPageHarness> {
    const harness = new ProductPageHarness(await RecordingServer.start(t), product);
    const { debugger: pageDebugger, session } = harness.window.page.webContents;
    // As in the app, the own requests listen to the debugger before the tap.
    const requests = SignedInRequests.forPage(pageDebugger, session, { product: harness.site.url, ownRequests: product.ownRequests });
    const reader = product.reader(harness.site.url, harness.sink, new RecordSequence(), requests);
    await harness.open(t, reader);
    return harness;
  }

  /** Opens the start page with the traffic recorder of the app, which writes to a new traffic file in `folder`. */
  static async record(t: TestContext, product: TestWebProduct, folder: string): Promise<ProductPageHarness> {
    const harness = new ProductPageHarness(await RecordingServer.start(t), product);
    const file = TrafficFile.open(folder, new Date());
    harness.file = file;
    // Also when the test fails before quit(): the tap stops one time, and the file closes.
    t.after(() => harness.quit());
    await harness.open(t, new TrafficRecorder(harness.site.url, product.signInHosts, product.recordingRules.pathsWithNoBody, file));
    return harness;
  }

  /** Sends a POST from the page to the path, with these headers and this body. Resolves when the page has the response. */
  async post(path: string, headers: Readonly<Record<string, string>>, body: string): Promise<void> {
    const init = JSON.stringify({ method: "POST", headers, body });
    await this.window.page.webContents.executeJavaScript(`fetch(${JSON.stringify(path)}, ${init}).then((response) => response.text())`, true);
  }

  /** Stops the capture as the app does at quit, and closes the traffic file. A second call does not stop the capture again. */
  quit(): Promise<void> {
    this.quitting ??= this.stopAndClose();
    return this.quitting;
  }

  private async stopAndClose(): Promise<void> {
    await this.tap?.stop(new Date().toISOString(), "quit");
    await this.file?.close();
  }

  /** Starts the tap on a blank page, and then loads the start page, as the app does. */
  private async open(t: TestContext, reader: NetworkReader): Promise<void> {
    t.after(() => this.window.close());
    const tap = new NetworkTap(this.window.page.webContents.debugger, reader, (error) => this.errors.push(error));
    this.tap = tap;
    await this.window.page.load(async () => {
      await tap.attach();
    });
  }

  private static startPage(response: ServerResponse): void {
    // The page has an icon, so that the browser does not request /favicon.ico.
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end('<!doctype html><title>Test product</title><link rel="icon" href="data:,">');
  }
}
