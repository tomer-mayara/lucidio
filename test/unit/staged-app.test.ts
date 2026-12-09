import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { StagedApp } from "../../src/macos-release/staged-app.ts";
import { FakeRepository } from "../fixtures/macos-release/fake-repository.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// StagedApp copies only the files of the app to a new folder (rule 2 of the
// macOS plan). These are package.json with four fields,
// dist/src/lucidio-app/, the files of dist/src/shared/ that the app imports,
// and assets/icons/.

/** A new folder for the staged app. Its parent folder is there, but the folder is not. */
function newFolder(t: TestContext): string {
  return join(TemporaryFolder.create(t), "app");
}

/** Asserts that StagedApp refuses the repository, or the other `version`, with a message that matches `message`, and writes nothing. */
function assertRefused(t: TestContext, repository: FakeRepository, message: RegExp, version?: string): void {
  const folder = newFolder(t);

  assert.throws(() => StagedApp.copy(repository.folder, folder, version), message);
  assert.equal(existsSync(folder), false, "StagedApp wrote the folder of a refused app");
}

test("copies package.json, the JavaScript files of the app, the shared files that the app imports, and the icons, and nothing else", (t) => {
  const repository = FakeRepository.create(t);

  const staged = StagedApp.copy(repository.folder, newFolder(t));

  const expected = [...FakeRepository.appFiles, "package.json"];
  assert.deepEqual(staged.files, expected);
  assert.deepEqual(FakeRepository.filesIn(staged.folder), expected);
  for (const file of FakeRepository.appFiles) {
    assert.deepEqual(readFileSync(join(staged.folder, file)), readFileSync(join(repository.folder, file)), file);
  }
});

test("the staged package.json has only the name, the version, the type and the main file, and the staged app has the version", (t) => {
  const staged = StagedApp.copy(FakeRepository.create(t).folder, newFolder(t));

  assert.deepEqual(JSON.parse(readFileSync(join(staged.folder, "package.json"), "utf8")), {
    name: "lucidio",
    version: "0.3.1",
    type: "module",
    main: "dist/src/lucidio-app/shell/main.js",
  });
  assert.equal(staged.version, "0.3.1");
});

test("refuses an app that imports a package, a module of Bun, or a module of Node without the prefix node:", (t) => {
  for (const specifier of ["left-pad", "bun:sqlite", "fs"]) {
    const repository = FakeRepository.create(t).write("dist/src/lucidio-app/shell/settings.js", `import x from "${specifier}";`);

    assertRefused(t, repository, new RegExp(`dist/src/lucidio-app/shell/settings\\.js imports ${specifier}\\. The app can import only Electron, the modules of Node with the prefix node: and its own files \\(rule 2\\)\\.`));
  }
});

test("refuses a shared file that imports a package", (t) => {
  const repository = FakeRepository.create(t).write("dist/src/shared/socket.js", 'export { WebSocket } from "ws";');

  assertRefused(t, repository, /dist\/src\/shared\/socket\.js imports ws\./);
});

test("refuses an import of the test relay, of a test or of a file outside of the repository", (t) => {
  for (const specifier of ["../../test-relay/relay-main.js", "../../../test/unit/settings.test.js", "/etc/hosts"]) {
    const repository = FakeRepository.create(t).write("dist/src/lucidio-app/capture/reader.js", `import "${specifier}";`);

    assertRefused(t, repository, new RegExp(`imports ${specifier.replaceAll(".", "\\.")}, which is not in dist/src/lucidio-app/ or dist/src/shared/`));
  }
});

test("refuses an import of a file that is not there", (t) => {
  const repository = FakeRepository.create(t).write("dist/src/lucidio-app/shell/settings.js", 'export { Names } from "../../shared/missing.js";');

  assertRefused(t, repository, /settings\.js imports \.\.\/\.\.\/shared\/missing\.js, which is not a file\./);
});

test("refuses a dynamic import and a require, because StagedApp finds the shared files only from the static imports", (t) => {
  for (const code of ['const names = await import("../../shared/names.js");', 'const pad = require("left-pad");']) {
    const repository = FakeRepository.create(t).write("dist/src/lucidio-app/shell/settings.js", code);

    assertRefused(t, repository, /settings\.js has a dynamic import or a require\./);
  }
});

test("refuses a file of the app that is not JavaScript, and a link in the app or in the icons", (t) => {
  assertRefused(t, FakeRepository.create(t).write("dist/src/lucidio-app/shell/main.js.map", "{}"), /main\.js\.map is not a JavaScript file\./);
  assertRefused(t, FakeRepository.create(t).link("dist/src/lucidio-app/shell/current.js", "main.js"), /current\.js is a link or another kind of file\. StagedApp copies only files and folders\./);
  assertRefused(t, FakeRepository.create(t).link("assets/icons/lucidio-tray.png", "lucidio-icon-512.png"), /lucidio-tray\.png is a link or another kind of file\./);
});

test("refuses a version that does not have three numbers, a type that is not module, and a main file that is not a file of the app", (t) => {
  const fields = FakeRepository.packageFields;
  for (const version of ["0.3", "0.3.1-beta.1", "v0.3.1", "0.03.1", 3]) {
    assertRefused(t, FakeRepository.create(t).withPackageFields({ ...fields, version }), /The version in package\.json must have three numbers, for example 0\.2\.0 \(rule 1\)\./);
  }
  assertRefused(t, FakeRepository.create(t).withPackageFields({ ...fields, type: "commonjs" }), /The type in package\.json must be "module"\./);
  assertRefused(t, FakeRepository.create(t).withPackageFields({ ...fields, name: "" }), /package\.json has no name\./);
  for (const main of ["dist/src/test-relay/relay-main.js", "dist/src/lucidio-app/shell/missing.js", undefined]) {
    assertRefused(t, FakeRepository.create(t).withPackageFields({ ...fields, main }), /The main file in package\.json must be a JavaScript file of dist\/src\/lucidio-app\//);
  }
});

test("another version takes the place of the version of package.json, for a second version of the same code in the install check (work item 5)", (t) => {
  const staged = StagedApp.copy(FakeRepository.create(t).folder, newFolder(t), "0.3.2");

  assert.equal(staged.version, "0.3.2");
  assert.equal(JSON.parse(readFileSync(join(staged.folder, "package.json"), "utf8")).version, "0.3.2");
});

test("refuses another version that does not have three numbers, also when package.json has a correct version", (t) => {
  for (const version of ["0.3", "0.3.2-beta.1", "v0.3.2", "0.03.2", ""]) {
    assertRefused(t, FakeRepository.create(t), /The other version must have three numbers, for example 0\.2\.0 \(rule 1\)\./, version);
  }
});

test("refuses a folder that is already there, and does not change it", (t) => {
  const folder = newFolder(t);
  mkdirSync(folder);

  assert.throws(() => StagedApp.copy(FakeRepository.create(t).folder, folder), { code: "EEXIST" });
  assert.deepEqual(FakeRepository.filesIn(folder), []);
});
