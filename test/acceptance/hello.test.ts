import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("the starter prints hello world", () => {
  const output = execFileSync(process.execPath, ["src/index.ts"], { encoding: "utf8" });
  assert.equal(output, "hello world\n");
});
