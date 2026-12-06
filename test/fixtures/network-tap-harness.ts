import type { TestContext } from "node:test";
import type { CaptureStop } from "../../src/lucidio-app/capture/network-event.ts";
import { NetworkTap } from "../../src/lucidio-app/shell/network-tap.ts";
import { TappedPageHarness, type TappedPageOptions } from "./tapped-page-harness.ts";
import type { TestSite } from "./test-site/test-site.ts";

/** A NetworkTap on a VendorWindow that shows the test site: see `TappedPageHarness`. */
export class NetworkTapHarness extends TappedPageHarness {
  private readonly tap: NetworkTap;
  /** The result of each attach of the tap: true when the Network domain is on. */
  readonly attached: boolean[] = [];

  private constructor(site: TestSite, options: TappedPageOptions) {
    super(site, options);
    this.tap = new NetworkTap(this.probe.debugger, this.reader, (error) => this.errors.push(error), options.timeLimit);
  }

  /** Opens the start page. `VendorWindow.load()` attaches the tap on a blank page, as in the app. */
  static async open(t: TestContext, options: TappedPageOptions = {}): Promise<NetworkTapHarness> {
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
