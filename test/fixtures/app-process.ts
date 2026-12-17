import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { ProductSettings, type ProductAddresses } from "./product-settings.ts";
import { RepositoryFolder } from "./repository-folder.ts";

/**
 * The built Lucidio app in a process of its own, as the employee starts it,
 * with no Playwright. Thus a test can see how the process ends, also when it
 * ends before Playwright can connect. With `start()`, use it in an Electron
 * test: the process runs the Electron of the test, with the app of the
 * repository. With `startWithCommand()`, use it in a test in Node or Bun: the
 * process runs the entry point of `bun run app` (rule 25 of the macOS plan).
 *
 * The app gets the development settings of the test, and no other `LUCIDIO_`
 * variable of the person who runs the tests: only ChatGPT, the address of
 * the test site of each AI product, the data folder, a window in the background, and the policy file
 * `policy.json` in the data folder. Thus a real policy file on the Mac of a
 * developer changes no test. The class keeps each line of the error output of
 * the app, with no line about the D-Bus of Linux: the console errors of the
 * app go there.
 */
export class AppProcess {
  /** The longest wait for the end of the app, in ms. */
  private static readonly exitTimeout = 30_000;

  /** Each line of the error output of the app, in the order that they came. */
  readonly errorLines: string[] = [];
  /** `exit code <n>`, or `signal <name>`. Undefined while the app runs. */
  private end: string | undefined;
  /** Resolves when the process has ended. */
  private readonly exited: Promise<void>;
  /** Resolves when the process has ended, and the test has each line of its error output. */
  private readonly outputEnded: Promise<void>;

  private constructor(private readonly child: ChildProcess) {
    this.exited = once(child, "exit").then(([code, signal]: unknown[]) => {
      this.end = code === null ? `signal ${String(signal)}` : `exit code ${String(code)}`;
    });
    const { stderr } = child;
    if (stderr === null) throw new Error("The app has no error output.");
    createInterface({ input: stderr }).on("line", (line) => {
      if (line.trim() !== "" && !line.includes("dbus")) this.errorLines.push(line.trim());
    });
    this.outputEnded = Promise.all([this.exited, once(stderr, "close")]).then(() => undefined);
  }

  /**
   * Starts the app with ChatGPT, and the data folder `dataFolder`. The app
   * gets the address of the test site of each AI product in `addresses`, also
   * of a product that it does not offer. Thus no test opens a real AI
   * product. The development settings in `settings` come last, so a test
   * can add a setting, or give another value to a setting of the class.
   */
  static start(addresses: ProductAddresses, dataFolder: string, settings: Readonly<Record<string, string>> = {}): AppProcess {
    return AppProcess.run(RepositoryFolder.path(), addresses, dataFolder, settings);
  }

  /**
   * Starts the app as `bun run app` does after the build (rule 25 of the
   * macOS plan). The runtime of the test runs the entry point
   * `development-app-main.js`, and the entry point starts the app in a child
   * process. Thus the process of the class is the process of the entry point.
   * It ends with the exit code of the app. The app gets the settings of
   * `start()`, and writes its error output to the error output of the entry
   * point.
   */
  static startWithCommand(addresses: ProductAddresses, dataFolder: string): AppProcess {
    return AppProcess.run(RepositoryFolder.path("dist", "src", "macos-release", "development-app-main.js"), addresses, dataFolder, {});
  }

  /** Runs `path` with the runtime of the test, with the settings of `start()`. */
  private static run(path: string, addresses: ProductAddresses, dataFolder: string, settings: Readonly<Record<string, string>>): AppProcess {
    const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith("LUCIDIO_"));
    const child = spawn(process.execPath, [path], {
      env: {
        ...Object.fromEntries(inherited),
        ...ProductSettings.of(addresses, ["chatgpt-webapp"]),
        LUCIDIO_DATA_DIR: dataFolder,
        LUCIDIO_WINDOW: "background",
        LUCIDIO_POLICY_FILE: join(dataFolder, "policy.json"),
        ...settings,
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    return new AppProcess(child);
  }

  /** True while the process of the app runs. */
  get running(): boolean {
    return this.end === undefined;
  }

  /** The process ID. Undefined when the process did not start. */
  get pid(): number | undefined {
    return this.child.pid;
  }

  /** How the app ended, and its error output, for the message of a failed test. */
  get report(): string {
    return `The app: ${this.end ?? "runs"}. Error output: [${this.errorLines.join(" | ")}]`;
  }

  /**
   * Waits for the end of the app, and of its error output. Resolves with
   * `exit code <n>`, or `signal <name>`. Rejects when the app still runs after
   * 30 seconds. The wait does not keep the process of the test open: in a
   * test in Node, the process of the test file ends when its tests end.
   */
  async exit(): Promise<string> {
    const result = await Promise.race([this.outputEnded, delay(AppProcess.exitTimeout, "timeout", { ref: false })]);
    if (result === "timeout") throw new Error(`The app did not end in ${AppProcess.exitTimeout} ms. ${this.report}`);
    return this.end ?? "";
  }

  /** Sends SIGTERM, as the system does when it stops a program. Does not wait for the end of the process. */
  terminate(): void {
    this.child.kill("SIGTERM");
  }

  /** Kills the app with SIGKILL, as a crash does, and waits for the end of its process. Does nothing when the app has ended. */
  async kill(): Promise<void> {
    if (!this.running) return;
    this.child.kill("SIGKILL");
    await this.exited;
  }
}
