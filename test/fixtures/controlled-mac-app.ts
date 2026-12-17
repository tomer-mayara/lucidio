import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { LaunchServices } from "./macos-release/launch-services.ts";
import { Poll } from "./poll.ts";
import { RepositoryFolder } from "./repository-folder.ts";

/**
 * One signed test app in a new temporary folder. Its private folder holds the
 * PID for each activation and window focus. When the test ends, pass or fail,
 * the app stops. Then its preferences and its Launch Services entry go, and
 * then the folder (rule 24 of the macOS plan). The cleanup touches only the ID
 * and the path that this app got.
 */
export class ControlledMacApp {
  private static readonly nameOfApp = "Test Agent";
  private static readonly lsregister =
    "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
  /** The end of the error of `lsregister -u` for a bundle that Launch Services does not know. */
  private static readonly notRegistered = ": -10814";

  static identity(bundleId: string, requirement: string) {
    return { name: this.nameOfApp, bundleIds: [bundleId] as const, requirement, id: "test-mac", icon: "claude-webapp" };
  }

  private constructor(
    readonly path: string,
    readonly identity: ReturnType<typeof ControlledMacApp.identity>,
    private readonly data: string,
    /** A copy that a change to `identity` cannot change. The cleanup uses only this ID. */
    private readonly bundleId: string,
  ) {}

  /** Makes the app in a new temporary folder. The folder and all that the app leaves go when the test ends. */
  static async install(t: TestContext): Promise<ControlledMacApp> {
    const folder = mkdtempSync(join(tmpdir(), "lucidio-test-"));
    let app: ControlledMacApp | undefined;
    t.after(async () => {
      try {
        await app?.remove();
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });
    app = this.make(folder);
    return app;
  }

  private static make(folder: string): ControlledMacApp {
    const path = join(folder, this.nameOfApp + ".app");
    const bundleId = "org.lucidio.tests.agent." + randomUUID();
    const data = join(folder, bundleId);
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
    const requirement = `identifier "${bundleId}" and cdhash H"${this.codeHash(path)}"`;
    return new ControlledMacApp(path, this.identity(bundleId, requirement), data, bundleId);
  }

  /** The code hash of the signature of the bundle at `path`. */
  private static codeHash(path: string): string {
    const details = spawnSync("/usr/bin/codesign", ["-dv", "--verbose=4", path], { encoding: "utf8" });
    const hash = /^CDHash=([0-9a-f]+)$/m.exec(details.stderr)?.[1];
    if (!hash) throw new Error("No code hash for the test app.");
    return hash;
  }

  /** The temporary folder that holds the bundle. */
  get folder(): string {
    return dirname(this.path);
  }

  /**
   * Signs the bundle again, with `identifier` as its signed identifier. Its
   * Info.plist keeps the ID of the app. Gives the requirement of the new code.
   */
  signAs(identifier: string): string {
    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", "--identifier", identifier, this.path], { stdio: "pipe" });
    return `cdhash H"${ControlledMacApp.codeHash(this.path)}"`;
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

  /** Asks the app to quit and waits until it has ended. The app can be opened again after this. */
  async stop(): Promise<void> {
    const stop = join(this.data, "stop");
    writeFileSync(stop, "");
    // Electron can still write its preferences after the quit event.
    const pid = this.runningPid();
    if (pid !== undefined) await Poll.until("Test Agent exit", () => !LaunchServices.runs(pid) || undefined);
    // Launch Services knows a launched app before the app writes its PID.
    await Poll.until("Test Agent exit", async () => !(await LaunchServices.hasApp(this.bundleId)) || undefined);
    rmSync(stop);
  }

  /** Stops the app, then removes its preferences and its Launch Services entry. Each step runs after a failed step. */
  private async remove(): Promise<void> {
    try {
      await this.stop();
    } finally {
      try {
        this.deletePreferences();
      } finally {
        this.unregister();
      }
    }
  }

  /**
   * Deletes the defaults domain of the app through cfprefsd, which also drops
   * its cache. A domain that the app never wrote is not an error. On macOS
   * 27, `defaults delete` leaves an empty file, so the file of this ID goes
   * next.
   */
  private deletePreferences(): void {
    const result = spawnSync("/usr/bin/defaults", ["delete", this.bundleId], { encoding: "utf8" });
    if (result.status !== 0 && !result.stderr.includes(`Domain '${this.bundleId}' not found.`)) {
      throw new Error(`Could not delete the preferences of ${this.bundleId}. ${result.stderr.trim()}`);
    }
    rmSync(join(homedir(), "Library/Preferences", this.bundleId + ".plist"), { force: true });
  }

  /**
   * Removes the bundle from Launch Services while it is still in its folder. A
   * bundle that was never opened is not registered. A test that moves the
   * bundle away never opens it there.
   */
  private unregister(): void {
    if (!existsSync(this.path)) return;
    const result = spawnSync(ControlledMacApp.lsregister, ["-u", this.path], { encoding: "utf8" });
    if (result.status === 0) return;
    if (result.status === 1 && `${result.stdout}${result.stderr}`.includes(ControlledMacApp.notRegistered)) return;
    throw new Error(`Could not remove ${this.path} from Launch Services. ${result.stderr.trim()}`);
  }
}
