import { once } from "node:events";
import { glob } from "node:fs/promises";
import { join } from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { app, BrowserWindow } from "electron";

/**
 * Runs the `*.electron-test.js` files under its own folder with node:test, in
 * the main process of Electron. Node and Bun cannot run these tests.
 */
class ElectronTestRunner {
  private static readonly pattern = "**/*.electron-test.js";
  /** A test that runs longer fails, so that a test that hangs cannot stop CI. */
  private static readonly testTimeout = 60_000;

  constructor(private readonly folder: string) {}

  /** Runs the tests and gives the exit code: 0 when all tests pass. */
  async run(): Promise<number> {
    const files = await this.testFiles();
    if (files.length === 0) {
      console.error(`No file in ${this.folder} matches ${ElectronTestRunner.pattern}.`);
      return 1;
    }
    await ElectronTestRunner.waitForFirstFrame();
    return new Promise((resolve) => {
      let success = false;
      let finishing = false;
      const stream = run({ files, isolation: "none", timeout: ElectronTestRunner.testTimeout });
      // With isolation "none", node:test ends the run on the process event
      // "beforeExit". The main process of Electron does not emit it. A test
      // starts only after node:test has loaded all files, so when the first
      // test is complete, node:test knows all tests. Then the event makes the
      // run end when the last test is complete.
      stream.on("test:complete", () => {
        if (finishing) return;
        finishing = true;
        process.emit("beforeExit", 0);
      });
      stream.on("test:summary", (summary) => {
        if (summary.file === undefined) success = summary.success;
      });
      const reporter = stream.compose(spec());
      reporter.pipe(process.stdout);
      reporter.on("end", () => resolve(success ? 0 : 1));
    });
  }

  /**
   * Waits until a hidden page draws its first frame. Electron draws frames
   * only when its GPU process runs. On a new Linux machine of CI, the GPU
   * process can start many seconds after Electron. Until then, a page does not
   * focus its `autofocus` control, and on Linux a new window does not put its
   * menu bar in place. Thus a test that starts in that time can time out, or
   * click a point that moves later. This wait takes that time before the first
   * test.
   */
  private static async waitForFirstFrame(): Promise<void> {
    // A partition with no "persist:" keeps this page in memory and out of the default session.
    const window = new BrowserWindow({ show: false, webPreferences: { partition: "electron-test-runner" } });
    try {
      // A hidden window sends "ready-to-show" after its first frame.
      const drawn = once(window, "ready-to-show", { signal: AbortSignal.timeout(ElectronTestRunner.testTimeout) });
      await Promise.all([window.loadURL("data:text/html,<p>First frame</p>"), drawn]);
    } catch (error) {
      throw new Error(`A hidden page drew no frame in ${ElectronTestRunner.testTimeout} ms.`, { cause: error });
    } finally {
      // A test can count the windows of the app. Thus this window must be gone first.
      const closed = once(window, "closed");
      window.destroy();
      await closed;
    }
  }

  private async testFiles(): Promise<string[]> {
    const files: string[] = [];
    for await (const file of glob(ElectronTestRunner.pattern, { cwd: this.folder })) {
      files.push(join(this.folder, file));
    }
    return files.sort();
  }
}

// Hide the macOS Dock icon so Electron does not bounce or take focus during tests.
app.dock?.hide();
// The tests close their windows. The runner ends the app, not the last window.
app.on("window-all-closed", () => {});
app
  .whenReady()
  .then(() => new ElectronTestRunner(import.meta.dirname).run())
  .then(
    (exitCode) => app.exit(exitCode),
    (error: unknown) => {
      console.error(error);
      app.exit(1);
    },
  );
