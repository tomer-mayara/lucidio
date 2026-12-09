import type { Commands } from "../../../src/macos-release/command-runner.ts";
import type { CheckConsole } from "../otel-collector/check-report.ts";
import type { AppProcess, AppProcesses } from "./app-processes.ts";
import { InstallCheckPaths } from "./install-check-paths.ts";

/** What `ProcessWatch` uses. */
export interface ProcessWatchParts {
  readonly processes: AppProcesses;
  readonly commands: Commands;
  readonly console: CheckConsole;
  readonly now: () => Date;
  /** Waits `ms`, or less when the signal aborts. */
  readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Ctrl+C aborts it. */
  readonly signal: AbortSignal;
  /** The time of the watch, in seconds. */
  readonly seconds: number;
}

/**
 * The command `watch` of the install check (work item 5 of the macOS plan).
 * Each second, it reads the processes of Lucidio and the version of the app
 * on the disk. It writes the first state, and then each change, with the
 * time. Thus the steps can see what the installer did to the app that runs
 * (`must-close`), and when the app started the new version (rule 8).
 */
export class ProcessWatch {
  private static readonly intervalMs = 1000;

  constructor(private readonly parts: ProcessWatchParts) {}

  async run(): Promise<number> {
    const { console, now, signal, seconds } = this.parts;
    console.line(`The helper watches Lucidio for ${seconds} seconds, or until Ctrl+C. It writes the first state, and then each change. The times are UTC.`);
    const start = now().getTime();
    let version = await this.version();
    let running = await this.parts.processes.list();
    this.line(`Version on the disk: ${version ?? "no app"}.`);
    if (running.length === 0) this.line("No Lucidio process.");
    for (const process of running) this.started(process);
    for (;;) {
      if (signal.aborted || now().getTime() - start >= seconds * 1000) break;
      await this.parts.wait(ProcessWatch.intervalMs, signal);
      if (signal.aborted || now().getTime() - start >= seconds * 1000) break;
      const nextVersion = await this.version();
      const next = await this.parts.processes.list();
      if (nextVersion !== version) this.line(`Version on the disk: ${nextVersion ?? "no app"}.`);
      for (const process of running.filter((old) => !next.some((other) => other.pid === old.pid))) this.line(`Lucidio stopped: PID ${process.pid}.`);
      for (const process of next.filter((other) => !running.some((old) => old.pid === other.pid))) this.started(process);
      version = nextVersion;
      running = next;
    }
    this.line("The watch ends.");
    return 0;
  }

  private started(process: AppProcess): void {
    this.line(`Lucidio runs: PID ${process.pid}, started ${process.seconds} s before, ${process.path}.`);
  }

  /** The version in the Info.plist of the app on the disk, or undefined when there is no app. */
  private async version(): Promise<string | undefined> {
    const result = await this.parts.commands.run("plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", `${InstallCheckPaths.app}/Contents/Info.plist`]);
    return result.exitCode === 0 ? result.stdout.trim() : undefined;
  }

  private line(text: string): void {
    this.parts.console.line(`${this.parts.now().toISOString().slice(11, 19)}Z ${text}`);
  }
}
