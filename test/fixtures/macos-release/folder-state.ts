import { statSync } from "node:fs";

/**
 * What a test can see of a folder that it must not change, for example the
 * data folder of the person who runs the tests: if the folder is there, and
 * when it changed. The test reads no file and no name in the folder.
 */
export interface FolderState {
  readonly exists: boolean;
  /** The time of the last change of the names in the folder, in ms. */
  readonly modified?: number;
  /** The time of the last change of the folder itself, for example of its mode, in ms. */
  readonly changed?: number;
}

/** Reads the state of a folder. */
export class FolderStates {
  static of(path: string): FolderState {
    const stats = statSync(path, { throwIfNoEntry: false });
    return stats === undefined ? { exists: false } : { exists: true, modified: stats.mtimeMs, changed: stats.ctimeMs };
  }
}
