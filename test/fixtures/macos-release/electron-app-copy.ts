import { constants, cpSync } from "node:fs";
import { basename, join } from "node:path";
import type { TestContext } from "node:test";
import { RepositoryFolder } from "../repository-folder.ts";
import { TemporaryFolder } from "../temporary-folder.ts";

/**
 * A copy of an Electron app in a new folder, for the macOS tests: the
 * Electron.app of node_modules, or the Lucidio.app of `bun run test:macos`.
 * A test can change the copy, for example its fuses, its files or its
 * signature. On APFS, the copy is a clone: it is fast and uses almost no
 * space.
 */
export class ElectronAppCopy {
  /** Makes a copy of the Electron.app of node_modules, and gives its path. The copy goes when the test ends. */
  static make(t: TestContext): string {
    return ElectronAppCopy.of(t, RepositoryFolder.path("node_modules", "electron", "dist", "Electron.app"));
  }

  /** Makes a copy of the app at `source`, with the same name, and gives its path. The copy goes when the test ends. */
  static of(t: TestContext, source: string): string {
    const app = join(TemporaryFolder.create(t), basename(source));
    cpSync(source, app, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
    return app;
  }
}
