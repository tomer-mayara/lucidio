import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Product } from "../audit-log/capture-record.ts";
import { JsonObject } from "../capture/json-object.ts";
import type { SelectionState } from "./window-pages.ts";

/**
 * New windows and later starts use the last web product and pin choice.
 * Version 1 of `app-state.json` accepts files from before the pin was added.
 * Only a boolean true pins the shortcuts. An unavailable product falls back
 * to the first offer independently of the pin.
 *
 * Each change updates memory before writing both choices. If the write
 * throws, new windows still use the current choices and the next change
 * retries both.
 */
export class AppState implements SelectionState {
  /** The name of the file in the data folder. */
  private static readonly fileName = "app-state.json";
  /** The format version of the file. A file with another version is not correct. */
  private static readonly version = 1;
  /** Only the employee's account can read and write the file. */
  private static readonly fileMode = 0o600;
  /** The end of the name of the new file of a write, after the name of the file. */
  private static readonly newFileEnd = ".new";

  private constructor(
    /** The path of the file: the data folder and the name. */
    private readonly path: string,
    /** The product that the employee selected last, or the first product that the app offers. */
    private last: Product,
    private pinned: boolean,
  ) {}

  /**
   * Reads the state file in `dataFolder`, for an app that offers `offered`,
   * in their order. Never throws.
   */
  static open(dataFolder: string, offered: readonly [Product, ...Product[]]): AppState {
    const path = join(dataFolder, AppState.fileName);
    const file = AppState.read(path);
    const saved = file?.string("lastProduct");
    const last = offered.find((product) => product === saved) ?? offered[0];
    const pinned = file?.field("switcherPinned") === true;
    return new AppState(path, last, pinned);
  }

  get switcherPinned(): boolean {
    return this.pinned;
  }

  setSwitcherPinned(pinned: boolean): void {
    this.pinned = pinned;
    this.write();
  }

  /** The product that the employee selected last, also in this run. An offered product, unless `save()` got another product. */
  get lastProduct(): Product {
    return this.last;
  }

  save(product: Product): void {
    this.last = product;
    this.write();
  }

  /** Replace the file in one step after writing both choices in the same folder. */
  private write(): void {
    const state = { version: AppState.version, lastProduct: this.last, switcherPinned: this.pinned };
    const newPath = `${this.path}${AppState.newFileEnd}`;
    // Remove any unfinished write before creating the temporary file.
    rmSync(newPath, { force: true });
    writeFileSync(newPath, `${JSON.stringify(state)}\n`, { flag: "wx", mode: AppState.fileMode });
    renameSync(newPath, this.path);
  }

  private static read(path: string): JsonObject | undefined {
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      return undefined;
    }
    const file = JsonObject.parse(text);
    return file?.field("version") === AppState.version ? file : undefined;
  }
}
