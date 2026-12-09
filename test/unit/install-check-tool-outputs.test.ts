import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EntryDescription } from "../fixtures/macos-install-check/entry-description.ts";
import { ToolOutputs } from "../fixtures/macos-install-check/tool-outputs.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// The install check (work item 5 of the macOS plan) reads the outputs of
// `ls -le` and `xattr -r`. The fixtures are real outputs of macOS 27, with
// `employee` in place of the name of the account.

function output(name: string): string {
  return readFileSync(RepositoryFolder.path("test", "fixtures", "macos-install-check", "tool-outputs", name), "utf8");
}

test("aclEntries gives each entry of the access control list in the output of ls -led, and no entry for a folder with no ACL", () => {
  assert.deepEqual(ToolOutputs.aclEntries(output("ls-led-with-acl.txt")), ["0: group:everyone deny delete", "1: group:staff allow list"]);
  assert.deepEqual(ToolOutputs.aclEntries(output("ls-led-applications.txt")), []);
});

test("aclEntryCount counts the ACL entries in the output of ls -leR", () => {
  assert.equal(ToolOutputs.aclEntryCount(output("ls-leR-with-acl.txt")), 1);
  assert.equal(ToolOutputs.aclEntryCount("total 0\n-rw-r--r--  1 root  wheel  0 Dec  8 19:29 a\n"), 0);
});

test("attributeCounts counts the entries that have each extended attribute in the output of xattr -r", () => {
  assert.deepEqual(ToolOutputs.attributeCounts(output("xattr-r-tree.txt")), new Map([["com.apple.provenance", 4], ["com.example.test", 1]]));
  assert.deepEqual(ToolOutputs.attributeCounts("/Applications/Lucidio.app/Contents/Resources/a: b.txt: com.apple.provenance\n"), new Map([["com.apple.provenance", 1]]));
});

test("EntryDescription names the owner and the group of macOS, and the employee, and gives the mode in octal", () => {
  const facts = { kind: "folder", owner: 0, group: 80, mode: 0o775, device: 1, inode: 2, size: 64, modifiedMs: 0, changedMs: 0 } as const;

  assert.equal(EntryDescription.of(facts, 501), "folder, owner root, group admin, mode 775");
  assert.equal(EntryDescription.of({ ...facts, kind: "file", owner: 501, group: 20, mode: 0o4755 }, 501), "file, owner the employee (uid 501), group staff, mode 4755");
  assert.equal(EntryDescription.of({ ...facts, owner: 502, group: 0 }, 501), "folder, owner uid 502, group wheel, mode 775");
  assert.equal(EntryDescription.of({ ...facts, group: 12 }, 501), "folder, owner root, group gid 12, mode 775");
});
