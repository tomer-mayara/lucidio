import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** What LaunchServices of macOS knows about the app of a process. */
export interface LaunchServicesApp {
  /** The PID of the process. */
  readonly pid: number;
  /** The name that macOS gives to the app, for example "Lucidio". */
  readonly name: string;
  /** The path of the bundle of the app, for example `/Applications/Lucidio.app`. */
  readonly bundlePath: string;
}

/**
 * Reads the processes and the apps of macOS with the tools `pgrep` and
 * `lsappinfo`, for the test of rule 25 of the macOS plan. LaunchServices
 * knows the app of a process when the app has checked in, a short time
 * after the start of the process. The class only reads: it changes no
 * process and no app.
 */
export class LaunchServices {
  private static readonly run = promisify(execFile);
  /** The first line of `lsappinfo info`: the name of the app in quotes, then its ASN. An app with no name has `[ NULL ]`. */
  private static readonly nameLine = /^"(.*)" ASN:/m;
  /** The line of `lsappinfo info` with the path of the bundle. */
  private static readonly bundlePathLine = /^\s*bundle path="(.*)"\s*$/m;

  /** The PID of each child process of the process `pid`, from `pgrep -P`. Empty when it has none. */
  static async children(pid: number): Promise<number[]> {
    try {
      const { stdout } = await LaunchServices.run("pgrep", ["-P", String(pid)]);
      return stdout
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map(Number);
    } catch (error) {
      // pgrep ends with the exit code 1 when no process matches.
      if (error instanceof Error && "code" in error && error.code === 1) return [];
      throw error;
    }
  }

  /**
   * What LaunchServices knows about the app of the process `pid`, from
   * `lsappinfo info <pid>`. Undefined when LaunchServices does not know the
   * process: `lsappinfo` then writes nothing.
   */
  static async app(pid: number): Promise<LaunchServicesApp | undefined> {
    const { stdout } = await LaunchServices.run("lsappinfo", ["info", String(pid)]);
    const name = LaunchServices.nameLine.exec(stdout)?.[1];
    const bundlePath = LaunchServices.bundlePathLine.exec(stdout)?.[1];
    return name === undefined || bundlePath === undefined ? undefined : { pid, name, bundlePath };
  }

  /**
   * True while LaunchServices knows a running app with the bundle ID
   * `bundleId`, from `lsappinfo find`. An app is known from its launch,
   * before it can write a PID file.
   */
  static async hasApp(bundleId: string): Promise<boolean> {
    const { stdout } = await LaunchServices.run("lsappinfo", ["find", `bundleid=${bundleId}`]);
    return stdout.includes("ASN:");
  }

  /** True while the process `pid` runs. */
  static runs(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
}
