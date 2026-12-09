import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { CheckResult } from "../../src/macos-release/check-result.ts";
import type { BuiltPackage } from "../../src/macos-release/package-build.ts";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { InstallCheckPackages, type PackageMaker } from "../fixtures/macos-install-check/install-check-packages.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";

// The two packages of the install check (work item 5 of the macOS plan):
// version 1 with the version of package.json, and version 2 with the next
// patch version, from the same code. Both pass the release checks.

const out = "/private/tmp/item5-packages";

/** Makes a package file in the fake file system for each call, with the release checks of the test. */
class FakeMaker implements PackageMaker {
  readonly calls: [string, string | undefined][] = [];

  constructor(
    private readonly files: FakeInstallCheckFiles,
    private readonly results: (version: string) => CheckResult[] = () => [new CheckResult("the app passes codesign --verify --deep --strict (rule 16)", [])],
  ) {}

  make(folder: string, version?: string): Promise<BuiltPackage> {
    this.calls.push([folder, version]);
    const built = version ?? "0.1.0";
    const packagePath = `${folder}/Lucidio-${built}.pkg`;
    this.files.file(packagePath, `package ${built}`, { owner: 501, size: 1000 });
    return Promise.resolve({ app: `${folder}/Lucidio-darwin-arm64/Lucidio.app`, packagePath, version: built, results: this.results(built) });
  }
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

test("builds version 1 with the version of package.json and version 2 with the next patch version, puts both packages in the folder, and writes SHA256SUMS", async () => {
  const files = new FakeInstallCheckFiles().folder("/private/tmp", { mode: 0o1777 });
  const maker = new FakeMaker(files);
  const output = new RecordingLines();

  assert.equal(await new InstallCheckPackages({ maker, files, console: output, version: "0.1.0" }).make(out), 0);

  assert.deepEqual(maker.calls, [
    [`${out}/0.1.0`, undefined],
    [`${out}/0.1.1`, "0.1.1"],
  ]);
  assert.equal(files.textOf(`${out}/Lucidio-0.1.0.pkg`), "package 0.1.0");
  assert.equal(files.textOf(`${out}/Lucidio-0.1.1.pkg`), "package 0.1.1");
  assert.equal(files.textOf(`${out}/SHA256SUMS`), `${sha256("package 0.1.0")}  Lucidio-0.1.0.pkg\n${sha256("package 0.1.1")}  Lucidio-0.1.1.pkg\n`);
  assert.match(output.text, /^Passed: the app passes codesign --verify --deep --strict \(rule 16\)$/m);
  assert.match(output.text, new RegExp(`^Version 2: ${out}/Lucidio-0\\.1\\.1\\.pkg, SHA-256 ${sha256("package 0.1.1")}\\.$`, "m"));
});

test("stops with the exit code 1 when a release check of version 1 fails, and does not build version 2", async () => {
  const files = new FakeInstallCheckFiles().folder("/private/tmp", { mode: 0o1777 });
  const maker = new FakeMaker(files, () => [new CheckResult("each fuse has its value of rule 3", ["RunAsNode is on."])]);
  const output = new RecordingLines();

  assert.equal(await new InstallCheckPackages({ maker, files, console: output, version: "0.1.0" }).make(out), 1);

  assert.equal(maker.calls.length, 1);
  assert.match(output.text, /^FAILED: each fuse has its value of rule 3\n {2}RunAsNode is on\.$/m);
  assert.match(output.text, /^A release check of version 0\.1\.0 found a problem\. Do not use the packages\.$/m);
  assert.equal(files.facts(`${out}/SHA256SUMS`), undefined);
});

test("refuses a folder that has an entry, and builds nothing", async () => {
  const files = new FakeInstallCheckFiles().folder(out, { owner: 501 }).file(`${out}/Lucidio-0.1.0.pkg`, "old");
  const maker = new FakeMaker(files);
  const output = new RecordingLines();

  assert.equal(await new InstallCheckPackages({ maker, files, console: output, version: "0.1.0" }).make(out), 1);

  assert.deepEqual(maker.calls, []);
  assert.match(output.text, /^The folder \/private\/tmp\/item5-packages has entries\. Give a new folder\.$/m);
});

test("the next version adds 1 to the patch number, and refuses a version that does not have three numbers", () => {
  assert.equal(InstallCheckPackages.nextVersion("0.1.0"), "0.1.1");
  assert.equal(InstallCheckPackages.nextVersion("1.2.9"), "1.2.10");
  assert.throws(() => InstallCheckPackages.nextVersion("0.1"), /The version of package\.json must have three numbers/);
});

test("reads the absolute path of the option --out, and refuses another argument", () => {
  assert.equal(InstallCheckPackages.outFolder(["--out", out]), out);
  assert.equal(InstallCheckPackages.outFolder([`--out=${out}`]), out);
  for (const args of [[], ["--out", "packages"], ["--out"], ["--out", out, "x"], ["--version", "0.1.1"]]) {
    assert.throws(() => InstallCheckPackages.outFolder(args), /Give the option --out with the absolute path of a new or empty folder\./);
  }
});
