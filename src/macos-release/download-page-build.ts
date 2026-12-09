import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CheckResult } from "./check-result.ts";
import { DownloadPage } from "./download-page.ts";
import { DownloadPageCheck } from "./download-page-check.ts";
import { ReleaseListCheck } from "./release-list-check.ts";
import { ReleaseList } from "./release-list.ts";

/**
 * The work of `bun run download-page` (work item 6 of the macOS plan). It
 * reads `releases.json`, makes the page with `DownloadPage`, and runs the
 * page check (rule 21). Only when the list and the page pass each check, it
 * writes `index.html` and `releases.json` to the output folder. Then the
 * owner puts these two files in the releases repository (answer 5). Before
 * stage B, nothing goes to that repository (decision I16).
 */
export class DownloadPageBuild {
  /**
   * Reads the list at the path `input`, and writes the page and the list to
   * the folder `output` when each check passes. The list that it writes has
   * the fields in the order of the contract. Gives the result of each check
   * that it did. When a check fails, it writes no file, and the files of an
   * earlier run stay. Throws when it cannot read `input` or write a file.
   */
  static make(input: string, output: string): CheckResult[] {
    const reading = ReleaseList.read(input);
    if ("problems" in reading) return [new CheckResult(ReleaseListCheck.checkName, reading.problems)];
    const html = DownloadPage.html(reading.list);
    const results = [new CheckResult(ReleaseListCheck.checkName, []), DownloadPageCheck.check(html)];
    if (results.every((result) => result.passed)) {
      mkdirSync(output, { recursive: true });
      writeFileSync(join(output, "index.html"), html);
      reading.list.write(join(output, "releases.json"));
    }
    return results;
  }
}
