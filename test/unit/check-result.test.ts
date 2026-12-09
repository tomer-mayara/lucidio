import assert from "node:assert/strict";
import { test } from "node:test";
import { CheckResult } from "../../src/macos-release/check-result.ts";

// The result of a release check (rule 16 of the macOS plan), and the lines
// that `bun run package:mac` and `bun run test:macos` write for it.

test("a check with no problem passed, and its report has its name and each note", () => {
  const result = new CheckResult("the package has no signature (stage A, rule 16)", [], ["The payload has 3 entries ._<name>."]);

  assert.equal(result.passed, true);
  assert.deepEqual(result.report(), ["Passed: the package has no signature (stage A, rule 16)", "  Note: The payload has 3 entries ._<name>."]);
});

test("a check with a problem did not pass, and its report has each problem", () => {
  const result = new CheckResult("each fuse has its value of rule 3", ["The fuse RunAsNode is on. Rule 3 sets it off.", "The fuse OnlyLoadAppFromAsar is off. Rule 3 sets it on."]);

  assert.equal(result.passed, false);
  assert.deepEqual(result.report(), [
    "FAILED: each fuse has its value of rule 3",
    "  The fuse RunAsNode is on. Rule 3 sets it off.",
    "  The fuse OnlyLoadAppFromAsar is off. Rule 3 sets it on.",
  ]);
});
