import type { Commands } from "../../../src/macos-release/command-runner.ts";
import type { CheckConsole } from "../otel-collector/check-report.ts";
import { AppProcesses } from "./app-processes.ts";
import { DataFolderMove } from "./data-folder-move.ts";
import { DevelopmentSettingsStart } from "./development-settings-start.ts";
import { EmployeeTries } from "./employee-tries.ts";
import type { InstallCheckArguments } from "./install-check-arguments.ts";
import type { InstallCheckFiles } from "./install-check-files.ts";
import type { InstallCheckPaths } from "./install-check-paths.ts";
import { InstallLog } from "./install-log.ts";
import { type Account, MacState } from "./mac-state.ts";
import { ProcessWatch } from "./process-watch.ts";

/** What the helper of the install check uses. The program gives the real parts, and the tests give fakes. */
export interface InstallCheckParts {
  readonly files: InstallCheckFiles;
  readonly commands: Commands;
  readonly paths: InstallCheckPaths;
  readonly console: CheckConsole;
  readonly now: () => Date;
  readonly account: Account;
  /** Waits `ms`, or less when the signal aborts. */
  readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Ctrl+C aborts it. Only `watch` stops for it. */
  readonly signal: AbortSignal;
  /** A random key of 64 hex digits for `dev-settings`. */
  readonly placeholderKey: string;
}

/**
 * The helper of the install check (work item 5 of the macOS plan). It runs
 * one command of `install-check.md` as the employee, with no `sudo`, and
 * gives the exit code. It refuses to run as root, because then the tries of
 * the employee would mean nothing, and a mistake could change the system.
 */
export class InstallCheck {
  constructor(private readonly parts: InstallCheckParts) {}

  async run(settings: InstallCheckArguments): Promise<number> {
    const { files, commands, paths, console, now, account } = this.parts;
    if (account.uid === 0) {
      console.line("Do not run the helper as root or with sudo. The check needs the employee, with no sudo.");
      return 1;
    }
    const processes = new AppProcesses(commands);
    switch (settings.command) {
      case "state":
        await new MacState({ files, commands, paths, console, now, account }).print();
        return 0;
      case "aside":
        return new DataFolderMove({ files, processes, paths, console, now }).aside();
      case "back":
        return new DataFolderMove({ files, processes, paths, console, now }).back();
      case "try-app":
        return new EmployeeTries({ files, commands, console, account }).app();
      case "try-policy":
        return new EmployeeTries({ files, commands, console, account }).policy();
      case "dev-settings":
        return new DevelopmentSettingsStart({ files, commands, paths, console, placeholderKey: this.parts.placeholderKey }).run();
      case "watch":
        return new ProcessWatch({ processes, commands, console, now, wait: this.parts.wait, signal: this.parts.signal, seconds: settings.seconds }).run();
      case "install-log":
        return new InstallLog({ files, paths, console }).show();
    }
  }
}
