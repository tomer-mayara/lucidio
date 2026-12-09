import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { NodeInstallCheckFiles } from "../fixtures/macos-install-check/install-check-files.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The Node adapter of the file system of the install check (work item 5 of
// the macOS plan), on a temporary folder. Each operation is one call of the
// system. An operation that the system refuses throws the error of Node, with
// its code. The tests never touch a folder of the person.

const files = new NodeInstallCheckFiles();
/** root ignores the modes of the files. Then the system does not refuse a change. */
const root = process.getuid?.() === 0 ? "root ignores the modes of the files" : false;

/** A new folder for the test, with a file `a.txt` and a folder `b`. */
function folderWithEntries(t: TestContext): string {
  const folder = TemporaryFolder.create(t);
  writeFileSync(join(folder, "a.txt"), "one");
  mkdirSync(join(folder, "b"));
  return folder;
}

test("facts gives the kind, the owner, the group, the mode, the inode, the size and the times of an entry, and undefined for a missing entry", (t) => {
  const folder = folderWithEntries(t);
  chmodSync(join(folder, "a.txt"), 0o640);
  const stats = statSync(join(folder, "a.txt"));

  assert.deepEqual(files.facts(join(folder, "a.txt")), {
    kind: "file",
    owner: stats.uid,
    group: stats.gid,
    mode: 0o640,
    device: stats.dev,
    inode: stats.ino,
    size: 3,
    modifiedMs: stats.mtimeMs,
    changedMs: stats.ctimeMs,
  });
  assert.equal(files.facts(join(folder, "b"))?.kind, "folder");
  assert.equal(files.facts(join(folder, "missing")), undefined);
});

test("names gives the names in a folder, sorted, and rename moves an entry", (t) => {
  const folder = folderWithEntries(t);

  files.rename(join(folder, "a.txt"), join(folder, "c.txt"));

  assert.deepEqual(files.names(folder), ["b", "c.txt"]);
});

test("makeFile makes a new file with the mode 600 and refuses a file that is there; makeFolder refuses a folder that is there", (t) => {
  const folder = folderWithEntries(t);

  files.makeFile(join(folder, "new.txt"), "text");

  assert.equal(readFileSync(join(folder, "new.txt"), "utf8"), "text");
  assert.equal(statSync(join(folder, "new.txt")).mode & 0o777, 0o600);
  assert.throws(() => files.makeFile(join(folder, "a.txt"), "other"), { code: "EEXIST" });
  assert.equal(readFileSync(join(folder, "a.txt"), "utf8"), "one");
  assert.throws(() => files.makeFolder(join(folder, "b")), { code: "EEXIST" });
});

test("removeFolder removes only an empty folder, and removeFile removes a file", (t) => {
  const folder = folderWithEntries(t);
  files.makeFolder(join(folder, "b", "c"));

  assert.throws(() => files.removeFolder(join(folder, "b")), { code: "ENOTEMPTY" });
  files.removeFolder(join(folder, "b", "c"));
  files.removeFolder(join(folder, "b"));
  files.removeFile(join(folder, "a.txt"));

  assert.deepEqual(files.names(folder), []);
});

test("openForWrite opens a file for write and writes nothing, and setMode changes the mode", (t) => {
  const folder = folderWithEntries(t);
  const path = join(folder, "a.txt");

  files.openForWrite(path);
  files.setMode(path, 0o600);

  assert.equal(readFileSync(path, "utf8"), "one");
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("the system refuses a write to a file and a new entry in a folder with no write, with EACCES", { skip: root }, (t) => {
  const folder = folderWithEntries(t);
  chmodSync(join(folder, "a.txt"), 0o444);
  chmodSync(join(folder, "b"), 0o555);

  try {
    assert.throws(() => files.openForWrite(join(folder, "a.txt")), { code: "EACCES" });
    assert.throws(() => files.makeFile(join(folder, "b", "new.txt"), "text"), { code: "EACCES" });
    assert.throws(() => files.rename(join(folder, "b"), join(folder, "a-folder", "b")), { code: "ENOENT" });
  } finally {
    chmodSync(join(folder, "b"), 0o755);
  }
});

test("replaceText writes the whole text in place of the file, with the mode 600, and leaves no other file", (t) => {
  const folder = folderWithEntries(t);
  const path = join(folder, "record.json");

  files.replaceText(path, "first");
  files.replaceText(path, "second");

  assert.equal(files.readText(path), "second");
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(files.names(folder), ["a.txt", "b", "record.json"]);
});

test("readFrom gives the text from an offset to the end of the file, and the size of the file", (t) => {
  const path = join(folderWithEntries(t), "a.txt");
  writeFileSync(path, "line one\nline two\n");

  assert.deepEqual(files.readFrom(path, 9), { text: "line two\n", end: 18 });
  assert.deepEqual(files.readFrom(path, 18), { text: "", end: 18 });
  assert.equal(existsSync(path), true);
});

test("sha256 gives the SHA-256 of the bytes of a file, in hex", (t) => {
  const path = join(folderWithEntries(t), "a.txt");

  assert.equal(files.sha256(path), createHash("sha256").update("one").digest("hex"));
});

test("makeTemporaryFolder makes a new empty folder with the mode 700 in the temporary folder of the system", () => {
  const folder = files.makeTemporaryFolder("lucidio-test-");

  try {
    assert.equal(dirname(folder), tmpdir());
    assert.match(basename(folder), /^lucidio-test-/);
    assert.deepEqual(files.names(folder), []);
    assert.equal(statSync(folder).mode & 0o777, 0o700);
  } finally {
    rmdirSync(folder);
  }
});
