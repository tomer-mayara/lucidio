import type { AppQuit } from "../../src/lucidio-app/shell/app-capture.ts";
import { Poll } from "./poll.ts";

/** The event that a listener of `before-quit` gets. */
type QuitEvent = Parameters<Parameters<AppQuit["on"]>[1]>[0];

/**
 * The Electron app of a test, at quit. The real app cannot quit in a test,
 * because the tests run in its main process. `quit()` gives `before-quit` to
 * each listener, as Electron does. The app ends when no listener holds the
 * quit.
 */
export class FakeApp implements AppQuit {
  /** The number of quits that a listener held. */
  held = 0;
  /** The number of quits that went through. */
  ends = 0;
  private readonly listeners: ((event: QuitEvent) => void)[] = [];

  /** True when a quit went through. */
  get ended(): boolean {
    return this.ends > 0;
  }

  on(_event: "before-quit", listener: (event: QuitEvent) => void): this {
    this.listeners.push(listener);
    return this;
  }

  quit(): void {
    let held = false;
    for (const listener of this.listeners) {
      listener({
        preventDefault: () => {
          held = true;
        },
      });
    }
    if (held) this.held += 1;
    else this.ends += 1;
  }

  /** Waits until a quit went through. */
  async waitForEnd(): Promise<void> {
    await Poll.until("end of the app", () => (this.ended ? true : undefined));
  }
}
