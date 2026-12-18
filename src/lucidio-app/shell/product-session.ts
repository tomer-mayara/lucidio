import type { NetworkReader } from "../capture/network-event.ts";
import type { ProductRequests } from "../capture/product-request.ts";
import type { WebProduct } from "../capture/web-product.ts";
import { CaptureSession } from "./capture-session.ts";
import type { ConsoleReport } from "./error-console.ts";
import { NetworkTap } from "./network-tap.ts";
import type { ProductView } from "./product-view.ts";
import { type PageRequests, SignedInRequests } from "./signed-in-requests.ts";

/** How the capture of a page gets its reader: the reader of its product, or in development the traffic recorder. */
export interface PageReaders {
  /**
   * True when a reader sends the own requests that its product declares.
   * False for the traffic recorder: then the app sends no request of its own.
   */
  readonly sendOwnRequests: boolean;
  /** Makes the reader of one page of `product`, whose address in this run is `address`. The reader sends its own requests through `requests`. */
  reader(product: WebProduct, address: URL, requests: ProductRequests): NetworkReader;
}

/**
 * The capture of one page of an AI product (plan of more AI products, "The
 * parts"): its own requests, its reader, its `NetworkTap`, and the
 * `CaptureSession` that keeps the tap on (browser capture plan, rule 14). The
 * traffic goes from the tap to the reader. `AppCapture` makes it.
 *
 * The tap gives each request of the page to the own requests of the page,
 * with the start and the end of the turn of its event in the queue of the
 * tap (ticket ER29 and the review of PR 218, see `RequestObserver`). The own
 * requests keep the sign-in of a request only at the end of the turn, after
 * the reader got the request. Thus they never use a sign-in that the reader
 * did not get yet. Each page has its own `SignedInRequests`, with its own
 * limit of open requests. The session stops them at its end (ticket ER14):
 * see `end()`.
 */
export class ProductSession {
  private readonly requests: PageRequests;
  private readonly capture: CaptureSession;
  /** The result of the first `end()`. */
  private ending: Promise<void> | undefined;

  /**
   * Starts to listen to the page and its debugger. `address` is the address
   * of `product` in this run: its start page, or the address of a
   * development setting. Each console error of the tap and of the life of
   * the capture names `product` (ticket ER24).
   */
  constructor(page: ProductView, product: WebProduct, address: URL, readers: PageReaders, reportError: ConsoleReport) {
    const { debugger: pageDebugger, session } = page.webContents;
    const report = (operation: string, error?: unknown): void => reportError(operation, error, product.id);
    this.requests = SignedInRequests.forPage(session, { product: address, ownRequests: readers.sendOwnRequests ? product.ownRequests : undefined });
    const reader = readers.reader(product, address, this.requests);
    const reportTap = (error: unknown): void => report("Lucidio could not read the network traffic.", error);
    const tap = new NetworkTap(pageDebugger, reader, reportTap, NetworkTap.timeLimit, this.requests);
    this.capture = new CaptureSession(page, tap, report);
  }

  /**
   * Starts the capture. Call it on the empty page before the AI product
   * loads, as the `beforeProduct` of `ProductView.load()`. Resolves after the
   * first try, also when it fails. Never rejects.
   */
  start(): Promise<void> {
    return this.capture.start();
  }

  /**
   * Ends the capture for good, at the close of the window of the page or at
   * the quit: the reader gets one stop with the cause `quit`. At the start of
   * the end, the own requests of the page stop (ticket ER14, owner's
   * decision 8 of 17 December 2026): a request that waits and each new
   * request do not go, and the app forgets the sign-in of the page. A
   * request that went is not aborted. Resolves when the reader has the stop,
   * and each request that went has ended and the reader wrote its line,
   * when the reader writes it as `ProductRequests.get()` states: in a
   * handler that it chains at once, with no `await` before the write. Thus
   * the page writes no line after the end. Never rejects. A second call
   * gives the result of the first call.
   */
  end(): Promise<void> {
    this.ending ??= this.endForGood();
    return this.ending;
  }

  /** The own requests stop first, so that no request goes while the capture ends. Both end at the same time. */
  private async endForGood(): Promise<void> {
    const requests = this.requests.stop();
    await this.capture.end();
    await requests;
  }
}
