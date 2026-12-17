import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppFuses } from "../../src/macos-release/app-fuses.ts";
import { AsarArchive } from "../../src/macos-release/asar-archive.ts";
import type { CheckResult } from "../../src/macos-release/check-result.ts";
import { CommandRunner } from "../../src/macos-release/command-runner.ts";
import { ReleaseChecks } from "../../src/macos-release/release-checks.ts";
import { StagedApp } from "../../src/macos-release/staged-app.ts";
import { CodesignTool } from "../fixtures/macos-release/codesign-tool.ts";
import { ElectronAppCopy } from "../fixtures/macos-release/electron-app-copy.ts";
import { MacosTestBuild } from "../fixtures/macos-release/macos-test-build.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// ReleaseChecks runs plutil, codesign, pkgutil and lsbom of macOS (rule 16 of
// the macOS plan). These tests run the checks with the real tools on the app
// and the package that `bun run test:macos` made, and on changed copies of
// the app. They never start the app, and never install the package.

/** Only `bun run test:macos` gives the app and the package. */
const skip = MacosTestBuild.app() === undefined ? `Only bun run test:macos gives the app and the package, in ${MacosTestBuild.appVariable} and ${MacosTestBuild.packageVariable}.` : false;

/** The name of the check with codesign --verify. */
const verifyCheck = "the app passes codesign --verify --deep --strict (rule 16)";

/** The name of the check of the entitlements. */
const entitlementsCheck = "each binary has the entitlements of rule 6";

/** Runs the release checks with the real tools on `app` and on the package of `bun run test:macos`. */
async function checksOf(t: TestContext, app: string): Promise<CheckResult[]> {
  // The files and the version of the staged app, as `bun run test:macos` staged them from the same build.
  const staged = StagedApp.copy(RepositoryFolder.path(), join(TemporaryFolder.create(t), "app"));
  const checks = new ReleaseChecks(AsarArchive.open(join(app, "Contents", "Resources", "app.asar")), new AppFuses(app), new CommandRunner());
  return checks.run({ app, packagePath: MacosTestBuild.packagePath() ?? "", version: staged.version, stagedFiles: staged.files });
}

/** The names of the checks that failed. */
function failedChecks(results: readonly CheckResult[]): string[] {
  return results.filter((result) => !result.passed).map((result) => result.name);
}

/** The problems of the check with the name `name`. */
function problemsOf(results: readonly CheckResult[], name: string): readonly string[] {
  const result = results.find((item) => item.name === name);
  assert.ok(result !== undefined, `No check has the name "${name}".`);
  return result.problems;
}

test("each release check of stage A passes on the app and the package of bun run test:macos", { skip }, async (t) => {
  const results = await checksOf(t, MacosTestBuild.app() ?? "");

  assert.deepEqual(
    results.filter((result) => !result.passed).map((result) => result.report()),
    [],
  );
});

test("app.asar contains the ChatGPT and Claude title bar logos from the build", { skip }, () => {
  const archive = AsarArchive.open(join(MacosTestBuild.app() ?? "", "Contents", "Resources", "app.asar"));
  const file = "dist/src/lucidio-app/shell/service-logos.js";
  assert.ok(archive.entries().some((entry) => entry.path === file && !entry.unpacked), `Missing ${file} in app.asar.`);
  const logos = Buffer.from(archive.read(file));
  assert.ok(logos.includes("M11.248 18.25q-.825 0-1.568-.314"), "Missing ChatGPT SVG path.");
  assert.ok(logos.includes("m19.6 66.5 19.7-11 .3-1-.3-.5h-1"), "Missing Claude SVG path.");
  assert.deepEqual(logos, readFileSync(RepositoryFolder.path(file)));
});

test("the check with codesign --verify finds a changed file in a copy of the app", { skip }, async (t) => {
  const app = ElectronAppCopy.of(t, MacosTestBuild.app() ?? "");
  appendFileSync(join(app, "Contents", "Resources", "electron.icns"), "changed");

  const results = await checksOf(t, app);

  assert.deepEqual(failedChecks(results), [verifyCheck]);
  const problems = problemsOf(results, verifyCheck);
  assert.equal(problems[0], "codesign --verify --deep --strict ended with the exit code 1.");
  assert.ok(
    problems.some((line) => line.startsWith("file modified: ") && line.endsWith("/Contents/Resources/electron.icns")),
    problems.join("\n"),
  );
});

test("the check of the entitlements finds an entitlement that rule 6 forbids in a copy of the app", { skip }, async (t) => {
  const app = ElectronAppCopy.of(t, MacosTestBuild.app() ?? "");
  const entitlements = join(TemporaryFolder.create(t), "forbidden.plist");
  writeFileSync(
    entitlements,
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>com.apple.security.cs.allow-dyld-environment-variables</key><true/></dict></plist>\n',
  );
  CodesignTool.sign(join(app, "Contents", "Frameworks", "Lucidio Helper.app"), entitlements);

  const results = await checksOf(t, app);

  assert.deepEqual(problemsOf(results, entitlementsCheck), [
    "Contents/Frameworks/Lucidio Helper.app/Contents/MacOS/Lucidio Helper has com.apple.security.cs.allow-dyld-environment-variables, which rule 6 forbids.",
  ]);
});
