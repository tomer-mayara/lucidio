import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads a packaged `Lucidio.app` for the macOS tests: its `Info.plist` with
 * the tool `plutil` of macOS, and the hash of the header of its `app.asar`.
 */
export class PackagedApp {
  constructor(
    /** The path of the app, for example `out/Lucidio-darwin-arm64/Lucidio.app`. */
    private readonly path: string,
  ) {}

  /** The keys and the values of `Contents/Info.plist`. */
  infoPlist(): Record<string, unknown> {
    const result = spawnSync("plutil", ["-convert", "json", "-o", "-", join(this.path, "Contents", "Info.plist")], { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`plutil stopped with the exit code ${String(result.status)}: ${result.stderr}`);
    return JSON.parse(result.stdout) as Record<string, unknown>;
  }

  /**
   * The SHA-256 of the header of `app.asar`. Electron compares it with
   * `ElectronAsarIntegrity` in `Info.plist` (fact A15). The archive starts
   * with two Pickle objects of Chromium: the size of the header, and the
   * header, a JSON text after its length. The fixture reads the header with
   * no library. Thus the test does not use the code that it checks.
   */
  asarHeaderSha256(): string {
    const archive = readFileSync(join(this.path, "Contents", "Resources", "app.asar"));
    const header = archive.subarray(8, 8 + archive.readUInt32LE(4));
    return createHash("sha256")
      .update(header.subarray(8, 8 + header.readInt32LE(4)))
      .digest("hex");
  }
}
