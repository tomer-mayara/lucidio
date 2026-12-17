import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { LaunchServices } from "./macos-release/launch-services.ts";
import { Poll } from "./poll.ts";
import { RepositoryFolder } from "./repository-folder.ts";

/** One signed test app. Its private folder holds the PID for each activation and window focus. */
export class ControlledMacApp {
  private static readonly nameOfApp = "Test Agent";

  static identity(bundleId: string, requirement: string) {
    return { name: this.nameOfApp, bundleId, requirement, id: "test-mac", icon: "claude-webapp" };
  }

  private constructor(
    readonly path: string,
    readonly identity: ReturnType<typeof ControlledMacApp.identity>,
    private readonly data: string,
  ) {}

  static async install(folder: string): Promise<ControlledMacApp> {
    if (!realpathSync(folder).startsWith(realpathSync(tmpdir()) + sep)) throw new Error("Expected a temporary test folder.");
    const path = resolve(folder, this.nameOfApp + ".app");
    const bundleId = "org.lucidio.tests.agent." + randomUUID();
    const data = resolve(folder, bundleId);
    mkdirSync(data);
    mkdirSync(path);
    cpSync(RepositoryFolder.path("node_modules/electron/dist/Electron.app"), path, {
      recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE,
    });
    const plist = join(path, "Contents/Info.plist");
    for (const [key, value] of Object.entries({ CFBundleIdentifier: bundleId, CFBundleName: this.nameOfApp, CFBundleDisplayName: this.nameOfApp })) {
      execFileSync("/usr/bin/plutil", ["-replace", key, "-string", value, plist]);
    }
    execFileSync("/usr/bin/plutil", ["-remove", "ElectronAsarIntegrity", plist]);
    const resources = join(path, "Contents/Resources");
    rmSync(join(resources, "default_app.asar"));
    const entry = join(resources, "app");
    mkdirSync(entry);
    writeFileSync(join(entry, "package.json"), JSON.stringify({ name: bundleId, type: "module", main: "index.js" }));
    copyFileSync(new URL("./controlled-mac-agent.js", import.meta.url), join(entry, "index.js"));

    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", path], { stdio: "pipe" });
    const details = spawnSync("/usr/bin/codesign", ["-dv", "--verbose=4", path], { encoding: "utf8" });
    const hash = /^CDHash=([0-9a-f]+)$/m.exec(details.stderr)?.[1];
    if (!hash) throw new Error("No code hash for the test app.");
    const requirement = `identifier "${bundleId}" and cdhash H"${hash}"`;
    return new ControlledMacApp(path, this.identity(bundleId, requirement), data);
  }

  private pids(event: "focus" | "activate"): number[] {
    const file = join(this.data, event);
    return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number) : [];
  }

  focusCount(): number {
    return this.pids("focus").length;
  }

  activationCount(): number {
    return this.pids("activate").length;
  }

  async waitForActivation(after: number): Promise<number> {
    return Poll.until("Test Agent activation", () => this.pids("activate").at(after));
  }

  runningPid(): number | undefined {
    const file = join(this.data, "running");
    if (existsSync(file)) return Number(readFileSync(file, "utf8")) || undefined;
  }

  async waitForLaunch(): Promise<number> {
    return Poll.until("Test Agent window", () => this.runningPid());
  }

  async waitForFocus(after = 0): Promise<{ pid: number; count: number }> {
    return Poll.until("Test Agent focus", () => {
      const focuses = this.pids("focus");
      const pid = focuses.at(after);
      if (pid !== undefined) return { pid, count: focuses.length };
    });
  }

  async stop(): Promise<void> {
    const pid = this.runningPid();
    if (pid === undefined) return;
    const stop = join(this.data, "stop");
    writeFileSync(stop, "");
    // Electron can still write its preferences after the quit event.
    await Poll.until("Test Agent exit", () => !LaunchServices.runs(pid) || undefined);
    rmSync(stop);
  }
}
