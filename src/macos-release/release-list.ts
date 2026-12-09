import { readFileSync, writeFileSync } from "node:fs";
import { type Release, ReleaseListCheck } from "./release-list-check.ts";

/** The result of `ReleaseList.parse()`: the list, or each problem of the document. */
export type ReleaseListReading = { readonly list: ReleaseList } | { readonly problems: readonly string[] };

/**
 * The list of the signed versions of the app: the file `releases.json` of the
 * download page (rules 11 and 18 of the macOS plan, decision I13). IT can read
 * it with a script, so its form is a contract:
 * contracts/macos-release/release-list.tsp, and the section "The list of
 * versions" of docs/spec/macos-install.md.
 *
 * A `ReleaseList` is always correct. `parse()` gives a list only when the
 * document matches the contract, and has each version one time, from the
 * newest to the oldest, with one current package (rule 11). Thus `write()`
 * writes only a correct list.
 */
export class ReleaseList {
  private constructor(
    /** Each version, from the newest to the oldest. */
    readonly versions: readonly Release[],
  ) {}

  /** Reads the JSON text of a list, for example the content of releases.json. */
  static parse(text: string): ReleaseListReading {
    let document: unknown;
    try {
      document = JSON.parse(text);
    } catch (error) {
      return { problems: [`the file is not JSON: ${error instanceof Error ? error.message : String(error)}`] };
    }
    const check = new ReleaseListCheck();
    const versions = check.read(document);
    return versions === undefined ? { problems: check.problems } : { list: new ReleaseList(versions) };
  }

  /** Reads the file `path`, in UTF-8. Throws when it cannot read the file. */
  static read(path: string): ReleaseListReading {
    return ReleaseList.parse(readFileSync(path, "utf8"));
  }

  /**
   * The JSON text of the list: the fields in the order of the contract, two
   * spaces for each level, and a line end at the end. `ReleaseListCheck`
   * makes each version with its fields in the order of the contract.
   */
  text(): string {
    return `${JSON.stringify({ formatVersion: 1, versions: this.versions }, null, 2)}\n`;
  }

  /** Writes the list to the file `path`, in UTF-8. Replaces the file when it is there. */
  write(path: string): void {
    writeFileSync(path, this.text());
  }
}
