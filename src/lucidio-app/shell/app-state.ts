import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Product } from "../audit-log/capture-record.ts";
import { JsonObject } from "../capture/json-object.ts";
import type { SelectionState } from "./window-pages.ts";

/**
 * The state of the app in a small file of its data folder. The state has the
 * AI product that the employee selected last (plan of more AI products,
 * decision M4 and rule 5). The state also has the pin of the shortcuts. The
 * first window uses both at the next start of the app. Each new window uses
 * both while the app runs.
 *
 * The file is `app-state.json`. The file has a format version, the ID of the
 * product and the pin, for example
 * `{"version":1,"lastProduct":"claude-webapp","switcherPinned":true}`. The
 * file has nothing about the employee, the account or the traffic. The file
 * has the mode 0600, as the files of the event log. Version 1 also accepts a
 * file from before the pin, which has no `switcherPinned`. Only the value
 * `true` pins the shortcuts.
 *
 * A file that is not correct does not stop the start. Then the last product
 * is the first product that the app offers, as at the first start, and the
 * shortcuts are not pinned. A product that the app does not offer in this
 * start, for example in a development build with another
 * `LUCIDIO_PRODUCTS`, also gives the first product. The pin of the file
 * stays. The next change writes a correct file.
 *
 * Each change keeps the new value in memory first, and then writes both
 * values to the file. If the write fails, new windows still use the values in
 * memory, and the next change writes both values again.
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
    /** Whether new windows start with the shortcuts pinned. */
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

  /**
   * Keeps `pinned` for new windows and the next start, and writes the file
   * before it returns. Throws when the write fails, for example on a full
   * disk. Then the state still gives `pinned` in this run.
   */
  setSwitcherPinned(pinned: boolean): void {
    this.pinned = pinned;
    this.write();
  }

  /** The product that the employee selected last, also in this run. An offered product, unless `save()` got another product. */
  get lastProduct(): Product {
    return this.last;
  }

  /**
   * Keeps `product` as the product that the employee selected last, and
   * writes the file before it returns. Throws when the write fails, for
   * example on a full disk. Then the state still gives `product` in this run.
   */
  save(product: Product): void {
    this.last = product;
    this.write();
  }

  /**
   * Writes both values to the file before it returns. Thus the file is on the
   * disk also when the app quits at once after a change. The write makes a
   * new file next to the file, and then gives it the name of the file, in one
   * step. Thus a crash of the app in the write cannot leave a part of a file.
   * After a crash of the laptop, the file can be empty: then the next start
   * shows the first product, and the shortcuts are not pinned.
   */
  private write(): void {
    const state = { version: AppState.version, lastProduct: this.last, switcherPinned: this.pinned };
    const newPath = `${this.path}${AppState.newFileEnd}`;
    // The new file of an earlier error goes first, because the flag "wx" fails when the file exists.
    rmSync(newPath, { force: true });
    writeFileSync(newPath, `${JSON.stringify(state)}\n`, { flag: "wx", mode: AppState.fileMode });
    renameSync(newPath, this.path);
  }

  /**
   * The fields of the file at `path`, or undefined when the app cannot read
   * the file, or the file is not correct. The caller checks the product and
   * the pin.
   */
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
