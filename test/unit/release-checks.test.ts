import assert from "node:assert/strict";
import { test } from "node:test";
import type { FuseState } from "../../src/macos-release/app-fuses.ts";
import { ReleaseChecks } from "../../src/macos-release/release-checks.ts";
import { FakeAsarContent } from "../fixtures/macos-release/fake-asar-content.ts";
import { FakeFuseWire } from "../fixtures/macos-release/fake-fuse-wire.ts";
import { FuseTables } from "../fixtures/macos-release/fuse-tables.ts";

// The release checks of rules 2, 3 and 5 of the macOS plan, with a fake
// app.asar and a fake fuse wire. Work item 4 adds the other checks of rule 16.

/** The files of a small staged app, sorted. */
const stagedFiles = ["assets/icons/lucidio.icns", "dist/src/lucidio-app/shell/main.js", "dist/src/shared/keyed-placeholder-names.js", "package.json"];

/** The value of each fuse of Electron 45 in rule 3 of the macOS plan. */
const ruleThree = FuseTables.ruleThree;

/** A text for each file. */
function contentOf(files: readonly string[]): Record<string, string> {
  return Object.fromEntries(files.map((file) => [file, `The content of ${file}.`]));
}

/** The checks of an app.asar with these files, and with the fuses of rule 3. */
function checksOf(archive: FakeAsarContent): ReleaseChecks {
  return new ReleaseChecks(archive, new FakeFuseWire(ruleThree));
}

/** The checks of an app.asar with the staged files, and with these fuses. */
function checksWithFuses(fuses: Readonly<Record<string, FuseState>>): ReleaseChecks {
  return new ReleaseChecks(FakeAsarContent.withFiles(contentOf(stagedFiles)), new FakeFuseWire(fuses));
}

test("an app.asar with only the staged files, the fuses of rule 3 and no address of the download page passes each check", async () => {
  const results = await checksOf(FakeAsarContent.withFiles(contentOf(stagedFiles))).run(stagedFiles);

  assert.deepEqual(
    results.map((result) => [result.name, result.passed, result.problems]),
    [
      ["app.asar has only the files of the staged app (rule 2)", true, []],
      ["each fuse has its value of rule 3", true, []],
      ["app.asar has no address of the download page (rule 5)", true, []],
    ],
  );
});

test("the file check refuses a file that the staged app does not have, and finds each staged file that app.asar does not have", () => {
  const files = [...stagedFiles.filter((file) => file !== "dist/src/shared/keyed-placeholder-names.js"), "dist/test/unit/policy.test.js", "node_modules/left-pad/index.js"];

  const result = checksOf(FakeAsarContent.withFiles(contentOf(files))).asarFiles(stagedFiles);

  assert.equal(result.passed, false);
  assert.deepEqual(result.problems, [
    "app.asar has dist/test/unit/policy.test.js, which is not a file of the staged app.",
    "app.asar has node_modules/left-pad/index.js, which is not a file of the staged app.",
    "app.asar does not have dist/src/shared/keyed-placeholder-names.js of the staged app.",
  ]);
});

test("the file check refuses a link, and a file whose content is outside of app.asar", () => {
  const archive = FakeAsarContent.withFiles(contentOf(["assets/icons/lucidio.icns", "dist/src/shared/keyed-placeholder-names.js"]))
    .addUnpackedFile("dist/src/lucidio-app/shell/main.js", "console.log(1);")
    .addLink("package.json");

  assert.deepEqual(checksOf(archive).asarFiles(stagedFiles).problems, [
    "dist/src/lucidio-app/shell/main.js is not in app.asar: its content is in app.asar.unpacked/.",
    "package.json in app.asar is a link.",
  ]);
});

test("the fuse check refuses each fuse that does not have its value of rule 3", async () => {
  for (const [name, state] of Object.entries(ruleThree)) {
    const other = state === "on" ? "off" : "on";

    const result = await checksWithFuses({ ...ruleThree, [name]: other }).fuseValues();

    assert.equal(result.passed, false, name);
    assert.deepEqual(result.problems, [`The fuse ${name} is ${other}. Rule 3 sets it ${state}.`]);
  }
});

test("the fuse check refuses a removed fuse, a missing fuse and a fuse that rule 3 does not set", async () => {
  const fuses = Object.fromEntries(Object.entries(ruleThree).filter(([name]) => name !== "WasmTrapHandlers"));

  const result = await checksWithFuses({ ...fuses, RunAsNode: "removed", OnlyLoadAppFromAsar: "unknown", "number 9": "on" }).fuseValues();

  assert.deepEqual(result.problems, [
    "The fuse RunAsNode is removed. Rule 3 sets it off.",
    "The fuse OnlyLoadAppFromAsar is unknown. Rule 3 sets it on.",
    "The Electron binary does not have the fuse WasmTrapHandlers.",
    "The Electron binary has the fuse number 9, which rule 3 does not set.",
  ]);
});

test("the download page check finds an address of the releases repository or a GitHub Pages host in each file, also in capital letters and in binary data", () => {
  const archive = FakeAsarContent.withFiles({
    ...contentOf(stagedFiles),
    "dist/src/lucidio-app/shell/main.js": 'await fetch("https://api.github.com/repos/example-owner/lucidio-releases/releases/latest");',
    "dist/src/shared/keyed-placeholder-names.js": 'const page = "https://" + owner + ".GitHub.IO/";',
    "package.json": '{ "homepage": "https://github.com/Example-Owner/Lucidio-Releases" }',
    "assets/icons/lucidio.icns": new Uint8Array([0, 255, ...new TextEncoder().encode("example-owner.github.io"), 1]),
  });

  assert.deepEqual(checksOf(archive).noDownloadPage().problems, [
    "assets/icons/lucidio.icns has the address example-owner.github.io of the download page.",
    "dist/src/lucidio-app/shell/main.js has the address api.github.com/repos/example-owner/lucidio-releases of the download page.",
    "dist/src/shared/keyed-placeholder-names.js has the address .GitHub.IO of the download page.",
    "package.json has the address github.com/Example-Owner/Lucidio-Releases of the download page.",
  ]);
});

test("the download page check accepts other addresses on GitHub and on other hosts, and does not read a link", () => {
  const archive = FakeAsarContent.withFiles({
    ...contentOf(stagedFiles),
    "dist/src/lucidio-app/shell/main.js": 'const addresses = ["https://chatgpt.com/", "https://github.com/electron/electron/releases", "https://docs.github.com/", "lucidio-release", "example.github.iom"];',
  }).addLink("dist/src/lucidio-app/shell/current.js");

  assert.deepEqual(checksOf(archive).noDownloadPage().problems, []);
});
