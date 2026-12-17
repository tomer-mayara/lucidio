import type { TestContext } from "node:test";
import type { CaptureStop, NetworkEvent, NetworkReader, ReadBodies } from "../../src/lucidio-app/capture/network-event.ts";
import { NetworkTap } from "../../src/lucidio-app/shell/network-tap.ts";
import { TappedPageHarness, type TappedPageOptions } from "./tapped-page-harness.ts";
import type { TestSite } from "./test-site/test-site.ts";

/** What the reader of a tapped page reads, and how the browser acts: see `TappedPageOptions`. */
export interface NetworkTapOptions extends TappedPageOptions {
  /**
   * A reader of the app, for example a `ClaudeReader`, that also reads the
   * traffic of the page (ticket ER22). The tap reads each request that this
   * reader or the recording reader names. This reader names the bodies first.
   * Each event goes to the recording reader, and then to this reader.
   */
  readonly appReader?: NetworkReader;
}

/** The recording reader of a tapped page and a reader of the app, as one reader for the tap: see `NetworkTapOptions.appReader`. */
class ReaderPair implements NetworkReader {
  constructor(
    private readonly recording: NetworkReader,
    private readonly app: NetworkReader,
  ) {}

  reads(method: string, url: string): ReadBodies | undefined {
    return this.app.reads(method, url) ?? this.recording.reads(method, url);
  }

  readsSocket(url: string): boolean {
    return this.app.readsSocket(url) || this.recording.readsSocket(url);
  }

  receive(event: NetworkEvent): void {
    this.recording.receive(event);
    this.app.receive(event);
  }

  captureStopped(time: string, cause: CaptureStop): void {
    this.recording.captureStopped(time, cause);
    this.app.captureStopped(time, cause);
  }
}

/** A NetworkTap on a page that shows the test site: see `TappedPageHarness`. */
export class NetworkTapHarness extends TappedPageHarness {
  private readonly tap: NetworkTap;
  /** The result of each attach of the tap: true when the Network domain is on. */
  readonly attached: boolean[] = [];

  private constructor(site: TestSite, options: NetworkTapOptions) {
    super(site, options);
    const reader = options.appReader === undefined ? this.reader : new ReaderPair(this.reader, options.appReader);
    this.tap = new NetworkTap(this.probe.debugger, reader, (error) => this.errors.push(error), options.timeLimit);
  }

  /** Opens the start page. `ProductView.load()` attaches the tap on a blank page, as in the app. */
  static async open(t: TestContext, options: NetworkTapOptions = {}): Promise<NetworkTapHarness> {
    const harness = new NetworkTapHarness(await TappedPageHarness.startSite(), options);
    await harness.loadStartPage(t, options);
    return harness;
  }

  /** Stops the capture of the tap at `time`. Resolves when the reader has the stop. */
  stop(time: string, cause: CaptureStop): Promise<void> {
    return this.tap.stop(time, cause);
  }

  protected async startCapture(): Promise<void> {
    this.attached.push(await this.tap.attach());
  }
}
