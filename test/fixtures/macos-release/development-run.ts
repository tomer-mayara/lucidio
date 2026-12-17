import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { AppProcess } from "../app-process.ts";
import { CleanUps } from "../clean-ups.ts";
import { ClaudeTestSite } from "../claude-test-site/claude-test-site.ts";
import { Poll } from "../poll.ts";
import type { ProductAddresses } from "../product-settings.ts";
import { RepositoryFolder } from "../repository-folder.ts";
import { TestSite } from "../test-site/test-site.ts";
import { GroupHolder } from "./group-holder.ts";
import { LaunchServices, type LaunchServicesApp } from "./launch-services.ts";

/** The test site of ChatGPT, as a development run uses it. */
type RunSite = Pick<TestSite, "url" | "accountRequested" | "close">;
/** The test site of Claude, as a development run uses it. The app does not offer Claude, but it gets this address in the place of the real Claude. */
type RunClaudeSite = Pick<ClaudeTestSite, "url" | "close">;
/** The command `bun run app` in a process group that the test holds, as a development run uses it. */
export type RunCommand = Pick<GroupHolder, "running" | "report" | "children" | "terminate" | "exit" | "stopGroup">;

/**
 * What a development run starts, makes and reads. The Mac test uses the
 * parts of this computer. A unit test gives fakes.
 */
export interface DevelopmentRunParts {
  /** The longest wait for the end of the command after SIGTERM at the end of the test, in ms. Then the group of the command gets SIGKILL. */
  readonly stopTimeout: number;
  startSite(): Promise<RunSite>;
  startClaudeSite(): Promise<RunClaudeSite>;
  /** Makes a new data folder, and gives its path. */
  makeDataFolder(): string;
  removeDataFolder(path: string): void;
  /** Starts the command `bun run app` with the test sites and the data folder, in a process group that the test holds until `stopGroup()`. */
  startCommand(addresses: ProductAddresses, dataFolder: string): RunCommand;
  /** What LaunchServices knows about the app of the process `pid`. */
  appOf(pid: number): Promise<LaunchServicesApp | undefined>;
}

/** The parts of this computer: the test sites, a data folder in the temporary folder, the command of `bun run app` and LaunchServices. */
class SystemRunParts implements DevelopmentRunParts {
  readonly stopTimeout = 10_000;

  startSite(): Promise<RunSite> {
    return TestSite.start();
  }

  startClaudeSite(): Promise<RunClaudeSite> {
    return ClaudeTestSite.start();
  }

  makeDataFolder(): string {
    return mkdtempSync(join(tmpdir(), "lucidio-name-test-"));
  }

  removeDataFolder(path: string): void {
    // The child processes of Chromium can write to the data folder for a short time after the app ends.
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  /** The runtime of the test runs the entry point of `bun run app` from dist/, with the settings of `AppProcess`. */
  startCommand(addresses: ProductAddresses, dataFolder: string): RunCommand {
    return GroupHolder.start(process.execPath, [RepositoryFolder.path("dist", "src", "macos-release", "development-app-main.js")], AppProcess.environment(addresses, dataFolder));
  }

  appOf(pid: number): Promise<LaunchServicesApp | undefined> {
    return LaunchServices.app(pid);
  }
}

/**
 * A start of `bun run app` after the build, for the test of rule 25 of the
 * macOS plan. The runtime of the test runs the entry point of `bun run app`,
 * and the entry point starts the app in a child process. The app gets the
 * test sites, a new data folder and the window in the background. At the end
 * of the test, the command and the app stop first, then the test sites, and
 * then the data folder goes.
 *
 * The command starts in a process group that the test holds until the end of
 * the clean-up (`GroupHolder`). The app and its helpers are in the group from
 * their start, because the command starts the app as a child process, not
 * through LaunchServices. Thus the clean-up stops them with one SIGKILL to
 * the group, also when the command ended first, and when the test did not
 * find the app. The clean-up reads no process ID, and it sends no signal to
 * a process ID.
 */
export class DevelopmentRun {
  /** The longest wait for a state of the app, in ms. */
  private static readonly timeout = 30_000;

  private constructor(
    /** The test site of ChatGPT. */
    readonly site: RunSite,
    /** The new data folder of the app. */
    readonly dataFolder: string,
    /** The command: the entry point of `bun run app`, in a process group that the test holds. */
    readonly command: RunCommand,
    private readonly parts: DevelopmentRunParts,
  ) {}

  /**
   * Makes a new data folder, starts the test sites, and starts `bun run app`
   * with them. At the end of the test, also after a failed step or a failed
   * start, it stops and deletes only what it started and made: the command
   * and the app first, then the process group, then the test sites, and then
   * the data folder. It adds the clean-up of each thing when it makes the
   * thing.
   */
  static async start(t: Pick<TestContext, "after">, parts: DevelopmentRunParts = new SystemRunParts()): Promise<DevelopmentRun> {
    const cleanUps = new CleanUps();
    t.after(() => cleanUps.close());
    const dataFolder = parts.makeDataFolder();
    cleanUps.add(() => parts.removeDataFolder(dataFolder));
    const site = await parts.startSite();
    cleanUps.add(() => site.close());
    const claude = await parts.startClaudeSite();
    cleanUps.add(() => claude.close());
    const command = parts.startCommand({ "chatgpt-webapp": site.url, "claude-webapp": claude.url }, dataFolder);
    cleanUps.add(() => command.stopGroup());
    const run = new DevelopmentRun(site, dataFolder, command, parts);
    cleanUps.add(() => run.endCommand());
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

  /** Waits until LaunchServices knows the app: a child process of the command in its process group. Resolves with what LaunchServices gives for it. */
  app(): Promise<LaunchServicesApp> {
    return this.waitFor("app of bun run app in LaunchServices", async () => {
      for (const child of await this.command.children()) {
        const app = await this.parts.appOf(child);
        if (app !== undefined) return app;
      }
      return undefined;
    });
  }

  /**
   * The command gets SIGTERM, and gives it to the app. The run waits up to 10
   * seconds for the end of the command. Then the clean-up step of the group
   * sends SIGKILL to each process of the group that still runs: the command
   * after the wait, and for example an app that did not get the signal from
   * the command.
   */
  private async endCommand(): Promise<void> {
    const { command, parts } = this;
    if (!command.running) return;
    command.terminate();
    await Poll.until("end of bun run app", () => (command.running ? undefined : true), parts.stopTimeout).catch(() => undefined);
  }
}
