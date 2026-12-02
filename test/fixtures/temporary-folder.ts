import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

/** A new folder for one test. The folder and its files go when the test ends. */
export class TemporaryFolder {
  static create(t: TestContext): string {
    const folder = mkdtempSync(join(tmpdir(), "lucidio-test-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    return folder;
  }
}
