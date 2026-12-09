import assert from "node:assert/strict";
import { test } from "node:test";
import type { FuseState } from "../../src/macos-release/app-fuses.ts";
import { ReleaseChecks } from "../../src/macos-release/release-checks.ts";
import { FakeAsarContent } from "../fixtures/macos-release/fake-asar-content.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";
import { FakeFuseWire } from "../fixtures/macos-release/fake-fuse-wire.ts";
import { FakeReleaseBuild } from "../fixtures/macos-release/fake-release-build.ts";
import { FuseTables } from "../fixtures/macos-release/fuse-tables.ts";
import { ReleaseFiles } from "../fixtures/macos-release/release-files.ts";

// The release checks of rule 16 of the macOS plan, with a fake app.asar, a
// fake fuse wire and fake commands. The tests of SignatureChecks and
// PackageChecks have the other cases of the checks of the signature and of
// the package.

/** The files of a small staged app, sorted. */
const stagedFiles = ["assets/icons/lucidio.icns", "dist/src/lucidio-app/shell/main.js", "dist/src/shared/keyed-placeholder-names.js", "package.json"];

/** The value of each fuse of Electron 45 in rule 3 of the macOS plan. */
const ruleThree = FuseTables.ruleThree;

/** A text for each file. */
function contentOf(files: readonly string[]): Record<string, string> {
  return Object.fromEntries(files.map((file) => [file, `The content of ${file}.`]));
}

/** The hash of the header of app.asar in the real Info.plist of the fake build (`plutil-info-plist.json`). */
const realHeaderSha256 = "4fe634107393ca53bcc1896032d719d77bc6ae2ea1fa5e8306c6412689d507ee";

/** The checks of an app.asar with these files, and with the fuses of rule 3. */
function checksOf(archive: FakeAsarContent): ReleaseChecks {
  return new ReleaseChecks(archive, new FakeFuseWire(ruleThree), new FakeCommands());
}

/** The checks of an app.asar with the staged files, and with these fuses. */
function checksWithFuses(fuses: Readonly<Record<string, FuseState>>): ReleaseChecks {
  return new ReleaseChecks(FakeAsarContent.withFiles(contentOf(stagedFiles)), new FakeFuseWire(fuses), new FakeCommands());
}

/** The checks of the fake build, whose app.asar has the staged files and this hash of its header. */
function buildChecks(build: FakeReleaseBuild, headerSha256 = realHeaderSha256): ReleaseChecks {
  return new ReleaseChecks(FakeAsarContent.withFiles(contentOf(stagedFiles)).withHeaderSha256(headerSha256), new FakeFuseWire(ruleThree), build.commands);
}

/** Makes plutil give this Info.plist for the fake build: the real one, with `change` applied. */
function answerInfoPlist(build: FakeReleaseBuild, change: (plist: Record<string, unknown>) => void): void {
  const plist = JSON.parse(ReleaseFiles.toolOutput("plutil-info-plist.json")) as Record<string, unknown>;
  change(plist);
  build.commands.answer((program) => (program === "plutil" ? { stdout: JSON.stringify(plist) } : undefined));
}

test("a good build passes each release check of stage A, and the checks of the hardened runtime do not run", async (t) => {
  const build = FakeReleaseBuild.make(t);

  const results = await buildChecks(build).run({ app: build.app, packagePath: build.packagePath, version: build.version, stagedFiles });

  assert.deepEqual(
    results.map((result) => [result.name, result.passed, result.problems]),
    [
      ["Info.plist has the bundle ID, the versions, the minimum macOS and the hash of app.asar (rule 16)", true, []],
      ["app.asar has only the files of the staged app (rule 2)", true, []],
      ["each fuse has its value of rule 3", true, []],
      ["app.asar has no address of the download page (rule 5)", true, []],
      ["the app passes codesign --verify --deep --strict (rule 16)", true, []],
      ["each binary has an ad hoc signature (rules 6 and 16)", true, []],
      ["each binary has the entitlements of rule 6", true, []],
      ["the package has no signature (stage A, rule 16)", true, []],
      ["the package has the two component packages of rule 9", true, []],
      ["the app component has the properties and the payload of rule 9", true, []],
      ["the policy folder component has the properties and the payload of rule 9", true, []],
      ["only the policy folder component has a script, postinstall, with the text of PolicyFolderScript and the mode 755 (rule 9, decision I19)", true, []],
    ],
  );
});

test("the Info.plist check refuses another bundle ID, other versions and another minimum macOS", async (t) => {
  const build = FakeReleaseBuild.make(t);
  answerInfoPlist(build, (plist) => {
    plist.CFBundleIdentifier = "com.github.Electron";
    plist.CFBundleShortVersionString = "0.2.0";
    delete plist.CFBundleVersion;
    plist.LSMinimumSystemVersion = "12.0";
  });

  const result = await buildChecks(build).infoPlist(build.app, build.version);

  assert.deepEqual(result.problems, [
    'Info.plist has CFBundleIdentifier "com.github.Electron". The app needs "ai.lucidio.app".',
    'Info.plist has CFBundleShortVersionString "0.2.0". The app needs "0.1.0".',
    'Info.plist does not have CFBundleVersion. The app needs "0.1.0".',
    'Info.plist has LSMinimumSystemVersion "12.0". The app needs "13.0".',
  ]);
});

test("the Info.plist check refuses a hash of app.asar that is not the hash of its header, and an Info.plist with no hash", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const otherHeader = "0".repeat(64);

  const otherHash = await buildChecks(build, otherHeader).infoPlist(build.app, build.version);
  answerInfoPlist(build, (plist) => {
    delete plist.ElectronAsarIntegrity;
  });
  const noHash = await buildChecks(build).infoPlist(build.app, build.version);

  assert.deepEqual(otherHash.problems, [
    `Info.plist has ElectronAsarIntegrity {"Resources/app.asar":{"hash":"${realHeaderSha256}","algorithm":"SHA256"}}. The app needs {"Resources/app.asar":{"algorithm":"SHA256","hash":"${otherHeader}"}}.`,
  ]);
  assert.deepEqual(noHash.problems, [`Info.plist does not have ElectronAsarIntegrity. The app needs {"Resources/app.asar":{"algorithm":"SHA256","hash":"${realHeaderSha256}"}}.`]);
});

test("the Info.plist check gives the error of plutil when it cannot read Info.plist", async (t) => {
  const build = FakeReleaseBuild.make(t);
  build.commands.answer((program) => (program === "plutil" ? { exitCode: 1, stderr: ReleaseFiles.toolOutput("plutil-info-plist-missing.txt") } : undefined));

  const result = await buildChecks(build).infoPlist(build.app, build.version);

  assert.deepEqual(result.problems, ["plutil cannot read Info.plist: /tmp/lucidio-release/Lucidio.app/Contents/Info.plist: (The file \u201cInfo.plist\u201d couldn\u2019t be opened because there is no such file.)"]);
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
