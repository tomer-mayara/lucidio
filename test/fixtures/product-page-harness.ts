import type { ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { AppCapture, type PageCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { type PageReaders, ProductSession } from "../../src/lucidio-app/shell/product-session.ts";
import { ProductStorage } from "../../src/lucidio-app/shell/product-storage.ts";
import type { ProductView } from "../../src/lucidio-app/shell/product-view.ts";
import { TrafficFile } from "../../src/lucidio-app/shell/traffic-file.ts";
import { ProductWindow } from "./product-window.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";
import { RecordingServer } from "./signed-in-requests-harness.ts";
import type { TestWebProduct } from "./test-web-product.ts";

/**
 * The page of a test product, with the capture that the app connects to it:
 * a window of the app with a page in the partition of the product and with
 * its sign-in hosts, and the `ProductSession` of the page, which gives the
 * traffic of the page to the reader of the product, or to the traffic
 * recorder. Runs only in Electron. The product is a local `RecordingServer`,
 * at the address that a development setting gives in the app. The page and
 * the server close when the test ends.
 */
export class ProductPageHarness {
  /** The lines that the reader of the product writes, when the test gives the reader no capture of the app. */
  readonly sink = new RecordingRecordSink();
  /** The errors that the capture reported. */
  readonly errors: unknown[] = [];
  private readonly window: ProductWindow;
  /** Ends the capture as the app does at quit. */
  private endCapture: () => Promise<void> = () => Promise.resolve();

  private constructor(
    t: TestContext,
    /** The test product, which records each request that it receives. */
    readonly site: RecordingServer,
    product: TestWebProduct,
  ) {
    site.answer("/", (response) => ProductPageHarness.startPage(response));
    this.window = new ProductWindow(new ProductStorage(product.partition, site.url), { signInHosts: product.signInHosts });
    // At once, so that the window also closes when the start of the test fails: the tests after it share the Electron app.
    t.after(() => this.window.close());
  }

  /**
   * Opens the start page with the session of the page, as the app makes it.
   * The reader of the product writes its lines to `sink`, and sends its own
   * requests with the sign-in of the page, as the product declares them.
   */
  static async capture(t: TestContext, product: TestWebProduct): Promise<ProductPageHarness> {
    const harness = new ProductPageHarness(t, await RecordingServer.start(t), product);
    const sequence = new RecordSequence();
    const readers: PageReaders = {
      sendOwnRequests: true,
      reader: (each, address, requests) => each.reader(address, harness.sink, sequence, requests, (error) => harness.errors.push(error)),
    };
    const session = new ProductSession(harness.window.page, product, harness.site.url, readers, (message, error) => harness.errors.push(error ?? message));
    // At once, so that the capture also ends when the start of the test fails.
    t.after(() => session.end());
    await harness.open(session);
    return harness;
  }

  /**
   * Opens the start page with the capture of the app, as `main.ts` does:
   * `capture` makes the session of the page, and the session starts on the
   * blank page, before the product loads.
   */
  static async inCapture(t: TestContext, capture: AppCapture<ProductView>, product: TestWebProduct): Promise<ProductPageHarness> {
    const harness = new ProductPageHarness(t, await RecordingServer.start(t), product);
    await harness.openIn(capture, product);
    return harness;
  }

  /**
   * Opens the start page with the traffic recording of the app, as a
   * development build with `LUCIDIO_TRAFFIC_RECORD` does. The recorder
   * writes to a new traffic file in `folder`.
   */
  static async record(t: TestContext, product: TestWebProduct, folder: string): Promise<ProductPageHarness> {
    const harness = new ProductPageHarness(t, await RecordingServer.start(t), product);
    const trafficFile = TrafficFile.open(folder, new Date());
    // At once, so that this also occurs when the test or its start fails: the capture ends one time, and then the file
    // closes, as at the quit of the app. The recorder writes a line at the end of the capture, so the file closes after it.
    t.after(async () => {
      await harness.quit();
      await trafficFile.close();
    });
    const capture = AppCapture.open(LaunchSettings.read(false, {}, [], new ProductCatalog([product])), {
      version: "0.0.0-test",
      dataFolder: folder,
      transport: () => {
        throw new Error("The traffic recording uses no network.");
      },
      trafficFile,
      console: {
        warn: (message) => harness.errors.push(message),
        // The console errors of the capture are lines of ErrorConsole (ticket ER24).
        error: (text) => harness.errors.push(text),
      },
    });
    if (capture === undefined) throw new Error("The app opened no traffic recording.");
    harness.endCapture = () => capture.quit();
    await harness.openIn(capture, product);
    return harness;
  }

  /** Sends a POST from the page to the path, with these headers and this body of text or of bytes. Resolves when the page has the response. */
  post(path: string, headers: Readonly<Record<string, string>>, body: string | Uint8Array): Promise<void> {
    return ProductPageHarness.postFrom(this.window.page, path, headers, body);
  }

  /** Sends a POST from `page` to the path, with these headers and this body of text or of bytes. Resolves when the page has all of the response. */
  static async postFrom(page: ProductView, path: string, headers: Readonly<Record<string, string>>, body: string | Uint8Array): Promise<void> {
    const bodyCode = typeof body === "string" ? JSON.stringify(body) : `new Uint8Array(${JSON.stringify([...body])})`;
    const init = `{ method: "POST", headers: ${JSON.stringify(headers)}, body: ${bodyCode} }`;
    await page.webContents.executeJavaScript(`fetch(${JSON.stringify(path)}, ${init}).then((response) => response.arrayBuffer())`, true);
  }

  /**
   * Sends a POST from the page to the path, with these headers and this body
   * of bytes. The page reads the response body until it has `bytes` bytes, or
   * until the body ends, and then aborts the request. Resolves after the
   * abort.
   */
  async postAndAbort(path: string, headers: Readonly<Record<string, string>>, body: Uint8Array, bytes: number): Promise<void> {
    const script = `(async () => {
      const controller = new AbortController();
      const init = { method: "POST", headers: ${JSON.stringify(headers)}, body: new Uint8Array(${JSON.stringify([...body])}), signal: controller.signal };
      const reader = (await fetch(${JSON.stringify(path)}, init)).body.getReader();
      for (let count = 0; count < ${bytes}; ) {
        const { done, value } = await reader.read();
        if (done) break;
        count += value.length;
      }
      controller.abort();
    })()`;
    await this.window.page.webContents.executeJavaScript(script, true);
  }

  /** Ends the traffic recording as the app does at quit, and closes the traffic file. A second call does not end it again. */
  quit(): Promise<void> {
    return this.endCapture();
  }

  /** Asks `capture` for the session of the page, and opens the start page with it. `capture` ends the session at its quit. */
  private async openIn(capture: AppCapture<ProductView>, product: TestWebProduct): Promise<void> {
    const session = capture.session(this.window.page, product, this.site.url);
    if (session === undefined) throw new Error(`The capture made no session for the page of ${product.id}.`);
    await this.open(session);
  }

  /** Starts the capture on a blank page, and then loads the start page, as the app does. */
  private async open(session: PageCapture): Promise<void> {
    await this.window.page.load(() => session.start());
  }

  /** Answers with the start page of a test product. */
  static startPage(response: ServerResponse): void {
    // The page has an icon, so that the browser does not request /favicon.ico.
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end('<!doctype html><title>Test product</title><link rel="icon" href="data:,">');
  }
}
