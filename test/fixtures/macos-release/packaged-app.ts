import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AsarTool } from "./asar-tool.ts";

/**
 * Reads a packaged `Lucidio.app` for the macOS tests: its `Info.plist` with
 * the tool `plutil` of macOS, the hash of the header of its `app.asar`, and
 * the digest of the asar integrity in its Electron Framework. The tests of
 * rule 25 also read the `Info.plist` of `Electron.app` and of its copy.
 */
export class PackagedApp {
  /** The mark of Electron before the digest of the asar integrity in the Electron Framework. */
  private static readonly digestMark = "AGbevlPCksUGKNL8TSn7wGmJEuJsXb2A";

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

  /** The SHA-256 of the header of `app.asar`, which Electron compares with `ElectronAsarIntegrity` in `Info.plist`. */
  asarHeaderSha256(): string {
    return AsarTool.headerSha256(join(this.path, "Contents", "Resources", "app.asar"));
  }

  /**
   * The 34 bytes after the mark of the integrity digest in the Electron
   * Framework, in hexadecimal: 1 when the digest is there, the version of
   * the digest, and the SHA-256 of `ElectronAsarIntegrity`. Undefined when
   * the framework has no mark.
   */
  integrityDigest(): string | undefined {
    const framework = readFileSync(join(this.path, "Contents", "Frameworks", "Electron Framework.framework", "Versions", "A", "Electron Framework"));
    const start = framework.indexOf(PackagedApp.digestMark);
    return start < 0 ? undefined : framework.subarray(start + PackagedApp.digestMark.length, start + PackagedApp.digestMark.length + 34).toString("hex");
  }
}
