import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { RepositoryFolder } from "../repository-folder.ts";

/**
 * The command line tool of `@electron/asar`, for the interface test of
 * `AsarArchive`. Only `asar-archive.ts` can import `@electron/asar` (the
 * dependency rules). Thus the test makes its archives with this tool in
 * another process, as `@electron/packager` makes `app.asar`.
 */
export class AsarTool {
  /** The script of the tool. */
  private static readonly script = RepositoryFolder.path("node_modules", "@electron", "asar", "bin", "asar.mjs");

  /**
   * Makes the archive `archive` from the files in `folder`. The files that
   * match the glob pattern `unpack` go in the folder `<archive>.unpacked/`.
   * Throws when the tool fails.
   */
  static pack(folder: string, archive: string, unpack?: string): void {
    const options = unpack === undefined ? [] : ["--unpack", unpack];
    // Bun or Node, the program that runs the test, also runs the tool.
    const result = spawnSync(process.execPath, [AsarTool.script, "pack", folder, archive, ...options], { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`asar pack stopped with the exit code ${String(result.status)}: ${result.stderr}`);
  }

  /**
   * The SHA-256 of the header of the archive `archive`. Electron compares it
   * with `ElectronAsarIntegrity` in `Info.plist` (fact A15). The archive
   * starts with two Pickle objects of Chromium: the size of the header, and
   * the header, a JSON text after its length. The fixture reads the header
   * with no library. Thus the test does not use the code that it checks.
   */
  static headerSha256(archive: string): string {
    const bytes = readFileSync(archive);
    const header = bytes.subarray(8, 8 + bytes.readUInt32LE(4));
    return createHash("sha256")
      .update(header.subarray(8, 8 + header.readInt32LE(4)))
      .digest("hex");
  }
}
