import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { AppProcess } from "../app-process.ts";
import { ClaudeTestSite } from "../claude-test-site/claude-test-site.ts";
import { Poll } from "../poll.ts";
import { TestSite } from "../test-site/test-site.ts";
import { LaunchServices, type LaunchServicesApp } from "./launch-services.ts";

/**
 * A start of `bun run app` after the build, for the test of rule 25 of the
 * macOS plan. The runtime of the test runs the entry point of `bun run app`
 * (`AppProcess.startWithCommand`), and the entry point starts the app in a
 * child process. The app gets the test sites, a new data folder and the
 * window in the background. At the end of the test, the command and the app
 * stop first, then the test sites, and then the data folder goes.
 */
export class DevelopmentRun {
  /** The longest wait for a state of the app, in ms. */
  private static readonly timeout = 30_000;
  /** The longest wait for the end of the command after SIGTERM at the end of the test, in ms. Then the command and the app get SIGKILL. */
  private static readonly stopTimeout = 10_000;

  /** The app that `app()` found. */
  private found: LaunchServicesApp | undefined;

  private constructor(
    /** The test site of ChatGPT. */
    readonly site: TestSite,
    /** The test site of Claude. The app does not offer Claude, but it gets this address in the place of the real Claude. */
    private readonly claude: ClaudeTestSite,
    /** The new data folder of the app. */
    readonly dataFolder: string,
    /** The process of the command: the entry point of `bun run app`. */
    readonly command: AppProcess,
  ) {}

  /** Starts the test sites, makes a new data folder, and starts `bun run app` with them. */
  static async start(t: TestContext): Promise<DevelopmentRun> {
    const [site, claude] = await Promise.all([TestSite.start(), ClaudeTestSite.start()]);
    const dataFolder = mkdtempSync(join(tmpdir(), "lucidio-name-test-"));
    const run = new DevelopmentRun(site, claude, dataFolder, AppProcess.startWithCommand({ "chatgpt-webapp": site.url, "claude-webapp": claude.url }, dataFolder));
    t.after(() => run.close());
    return run;
  }

  /**
   * Resolves with the first value of `find` that is not undefined. Rejects
   * when the command ends first, and after 30 seconds. `what` names the
   * value in the message.
   */
  waitFor<T>(what: string, find: () => T | undefined | Promise<T | undefined>): Promise<T> {
    return Poll.until(
      what,
      async () => {
        const found = await find();
        if (found === undefined && !this.command.running) throw new Error(`bun run app ended, and there is no ${what}. ${this.command.report}`);
        return found;
      },
      DevelopmentRun.timeout,
    );
  }

  /** Waits until LaunchServices knows the app: a child process of the command. Resolves with what LaunchServices gives for it. */
  async app(): Promise<LaunchServicesApp> {
    const { pid } = this.command;
    if (pid === undefined) throw new Error(`bun run app did not start. ${this.command.report}`);
    this.found = await this.waitFor("app of bun run app in LaunchServices", async () => {
      for (const child of await LaunchServices.children(pid)) {
        const app = await LaunchServices.app(child);
        if (app !== undefined) return app;
      }
      return undefined;
    });
    return this.found;
  }

  /** At the end of the test, also after a failed step: stops the command and the app, then the test sites, and then deletes the data folder. */
  private async close(): Promise<void> {
    try {
      await this.stop();
      await Promise.all([this.site.close(), this.claude.close()]);
    } finally {
      // The child processes of Chromium can write to the data folder for a short time after the app ends.
      rmSync(this.dataFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }

  /**
   * The command gets SIGTERM, and gives it to the app. When the command still
   * runs after 10 seconds, the command and its child processes get SIGKILL.
   * An app that still runs after the end of the command, for example after a
   * command that did not give the signal, also gets SIGKILL. It is the app of
   * `app()` only when LaunchServices still gives the same bundle for its PID.
   */
  private async stop(): Promise<void> {
    const { command } = this;
    const { pid } = command;
    if (command.running && pid !== undefined) {
      const children = await LaunchServices.children(pid);
      command.terminate();
      const ended = await Poll.until("end of bun run app", () => (command.running ? undefined : true), DevelopmentRun.stopTimeout).catch(() => false);
      if (!ended) {
        await command.kill();
        for (const child of children) if (LaunchServices.runs(child)) process.kill(child, "SIGKILL");
      }
    }
    const app = this.found;
    if (app !== undefined && LaunchServices.runs(app.pid) && (await LaunchServices.app(app.pid))?.bundlePath === app.bundlePath) process.kill(app.pid, "SIGKILL");
  }
}
