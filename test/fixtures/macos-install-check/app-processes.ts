import type { Commands } from "../../../src/macos-release/command-runner.ts";

/** A process of a Lucidio app: the main process, not a helper. */
export interface AppProcess {
  readonly pid: number;
  /** The time since the start of the process, in seconds. */
  readonly seconds: number;
  /** The path of the executable, for example `/Applications/Lucidio.app/Contents/MacOS/Lucidio`. */
  readonly path: string;
}

/**
 * Finds the processes of the Lucidio apps with `ps`, for the install check
 * (work item 5 of the macOS plan). The check does not move a folder or try a
 * change of the app while the app runs.
 */
export class AppProcesses {
  /** The end of the path of the main executable of a Lucidio app, in any folder. A helper process has another name. */
  private static readonly mainExecutable = /\/Contents\/MacOS\/Lucidio$/;
  /** A line of `ps -o pid=,etime=,comm=`: the PID, the time since the start (`[[dd-]hh:]mm:ss`) and the path. */
  private static readonly line = /^\s*(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s+(.+)$/;

  constructor(private readonly commands: Commands) {}

  /** The main process of each Lucidio app that runs. Throws when `ps` fails. */
  async list(): Promise<AppProcess[]> {
    const result = await this.commands.run("ps", ["-axo", "pid=,etime=,comm="]);
    if (result.exitCode !== 0) throw new Error(`ps failed with the exit code ${result.exitCode}. ${result.stderr.trim()}`);
    return result.stdout.split("\n").flatMap((line) => {
      const match = AppProcesses.line.exec(line);
      if (match === null || !AppProcesses.mainExecutable.test(match[6] ?? "")) return [];
      const [days, hours, minutes, seconds] = [match[2], match[3], match[4], match[5]].map((value) => Number(value ?? 0));
      return [{ pid: Number(match[1]), seconds: (((days ?? 0) * 24 + (hours ?? 0)) * 60 + (minutes ?? 0)) * 60 + (seconds ?? 0), path: match[6] ?? "" }];
    });
  }

  /**
   * The reason why the check must wait, when a Lucidio app runs: the app
   * holds its data folder, and reads its bundle. Undefined when no Lucidio
   * app runs.
   */
  async runningReason(): Promise<string | undefined> {
    const running = await this.list();
    if (running.length === 0) return undefined;
    return `Lucidio runs (PID ${running.map((process) => process.pid).join(", ")}). Quit it with Cmd+Q, and run the command again.`;
  }
}
