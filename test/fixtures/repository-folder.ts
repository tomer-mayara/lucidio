import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The root folder of the repository. Bun runs the tests from `test/`, and
 * Node and Electron run them from `dist/test/`. Thus the root is the first
 * folder above this file that has `package.json`.
 */
export class RepositoryFolder {
  private static readonly root = RepositoryFolder.find(dirname(fileURLToPath(import.meta.url)));

  /** The absolute path of a path in the repository. */
  static path(...relative: string[]): string {
    return join(RepositoryFolder.root, ...relative);
  }

  private static find(start: string): string {
    for (let folder = start; ; folder = dirname(folder)) {
      if (existsSync(join(folder, "package.json"))) return folder;
      if (dirname(folder) === folder) throw new Error(`No folder above ${start} has package.json.`);
    }
  }
}
