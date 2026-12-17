/** The part of the Electron app that the shutdown uses. */
export interface ShutdownApp {
  on(event: "before-quit", listener: () => void): unknown;
  releaseSingleInstanceLock(): void;
  relaunch(options: { args: string[] }): void;
  exit(code: number): void;
}

/** The capture of the app, as the start of a new version ends it. `AppCapture` is one. */
interface EndingCapture {
  /** Ends the capture of each page, and then closes the event log or the traffic file. Never rejects. */
  quit(): Promise<void>;
}

/**
 * The shutdown of the app (ticket ER15): one flag for the app. The first
 * `before-quit` sets it, and so does the start of a new version. After that,
 * no command opens or changes a page, and the windows go out of view, also
 * while the quit waits until the capture of each page writes its last
 * lines.
 */
export class AppShutdown {
  private started = false;
  /** The listeners that wait for the start. */
  private readonly listeners: (() => void)[] = [];

  private constructor(private readonly app: ShutdownApp) {}

  /** Starts the shutdown at the first `before-quit` of `app`. */
  static watch(app: ShutdownApp): AppShutdown {
    const shutdown = new AppShutdown(app);
    app.on("before-quit", () => shutdown.start());
    return shutdown;
  }

  /** True after the start of the shutdown. */
  get hasStarted(): boolean {
    return this.started;
  }

  /** Calls `listener` one time, at the start of the shutdown, or at once when the shutdown started. */
  onStart(listener: () => void): void {
    if (this.started) listener();
    else this.listeners.push(listener);
  }

  /**
   * Starts the new version that IT installed (macOS plan, rule 8). The steps
   * go in this order:
   *
   * 1. The shutdown starts: the windows go out of view, and no command opens
   *    or changes a page (ticket ER15).
   * 2. The capture stops, as at quit: the capture of each page ends, then the
   *    policy file source and the sender stop, and then the event log closes.
   *    `app.exit()` sends no `before-quit`, so `holdQuit()` does not do this
   *    step. With no capture (off in development, or a capture that could not
   *    open), this step does nothing.
   * 3. The app releases the single-instance lock, so that the new version gets
   *    it.
   * 4. Electron starts the new version when this process ends, with no
   *    argument (rule 4).
   * 5. This process ends at once. The page closes with no `beforeunload`
   *    prompt.
   */
  async startNewVersion(capture: EndingCapture | undefined): Promise<void> {
    await this.endWithLock(capture);
    this.app.relaunch({ args: [] });
    this.app.exit(0);
  }

  /**
   * Stops the app after its first window could not open (ticket ER16): the
   * app has no window. The steps are steps 1 to 3 of the start of a new
   * version: the shutdown starts, the capture stops as at quit, and the app
   * releases the single-instance lock. Then this process ends at once with
   * code 1, and no new version starts.
   */
  async stopFailedStart(capture: EndingCapture | undefined): Promise<void> {
    await this.endWithLock(capture);
    this.app.exit(1);
  }

  /** The steps that the end of this process needs first: the shutdown starts, the capture stops, and the lock is free. */
  private async endWithLock(capture: EndingCapture | undefined): Promise<void> {
    this.start();
    await capture?.quit();
    this.app.releaseSingleInstanceLock();
  }

  /** Sets the flag. Only the first call calls the listeners. */
  private start(): void {
    if (this.started) return;
    this.started = true;
    for (const listener of this.listeners.splice(0)) listener();
  }
}
