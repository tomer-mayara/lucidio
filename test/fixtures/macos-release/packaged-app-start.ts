import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { LocalPort } from "./local-port.ts";

/** How one start of the packaged app ended. */
export interface AppStartEnd {
  /** The exit code, or null when a signal stopped the app. */
  readonly exitCode: number | null;
  /** The signal that stopped the app, or null. */
  readonly signal: string | null;
  /** The error output of the app. */
  readonly errorOutput: string;
  /** The result of each try to connect to the port while the app ran. */
  readonly triesWhileRunning: readonly string[];
  /** The result of the try to connect to the port right after the end of the app. */
  readonly tryAfterEnd?: string;
}

/**
 * Starts the executable of the packaged app directly, with no Playwright, for
 * the scenarios with the tag `@macos-app` (rule 24 of the macOS plan).
 * Playwright adds `--inspect=0 --remote-debugging-port=0` to each start. The
 * app gets only the arguments and the environment of the scenario.
 */
export class PackagedAppStart {
  /** The longest time that the app can run, in ms. Then the class stops it. Rule 4 stops it much sooner. */
  private static readonly timeout = 20_000;
  /** The time between two tries to connect to the port, in ms. */
  private static readonly tryInterval = 50;

  constructor(
    /** The path of `Lucidio.app`. */
    private readonly app: string,
  ) {}

  /**
   * Starts the app with `args` and `env`, and waits for its end. When `port`
   * is given, it tries to connect to the port each 50 ms while the app runs,
   * and one time right after its end.
   */
  async run(args: readonly string[], env: NodeJS.ProcessEnv, port?: LocalPort): Promise<AppStartEnd> {
    const child = spawn(join(this.app, "Contents", "MacOS", "Lucidio"), args, { env, stdio: ["ignore", "ignore", "pipe"] });
    const errorOutput: Buffer[] = [];
    child.stderr.on("data", (chunk: Buffer) => errorOutput.push(chunk));
    let running = true;
    child.once("exit", () => {
      running = false;
    });
    const triesWhileRunning: string[] = [];
    const tries = (async () => {
      while (port !== undefined && running) {
        const result = await port.tryToConnect();
        if (running) triesWhileRunning.push(result);
        await delay(PackagedAppStart.tryInterval);
      }
    })();
    const timer = setTimeout(() => child.kill("SIGKILL"), PackagedAppStart.timeout);
    try {
      const [exitCode, signal] = (await once(child, "close")) as [number | null, string | null];
      await tries;
      return { exitCode, signal, errorOutput: Buffer.concat(errorOutput).toString("utf8"), triesWhileRunning, tryAfterEnd: await port?.tryToConnect() };
    } finally {
      // When the app did not start, there is no "exit" event. This stops the tries.
      running = false;
      clearTimeout(timer);
    }
  }
}
