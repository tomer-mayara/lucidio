import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Product } from "../audit-log/capture-record.ts";
import { JsonObject } from "../capture/json-object.ts";
import type { SelectionState } from "./window-pages.ts";

/**
 * The state of the app in a small file of its data folder: the AI product
 * that the employee selected last (plan of more AI products, decision M4 and
 * rule 5). The first window shows it at the next start of the app, and each
 * new window shows it while the app runs.
 *
 * The file is `app-state.json`. It has a format version and the ID of the
 * product, for example `{"version":1,"lastProduct":"claude-webapp"}`, and
 * nothing about the employee, the account or the traffic. It has the mode
 * 0600, as the files of the event log.
 *
 * A file that is not correct does not stop the start: then the last product
 * is the first product that the app offers, as at the first start. So is a
 * product that the app does not offer in this start, for example in a
 * development build with another `LUCIDIO_PRODUCTS`. The next selection
 * writes a correct file.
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
  ) {}

  /**
   * Reads the state file in `dataFolder`, for an app that offers `offered`,
   * in their order. Never throws.
   */
  static open(dataFolder: string, offered: readonly [Product, ...Product[]]): AppState {
    const path = join(dataFolder, AppState.fileName);
    const saved = AppState.savedProduct(path);
    return new AppState(path, offered.find((product) => product === saved) ?? offered[0]);
  }

  /** The product that the employee selected last, also in this run. An offered product, unless `save()` got another product. */
  get lastProduct(): Product {
    return this.last;
  }

  /**
   * Keeps `product` as the product that the employee selected last, and
   * writes it to the file before it returns. Thus the file is on the disk
   * also when the app quits at once after the selection. The write makes a
   * new file next to the file, and then gives it the name of the file, in
   * one step. Thus a crash of the app in the write cannot leave a part of a
   * file. After a crash of the laptop, the file can be empty: then the next
   * start shows the first product. Throws when the write fails, for example
   * on a full disk. Then the state still gives `product` in this run.
   */
  save(product: Product): void {
    this.last = product;
    const newPath = `${this.path}${AppState.newFileEnd}`;
    // The new file of an earlier error goes first, because the flag "wx" fails when the file exists.
    rmSync(newPath, { force: true });
    writeFileSync(newPath, `${JSON.stringify({ version: AppState.version, lastProduct: product })}\n`, { flag: "wx", mode: AppState.fileMode });
    renameSync(newPath, this.path);
  }

  /**
   * The text of the field `lastProduct` of the file at `path`, or undefined
   * when the app cannot read the file, or the file is not correct. The
   * caller compares it with the offered products.
   */
  private static savedProduct(path: string): string | undefined {
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      return undefined;
    }
    const file = JsonObject.parse(text);
    return file?.field("version") === AppState.version ? file.string("lastProduct") : undefined;
  }
}
