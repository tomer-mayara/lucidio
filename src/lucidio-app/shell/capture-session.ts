import type { RenderProcessGoneDetails } from "electron";
import type { CaptureStop } from "../capture/network-event.ts";
import type { NetworkTap } from "./network-tap.ts";
import type { ProductView } from "./product-view.ts";

/**
 * The tries to start the capture (plan, rule 14, and the owner decision of
 * 5 December 2026): a try at once, a try after the first wait, and a try
 * after the second wait. After the last failure, the tries wait for the next
 * load of the page. While they wait, no timer runs.
 *
 * Only the series that runs can change the state: `endTry` gets only the
 * results of its tries. A try of an earlier series changes nothing when it
 * ends: no state, no stop and no new try.
 */
class CaptureTries {
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** True after the last failure of a series of tries, until the next load of the page. */
  private waitsForLoad = false;
  /** The number of the series of tries that runs. A try of an earlier series changes nothing when it ends. */
  private series = 0;

  constructor(
    /** The waits before the second try and before each try after it, in ms. */
    private readonly waits: readonly number[],
    /** Tries once, and changes no state. Resolves with the cause of the stop when the try fails. Never rejects. */
    private readonly tryOnce: () => Promise<CaptureStop | undefined>,
    /** Ends a try of the series that runs, and changes the state. Returns true when no more tries are necessary. */
    private readonly endTry: (failure: CaptureStop | undefined) => boolean,
    /** Tells that the last try of a series failed. */
    private readonly failed: () => void,
  ) {}

  /** The number of tries in a series. */
  get count(): number {
    return this.waits.length + 1;
  }

  /** Stops the series that runs, if there is one, and starts a new series. Resolves after its first try. */
  async start(): Promise<void> {
    this.stop();
    await this.next(this.series, 0);
  }

  /** Starts a new series of tries if the tries wait for the next load of the page. */
  pageLoads(): void {
    if (this.waitsForLoad) void this.start();
  }

  /**
   * Stops the series that runs. Then no new try comes, and the tries do not
   * wait for a load. A try that waits changes nothing when it ends.
   */
  stop(): void {
    this.series += 1;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.waitsForLoad = false;
  }

  private async next(series: number, failures: number): Promise<void> {
    const failure = await this.tryOnce();
    // A new series can start while the try waits, for example after a crash. Then this try changes nothing.
    if (series !== this.series || this.endTry(failure)) return;
    const wait = this.waits[failures];
    if (wait === undefined) {
      this.waitsForLoad = true;
      this.failed();
    } else {
      this.timer = setTimeout(() => void this.next(series, failures + 1), wait);
    }
  }
}

/**
 * The life of the capture of one `ProductView`, a page (plan, rule 14).
 * It starts the capture: it attaches the `NetworkTap` and enables the
 * `Network` domain. Then it keeps the capture on:
 *
 * - **A crash of the page.** It stops the capture with the cause `crash`,
 *   loads an empty page, enables the domain again, and then loads the
 *   address that the page had at the crash. The page loads the address of
 *   the AI product if that address is not on the AI product.
 * - **A detach of the debugger.** It stops the capture with the cause
 *   `detach`, and attaches the debugger again.
 * - **A failed start.** When the attach fails, or `Network.enable` fails or
 *   does not end in time, it stops the capture with the cause `detach` or
 *   `enable`.
 * - **The tries.** It tries to start the capture at once, after 1 second and
 *   after 5 seconds. After three failures, it writes a console error, and
 *   tries again only when the page loads again. A failed try does not stop
 *   the capture again: each period with no capture has one stop. A crash
 *   starts a new series of tries, also while a try waits. A try of an
 *   earlier series changes nothing when it ends.
 * - **The end.** At its end, it stops the capture with the cause `quit`,
 *   once: at the quit of the app, and when the employee closes the window of
 *   the page (plan of more AI products, rule 9). The page is still open then,
 *   so the tap can still read its bodies. After the end, nothing starts the
 *   capture again. A detach because the page closes is part of the end. It
 *   does not close the event log, and it does not hold the quit of the app:
 *   `AppCapture` does this for all pages.
 * - **A new document.** When a navigation of the main frame to a new
 *   document commits, for example at a reload, the reader gets a
 *   `document-replaced` event (ticket ER11). When the navigation commits the
 *   error page of the browser, for example because no response came,
 *   Electron gives no `did-navigate`. Then the reader gets the event when
 *   that error page has loaded (see `loadFailed()`). A change of the page
 *   inside the same document gives none, and a navigation that does not
 *   commit gives none, for example a response with HTTP 204 or a download.
 *   The capture does not stop.
 *
 * Each stop and each new document has the time of the clock of the app,
 * because no browser event has it. They go through the queue of the tap, so
 * the reader first gets the events that came before them. The page loads and
 * works also when the capture fails (rule 14).
 */
export class CaptureSession {
  /** The waits before the second and the third try, in ms. */
  static readonly waits: readonly number[] = [1000, 5000];
  /** The browser's error code of a navigation that the browser or the page cancelled: `net::ERR_ABORTED`. */
  private static readonly aborted = -3;

  /**
   * - `new`: the first try did not end.
   * - `reading`: the tap reads the traffic of the page.
   * - `stopped`: the capture stopped, and the reader has the stop.
   * - `ended`: the capture ended. Nothing starts it again.
   */
  private state: "new" | "reading" | "stopped" | "ended" = "new";
  private readonly tries: CaptureTries;
  /** The result of the first `end()`. */
  private ending: Promise<void> | undefined;
  /** True after a failed load of the main frame, until the next load of a page ends or the next navigation starts: see `loadFailed()`. */
  private errorPage = false;

  /**
   * Starts to listen to the page and its debugger. Call `start()` on the
   * empty page before the AI product loads, as the `beforeProduct` of
   * `ProductView.load()`.
   */
  constructor(
    private readonly page: ProductView,
    private readonly tap: NetworkTap,
    /** Writes a console error. */
    private readonly reportError: (message: string, error?: unknown) => void,
    waits: readonly number[] = CaptureSession.waits,
  ) {
    this.tries = new CaptureTries(
      waits,
      () => this.tryToRead(),
      (failure) => this.endTry(failure),
      () => this.reportError(`Lucidio could not start the capture again after ${this.tries.count} tries. It tries again when the page loads again.`),
    );
    const contents = page.webContents;
    contents.on("render-process-gone", (_event, details) => this.crashed(details));
    contents.debugger.on("detach", () => this.detached());
    contents.on("did-start-navigation", (details) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      this.errorPage = false;
      this.tries.pageLoads();
    });
    // Only for the main frame, and not for a change inside the same document or for an error page.
    contents.on("did-navigate", () => this.tap.documentReplaced(CaptureSession.now()));
    contents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => this.loadFailed(code, isMainFrame));
    // Only for the main frame.
    contents.on("did-finish-load", () => this.pageLoaded());
    contents.once("destroyed", () => this.tries.stop());
  }

  /**
   * Starts the capture. Resolves after the first try, also when it fails, so
   * that the AI product loads. Never rejects.
   */
  start(): Promise<void> {
    return this.tries.start();
  }

  /**
   * Ends the capture for good: the reader gets the stop with the cause
   * `quit`. Resolves when the reader has the stop. Never rejects. A second
   * call gives the result of the first call.
   */
  end(): Promise<void> {
    this.ending ??= this.stopForGood();
    return this.ending;
  }

  private async stopForGood(): Promise<void> {
    this.state = "ended";
    this.tries.stop();
    await this.tap.stop(CaptureSession.now(), "quit");
  }

  /**
   * One try: attaches the tap, if the debugger is not attached, and enables
   * the `Network` domain. Resolves with the cause of the stop when this
   * fails. It changes no state: `endTry()` does that, only for the series of
   * tries that runs.
   */
  private async tryToRead(): Promise<CaptureStop | undefined> {
    // Nothing attaches when the session is over. Then `endTry()` ends the tries.
    if (this.isOver()) return undefined;
    try {
      // The tap reports a failure of `Network.enable`.
      return (await this.tap.attach()) ? undefined : "enable";
    } catch (error) {
      // The attach fails at once. Thus the series of this try still runs.
      this.reportError("Lucidio could not attach to the page.", error);
      return "detach";
    }
  }

  /**
   * Ends a try of the series of tries that runs. When the try did not fail,
   * the tap reads. Else, the capture stops with the cause `failure`. Returns
   * true when no more tries are necessary.
   */
  private endTry(failure: CaptureStop | undefined): boolean {
    // The capture can end, or the page can close, before or during the try.
    if (this.isOver()) return true;
    if (failure === undefined) {
      this.state = "reading";
      return true;
    }
    this.stop(failure);
    return false;
  }

  /**
   * After a crash, the debugger stays attached, and the page shows no document.
   * The session stops the capture, and loads the page again. The first try
   * comes on the empty page, before the AI product loads.
   */
  private crashed(details: RenderProcessGoneDetails): void {
    if (this.isOver()) return;
    this.reportError(`The page crashed (${details.reason}, exit code ${details.exitCode}). Lucidio loads it again.`);
    const address = this.page.webContents.getURL();
    this.stop("crash");
    this.tries.stop();
    this.page
      .load(() => this.tries.start(), address)
      .catch((error: unknown) => this.reportError("Lucidio could not load the AI product again after a crash.", error));
  }

  /** A detach when the page closes, for example with its window, or after the end of the capture, is not a stop. */
  private detached(): void {
    if (this.state !== "reading" || this.page.isClosed) return;
    this.stop("detach");
    void this.tries.start();
  }

  /**
   * A load failed with the browser's error `code`. When the browser commits
   * its error page for a navigation of the main frame, Electron gives
   * `did-fail-load`, but no `did-navigate`. Then the error page loads, and
   * Electron gives `did-finish-load`. Thus a failure of the main frame that
   * is not a cancel waits for the next end of a load: see `pageLoaded()`.
   * The next navigation of the main frame forgets the failure. Thus a
   * failure of a document that had its `did-navigate`, and that never ends
   * its load, gives no second event.
   */
  private loadFailed(code: number, isMainFrame: boolean): void {
    if (isMainFrame && code !== CaptureSession.aborted) this.errorPage = true;
  }

  /** A page loaded in the main frame. After a failure (see `loadFailed()`), the error page of the browser replaced the document. */
  private pageLoaded(): void {
    if (!this.errorPage) return;
    this.errorPage = false;
    this.tap.documentReplaced(CaptureSession.now());
  }

  /** True when the capture ended, or the page is closed. Then nothing starts the capture again. */
  private isOver(): boolean {
    return this.state === "ended" || this.page.isClosed;
  }

  /** Stops the capture, if it did not stop since it last started to read. */
  private stop(cause: CaptureStop): void {
    if (this.state === "ended" || this.state === "stopped") return;
    this.state = "stopped";
    void this.tap.stop(CaptureSession.now(), cause);
  }

  /** The time of the clock of the app, in UTC, with milliseconds. */
  private static now(): string {
    return new Date().toISOString();
  }
}
