import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { AsarArchive } from "../../src/macos-release/asar-archive.ts";
import { AsarTool } from "../fixtures/macos-release/asar-tool.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// AsarArchive wraps @electron/asar (decision I17 of the macOS plan). The
// release checks read app.asar with it from Bun and Node (rules 2 and 5).
// The archives of these tests come from the command line tool of
// @electron/asar, which also makes app.asar for @electron/packager.

/** Writes the files in a new folder: the path of each file, and its text. */
function folderWith(t: TestContext, files: Readonly<Record<string, string>>): string {
  const folder = TemporaryFolder.create(t);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/**
 * An archive with files in folders, a link, and a file that goes in
 * `app.asar.unpacked/`, as `@electron/packager` does with a `.node` file.
 */
function sampleArchive(t: TestContext): string {
  const folder = folderWith(t, {
    "package.json": '{ "name": "sample" }',
    "dist/src/a.js": "export const a = 1;",
    "dist/src/b/c.js": "export const c = 3;",
    "assets/icon.icns": "icns",
    "native/addon.node": "native code",
  });
  symlinkSync("a.js", join(folder, "dist", "src", "link.js"));
  const archive = join(TemporaryFolder.create(t), "app.asar");
  AsarTool.pack(folder, archive, "*.node");
  return archive;
}

test("lists each file and link of the archive, also in its folders, sorted by the path", (t) => {
  const archive = AsarArchive.open(sampleArchive(t));

  assert.deepEqual(archive.entries(), [
    { path: "assets/icon.icns", type: "file", unpacked: false },
    { path: "dist/src/a.js", type: "file", unpacked: false },
    { path: "dist/src/b/c.js", type: "file", unpacked: false },
    { path: "dist/src/link.js", type: "link", unpacked: false },
    { path: "native/addon.node", type: "file", unpacked: true },
    { path: "package.json", type: "file", unpacked: false },
  ]);
});

test("gives the SHA-256 of the header of the archive, which Electron compares with Info.plist", (t) => {
  const path = sampleArchive(t);

  assert.equal(AsarArchive.open(path).headerSha256(), AsarTool.headerSha256(path));
});

test("reads a file in the archive, and a file in the folder app.asar.unpacked", (t) => {
  const archive = AsarArchive.open(sampleArchive(t));

  assert.equal(new TextDecoder().decode(archive.read("dist/src/b/c.js")), "export const c = 3;");
  assert.equal(new TextDecoder().decode(archive.read("native/addon.node")), "native code");
});

test("refuses to read a link, a folder and a path that the archive does not have", (t) => {
  const archive = AsarArchive.open(sampleArchive(t));

  for (const path of ["dist/src/link.js", "dist/src", "dist/src/missing.js"]) {
    assert.throws(() => archive.read(path), Error, path);
  }
});

test("refuses a file that is not an ASAR archive, and a path with no file", (t) => {
  const folder = folderWith(t, { "app.asar": "This is text, not an archive." });

  assert.throws(() => AsarArchive.open(join(folder, "app.asar")));
  assert.throws(() => AsarArchive.open(join(folder, "missing.asar")), { code: "ENOENT" });
});

test("reads the archive again at each open, also when a new archive replaced it at the same path", (t) => {
  const archive = join(TemporaryFolder.create(t), "app.asar");
  AsarTool.pack(folderWith(t, { "old.js": "old" }), archive);
  assert.deepEqual(AsarArchive.open(archive).entries(), [{ path: "old.js", type: "file", unpacked: false }]);

  AsarTool.pack(folderWith(t, { "new.js": "new" }), archive);
  const replaced = AsarArchive.open(archive);

  assert.deepEqual(replaced.entries(), [{ path: "new.js", type: "file", unpacked: false }]);
  assert.equal(new TextDecoder().decode(replaced.read("new.js")), "new");
});
