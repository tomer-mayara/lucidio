import { CleanUps } from "../clean-ups.ts";
import type { DevelopmentRunParts, RunCommand } from "./development-run.ts";
import type { LaunchServicesApp } from "./launch-services.ts";
import type { ProcessFacts, ProcessTable } from "./process-table.ts";

/** A process of the fake process table. */
interface FakeProcess {
  /** The PID of its parent. 1 after the end of the parent, as on macOS. */
  parent: number;
  /** The start time, as `ps` gives it. */
  readonly started: string;
  /** The program and its arguments. */
  readonly command: string;
}

/**
 * The processes of a fake computer, for the unit tests of the Mac tests. It
 * sends no signal: it writes each signal to the log, and a SIGKILL ends the
 * process in the table.
 */
export class FakeProcessTable implements ProcessTable {
  /** True when a read of the table fails, as `pgrep` can fail. */
  failReads = false;
  /** What happens after `children()` reads the table, and before the caller reads the facts of a child. */
  afterChildren = (): void => undefined;
  private readonly processes = new Map<number, FakeProcess>();

  constructor(private readonly log: string[]) {}

  /** A new process with the PID `pid`. */
  start(pid: number, process: FakeProcess): void {
    this.processes.set(pid, { ...process });
  }

  /** The end of the process `pid`. Its children get the parent 1. */
  end(pid: number): void {
    this.processes.delete(pid);
    for (const process of this.processes.values()) if (process.parent === pid) process.parent = 1;
  }

  children(pid: number): Promise<number[]> {
    if (this.failReads) return Promise.reject(new Error("The fake pgrep failed."));
    const children = [...this.processes].filter(([, process]) => process.parent === pid).map(([child]) => child);
    this.afterChildren();
    return Promise.resolve(children);
  }

  /** True while the process `pid` is in the table. */
  runs(pid: number): boolean {
    return this.processes.has(pid);
  }

  facts(pid: number): Promise<ProcessFacts | undefined> {
    const process = this.processes.get(pid);
    return Promise.resolve(process === undefined ? undefined : { ...process });
  }

  kill(pid: number): void {
    this.log.push(`SIGKILL to ${pid}`);
    this.end(pid);
  }
}

/** The fake command `bun run app`: the process 100 of the fake table. */
export class FakeCommand implements RunCommand {
  static readonly pid = 100;
  readonly pid = FakeCommand.pid;
  readonly report = "The fake command.";

  constructor(
    private readonly table: FakeProcessTable,
    private readonly log: string[],
    /** What the command does at SIGTERM. */
    private readonly atSigterm: () => void,
  ) {}

  get running(): boolean {
    return this.table.runs(this.pid);
  }

  terminate(): void {
    this.log.push("SIGTERM to the command");
    this.atSigterm();
  }

  kill(): Promise<void> {
    if (this.running) {
      this.log.push("SIGKILL to the command");
      this.table.end(this.pid);
    }
    return Promise.resolve();
  }

  exit(): Promise<string> {
    return Promise.resolve("exit code 0");
  }
}

/**
 * The parts of a development run on a fake computer, for the unit tests of
 * the Mac tests. The command is the process 100. It starts the app, the
 * process 200. By default, the command gives SIGTERM to the app, and ends
 * after the app. Each start, close and signal goes to `log`, in its order.
 */
export class FakeRunParts implements DevelopmentRunParts {
  /** The PID of the app of the fake command. */
  static readonly appPid = 200;
  /** The facts of the app of the fake command. */
  private static readonly app = { started: "Thu Dec 17 10:00:00 2026", command: "/repo/node_modules/.cache/lucidio-development/45.5.0/Electron.app/Contents/MacOS/Electron /repo" };

  readonly stopTimeout = 50;
  /** Each start, close and signal, in its order. */
  readonly log: string[] = [];
  readonly processes = new FakeProcessTable(this.log);
  /** The part that does not start, if any. */
  failing: "claude site" | "command" | undefined;
  /** What the command does at SIGTERM. */
  atSigterm = (): void => {
    this.processes.end(FakeRunParts.appPid);
    this.processes.end(FakeCommand.pid);
  };

  startSite(): Promise<{ url: URL; accountRequested(): Promise<void>; close(): Promise<void> }> {
    this.log.push("start the ChatGPT site");
    return Promise.resolve({
      url: new URL("http://127.0.0.1:1001/"),
      accountRequested: () => Promise.resolve(),
      close: () => this.note("close the ChatGPT site"),
    });
  }

  startClaudeSite(): Promise<{ url: URL; close(): Promise<void> }> {
    if (this.failing === "claude site") return Promise.reject(new Error("The fake Claude site did not start."));
    this.log.push("start the Claude site");
    return Promise.resolve({ url: new URL("http://127.0.0.1:1002/"), close: () => this.note("close the Claude site") });
  }

  makeDataFolder(): string {
    this.log.push("make the data folder");
    return "/fake/data-folder";
  }

  removeDataFolder(): void {
    this.log.push("remove the data folder");
  }

  startCommand(): RunCommand {
    if (this.failing === "command") throw new Error("The fake command did not start.");
    this.log.push("start the command");
    this.processes.start(FakeCommand.pid, { parent: 1, started: "Thu Dec 17 09:59:59 2026", command: "node dist/src/macos-release/development-app-main.js" });
    this.processes.start(FakeRunParts.appPid, { parent: FakeCommand.pid, ...FakeRunParts.app });
    return new FakeCommand(this.processes, this.log, () => this.atSigterm());
  }

  appOf(pid: number): Promise<LaunchServicesApp | undefined> {
    const app = pid === FakeRunParts.appPid && this.processes.runs(pid) ? { pid, name: "Lucidio", bundlePath: "/repo/node_modules/.cache/lucidio-development/45.5.0/Electron.app" } : undefined;
    return Promise.resolve(app);
  }

  private note(line: string): Promise<void> {
    this.log.push(line);
    return Promise.resolve();
  }
}

/** The `after` hooks of a fake test. `end()` runs them, as the end of a test does. */
export class FakeAfterHooks {
  private readonly hooks = new CleanUps();

  after(hook: () => unknown): void {
    this.hooks.add(hook);
  }

  /** Runs each hook, the last first, also after a failed hook. Rejects with the first error. */
  end(): Promise<void> {
    return this.hooks.close();
  }
}
