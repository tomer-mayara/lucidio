import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { InstalledElectron } from "../../src/macos-release/installed-electron.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// InstalledElectron reads the version, the checksums and the path of the
// program of the Electron package in node_modules. AppPackager makes the app
// with this version, and @electron/packager checks the Electron ZIP file with
// these checksums. `bun run app` starts this program, or on a Mac a copy of
// its app (rule 25 of the macOS plan).

/** A checksums.json with a test SHA-256 for the ZIP file of Electron 45.5.0 for macOS on Apple silicon. */
const checksums = { "electron-v45.5.0-darwin-arm64.zip": "0123456789abcdef".repeat(4) };

/** The path.txt of the Electron package for macOS: the path of the program in the folder dist/ of the package. */
const macOSProgram = "Electron.app/Contents/MacOS/Electron";

/** A repository whose node_modules/electron has this package.json, this checksums.json and this path.txt. */
function repositoryWith(t: TestContext, packageFields: object, checksumsText: string, programText = macOSProgram): string {
  const repository = TemporaryFolder.create(t);
  const electron = join(repository, "node_modules", "electron");
  mkdirSync(electron, { recursive: true });
  writeFileSync(join(electron, "package.json"), JSON.stringify(packageFields));
  writeFileSync(join(electron, "checksums.json"), checksumsText);
  writeFileSync(join(electron, "path.txt"), programText);
  return repository;
}

test("reads the version and the checksums of the Electron package in node_modules", (t) => {
  const electron = InstalledElectron.read(repositoryWith(t, { name: "electron", version: "45.5.0" }, JSON.stringify(checksums)));

  assert.equal(electron.version, "45.5.0");
  assert.deepEqual(electron.checksums, checksums);
});

test("refuses a package.json with no version or with a version that is not a version of Electron", (t) => {
  for (const fields of [{ name: "electron" }, { name: "electron", version: "latest" }, { name: "electron", version: 45 }]) {
    assert.throws(() => InstalledElectron.read(repositoryWith(t, fields, JSON.stringify(checksums))), /node_modules\/electron\/package\.json has no version of Electron\./);
  }
});

test("refuses checksums that are not SHA-256 values in lowercase hex digits", (t) => {
  for (const text of ["[]", "null", JSON.stringify({ "electron-v45.5.0-darwin-arm64.zip": "abc" }), JSON.stringify({ "electron-v45.5.0-darwin-arm64.zip": "A".repeat(64) })]) {
    assert.throws(() => InstalledElectron.read(repositoryWith(t, { name: "electron", version: "45.5.0" }, text)), /node_modules\/electron\/checksums\.json must give a SHA-256 in lowercase hex digits for each file\./);
  }
});

test("gives the path of the Electron program: the path of path.txt in the folder dist/ of the package", (t) => {
  for (const programText of [macOSProgram, "electron", "electron.exe"]) {
    const repository = repositoryWith(t, { name: "electron", version: "45.5.0" }, JSON.stringify(checksums), programText);

    assert.equal(InstalledElectron.read(repository).program, join(repository, "node_modules", "electron", "dist", programText), programText);
  }
});

test("refuses a path.txt that does not give a path in the folder dist/ of the package", (t) => {
  for (const programText of ["", "/usr/local/bin/electron", "../electron", "Electron.app/../../electron", "Electron.app//Contents", "electron\n", "..\\electron.exe"]) {
    assert.throws(
      () => InstalledElectron.read(repositoryWith(t, { name: "electron", version: "45.5.0" }, JSON.stringify(checksums), programText)),
      /node_modules\/electron\/path\.txt must give the path of the Electron program in node_modules\/electron\/dist\/\./,
      JSON.stringify(programText),
    );
  }
});
