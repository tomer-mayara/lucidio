import { CleanUps } from "../clean-ups.ts";
import type { DevelopmentRunParts, RunCommand } from "./development-run.ts";
import type { LaunchServicesApp } from "./launch-services.ts";

/** A process of the fake process table. */
interface FakeProcess {
  /** The name of the process in the log, for example "the app". */
  readonly name: string;
  /** The PID of its parent. 1 after the end of the parent, as on macOS. */
  parent: number;
  /** The ID of its process group. */
  readonly group: number;
}

/** Does nothing: the default of each hook of the fakes. */
const nothing = (): void => undefined;

/**
 * The processes of a fake computer, for the unit tests of the Mac tests. It
 * sends no signal: it writes each signal to the log, and a SIGKILL ends the
 * processes in the table.
 */
export class FakeProcessTable {
  /** True when a read of the table fails, as `pgrep` can fail. */
  failReads = false;
  /** True when the SIGKILL to a group fails. */
  failGroupSignal = false;
  /** What happens after a read of the table, and before the caller uses what it read. */
  afterScan = nothing;
  /** What happens once, right before the next SIGKILL. */
  beforeKill = nothing;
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

  /** True while the process `pid` is in the table. */
  runs(pid: number): boolean {
    return this.processes.has(pid);
  }

  /** The name of the process `pid`. Undefined when no process has this PID. */
  nameOf(pid: number): string | undefined {
    return this.processes.get(pid)?.name;
  }

  /** The PID of each child of the process `parent` in the group `group`, as `pgrep -g <group> -P <parent>` gives it. */
  children(parent: number, group: number): Promise<number[]> {
    if (this.failReads) return Promise.reject(new Error("The fake pgrep failed."));
    const children = [...this.processes].filter(([, process]) => process.parent === parent && process.group === group).map(([pid]) => pid);
    this.afterScan();
    return Promise.resolve(children);
  }

  /** SIGKILL to each process of the group `group`, in one step, as `kill(-group)` does. */
  killGroup(group: number): void {
    if (this.failGroupSignal) throw new Error("The fake SIGKILL to the group failed.");
    const before = this.beforeKill;
    this.beforeKill = nothing;
    before();
    const members = [...this.processes].filter(([, process]) => process.group === group);
    this.log.push(`SIGKILL to the group: ${members.map(([, process]) => process.name).join(", ")}`);
    for (const [pid] of members) this.end(pid);
  }

  /** Writes the SIGTERM to the process `pid` to the log. */
  terminate(pid: number): void {
    this.log.push(`SIGTERM to ${this.nameOf(pid) ?? String(pid)}`);
  }
}

/**
 * The fake command `bun run app` in a process group that the test holds: the
 * holder is the process 90, and the ID of its group. The command is the
 * process 100, a child of the holder.
 */
export class FakeCommand implements RunCommand {
  /** The PID of the holder, and the ID of its group. */
  static readonly holderPid = 90;
  static readonly pid = 100;
  readonly report = "The fake command.";

  constructor(
    private readonly table: FakeProcessTable,
    /** What the command does at SIGTERM. */
    private readonly atSigterm: () => void,
  ) {}

  get running(): boolean {
    return this.table.runs(FakeCommand.pid) && this.table.runs(FakeCommand.holderPid);
  }

  children(): Promise<number[]> {
    return this.table.children(FakeCommand.pid, FakeCommand.holderPid);
  }

  terminate(): void {
    this.table.terminate(FakeCommand.pid);
    this.atSigterm();
  }

  exit(): Promise<string> {
    return Promise.resolve("exit code 0");
  }

  stopGroup(): Promise<void> {
    if (!this.table.runs(FakeCommand.holderPid)) return Promise.reject(new Error("The fake holder ended before the clean-up."));
    try {
      this.table.killGroup(FakeCommand.holderPid);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

/**
 * The parts of a development run on a fake computer, for the unit tests of
 * the Mac tests. The command is the process 100, in the group of its holder,
 * the process 90. The command starts the app, the process 200, in the same
 * group. By default, the command gives SIGTERM to the app, and ends after
 * the app. Each start, close and signal goes to `log`, in its order.
 */
export class FakeRunParts implements DevelopmentRunParts {
  /** The PID of the app of the fake command. */
  static readonly appPid = 200;
  /** The PID of a second child of the fake command. */
  static readonly secondChildPid = 201;

  readonly stopTimeout = 50;
  /** Each start, close and signal, in its order. */
  readonly log: string[] = [];
  readonly processes = new FakeProcessTable(this.log);
  /** The part that does not start, if any. */
  failing: "claude site" | "command" | undefined;
  /** True when the command does not start the app at its start. Then `startApp()` starts it. */
  appStartsLater = false;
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
    this.processes.start(FakeCommand.holderPid, { name: "the holder", parent: 50, group: FakeCommand.holderPid });
    this.processes.start(FakeCommand.pid, { name: "the command", parent: FakeCommand.holderPid, group: FakeCommand.holderPid });
    if (!this.appStartsLater) this.startApp();
    return new FakeCommand(this.processes, () => this.atSigterm());
  }

  /** The command starts the app, in its group. */
  startApp(): void {
    this.processes.start(FakeRunParts.appPid, { name: "the app", parent: FakeCommand.pid, group: FakeCommand.holderPid });
  }

  /** The command starts a second child, in its group. */
  startSecondChild(): void {
    this.processes.start(FakeRunParts.secondChildPid, { name: "a second child of the command", parent: FakeCommand.pid, group: FakeCommand.holderPid });
  }

  appOf(pid: number): Promise<LaunchServicesApp | undefined> {
    const app = this.processes.nameOf(pid) === "the app" ? { pid, name: "Lucidio", bundlePath: "/repo/node_modules/.cache/lucidio-development/45.5.0/Electron.app" } : undefined;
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
