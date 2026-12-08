import { spawnSync } from "node:child_process";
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
}
