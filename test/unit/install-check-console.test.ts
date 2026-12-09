import assert from "node:assert/strict";
import { test } from "node:test";
import { CleanConsole } from "../fixtures/macos-install-check/clean-console.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";

// The console of the install check (work item 5 of the macOS plan) removes
// the home folder, the name of the account and the name of the Mac from each
// line, because the owner sends the output to the manager.

function cleanConsole(account = "employee1"): { lines: string[]; console: CleanConsole } {
  const output = new RecordingLines();
  return { lines: output.lines, console: new CleanConsole(output, { home: "/Users/employee1", account, host: "Employees-MacBook.local" }) };
}

test("puts ~ in place of the home folder, <account> in place of the account and <host> in place of the name of the Mac", () => {
  const { lines, console } = cleanConsole();

  console.line("Moved /Users/employee1/Library/Application Support/Lucidio. 0: user:employee1 allow list");
  console.line("2026-12-09 10:15:00+01 Employees-MacBook installer[123]: Employees-MacBook.local installs");

  assert.deepEqual(lines, ["Moved ~/Library/Application Support/Lucidio. 0: user:<account> allow list", "2026-12-09 10:15:00+01 <host> installer[123]: <host> installs"]);
});

test("keeps a name of macOS, also when the account has that name, and keeps a word that only has the name in it", () => {
  const { lines, console } = cleanConsole("admin");

  console.line("/Applications: owner root, group admin, mode 775. employee1x stays.");

  assert.deepEqual(lines, ["/Applications: owner root, group admin, mode 775. employee1x stays."]);
});
