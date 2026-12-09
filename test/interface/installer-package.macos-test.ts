import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { CommandRunner } from "../../src/macos-release/command-runner.ts";
import { InstallerPackage } from "../../src/macos-release/installer-package.ts";
import { PolicyFolderScript } from "../../src/macos-release/policy-folder-script.ts";
import { PackageTool } from "../fixtures/macos-release/package-tool.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// InstallerPackage makes the package with pkgbuild, pkgutil and productbuild
// of macOS (rule 9 of the macOS plan). This test makes a package from a small
// app. Thus it needs macOS. It runs in `bun run test:macos`, not in
// `bun run check`. It never installs the package.

/** The test needs the tools of macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs macOS." };

/** A small Lucidio.app in a new folder: an Info.plist with the bundle ID of Lucidio, and an executable. */
function smallApp(t: TestContext): string {
  const app = join(TemporaryFolder.create(t), "Lucidio.app");
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  const keys = { CFBundleIdentifier: "ai.lucidio.app", CFBundleName: "Lucidio", CFBundleExecutable: "Lucidio", CFBundlePackageType: "APPL", CFBundleShortVersionString: "0.3.1", CFBundleVersion: "0.3.1" };
  const entries = Object.entries(keys).map(([key, value]) => `<key>${key}</key><string>${value}</string>`);
  writeFileSync(join(app, "Contents", "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${entries.join("")}</dict></plist>\n`);
  writeFileSync(join(app, "Contents", "MacOS", "Lucidio"), "#!/bin/sh\nexit 0\n");
  for (const folder of [app, join(app, "Contents"), join(app, "Contents", "MacOS")]) chmodSync(folder, 0o755);
  chmodSync(join(app, "Contents", "Info.plist"), 0o644);
  chmodSync(join(app, "Contents", "MacOS", "Lucidio"), 0o755);
  return app;
}

/** The entries of a payload with no entry `._<name>`. pkgbuild puts the extended attributes of a file in such an entry. */
function withoutAppleDouble(entries: readonly string[]): string[] {
  return entries.filter((entry) => !/(^|\/)\._[^/]*\t/.test(entry));
}

test("makes Lucidio-<version>.pkg with the two component packages of rule 9, the postinstall script of the policy folder and no signature", macOSOnly, async (t) => {
  const out = TemporaryFolder.create(t);

  const path = await new InstallerPackage(new CommandRunner()).make(smallApp(t), "0.3.1", out);

  assert.equal(path, join(out, "Lucidio-0.3.1.pkg"));
  const pkg = new PackageTool(path, TemporaryFolder.create(t));
  await t.test("the archive has the distribution file and the two component packages, and only the policy folder component has scripts", () => {
    assert.deepEqual(pkg.members(), [
      "Distribution",
      "app.pkg",
      "app.pkg/Bom",
      "app.pkg/PackageInfo",
      "app.pkg/Payload",
      "policy-folder.pkg",
      "policy-folder.pkg/Bom",
      "policy-folder.pkg/PackageInfo",
      "policy-folder.pkg/Payload",
      "policy-folder.pkg/Scripts",
    ]);
  });
  await t.test("productbuild keeps the rules of the distribution file", () => {
    const distribution = pkg.text("Distribution");
    for (const rule of [
      '<product id="ai.lucidio.app" version="0.3.1"/>',
      '<options customize="never" require-scripts="false" hostArchitectures="arm64"/>',
      '<domains enable_anywhere="false" enable_currentUserHome="false" enable_localSystem="true"/>',
      '<os-version min="13.0"/>',
      '<app id="ai.lucidio.app"/>',
    ]) {
      assert.ok(distribution.includes(rule), `${rule} is not in:\n${distribution}`);
    }
  });
  await t.test("the app component puts Lucidio.app in /Applications with root and wheel, and gives no owner and no mode to /Applications", () => {
    assert.deepEqual(withoutAppleDouble(pkg.payload("app.pkg")), [
      ".\t0\t0/0",
      "./Lucidio.app\t40755\t0/0",
      "./Lucidio.app/Contents\t40755\t0/0",
      "./Lucidio.app/Contents/Info.plist\t100644\t0/0",
      "./Lucidio.app/Contents/MacOS\t40755\t0/0",
      "./Lucidio.app/Contents/MacOS/Lucidio\t100755\t0/0",
    ]);
  });
  await t.test("the app component is not relocatable, has no version check, a strict bundle ID and the action upgrade (rule 9)", () => {
    const packageInfo = pkg.text("app.pkg/PackageInfo");
    for (const property of [
      /identifier="ai\.lucidio\.app\.pkg\.app"/,
      /version="0\.3\.1"/,
      /install-location="\/Applications"/,
      /auth="root"/,
      /relocatable="false"/,
      /<relocate\/>/,
      /<bundle-version\/>/,
      /<strict-identifier>\s*<bundle id="ai\.lucidio\.app"\/>\s*<\/strict-identifier>/,
      /<upgrade-bundle>\s*<bundle id="ai\.lucidio\.app"\/>\s*<\/upgrade-bundle>/,
    ]) {
      assert.match(packageInfo, property);
    }
    assert.doesNotMatch(packageInfo, /<scripts/);
  });
  await t.test("the policy folder component makes only the folder, with root, wheel and 755, and says overwrite-permissions", () => {
    assert.deepEqual(pkg.payload("policy-folder.pkg"), [".\t40755\t0/0"]);
    const packageInfo = pkg.text("policy-folder.pkg/PackageInfo");
    for (const property of [/identifier="ai\.lucidio\.app\.pkg\.policy-folder"/, /install-location="\/Library\/Application Support\/Lucidio"/, /overwrite-permissions="true"/, /auth="root"/]) {
      assert.match(packageInfo, property);
    }
  });
  await t.test("the policy folder component has only the script postinstall, with the text of PolicyFolderScript and the mode 755, and its PackageInfo names only that script (decision I19)", () => {
    const scripts = pkg.scriptsFolder("policy-folder.pkg");
    // pkgbuild adds ._postinstall when the script has an extended attribute, for example com.apple.provenance.
    assert.deepEqual(
      readdirSync(scripts).filter((name) => name !== "._postinstall"),
      ["postinstall"],
    );
    assert.equal(readFileSync(join(scripts, "postinstall"), "utf8"), PolicyFolderScript.text);
    assert.equal(statSync(join(scripts, "postinstall")).mode & 0o7777, 0o755);
    assert.match(pkg.text("policy-folder.pkg/PackageInfo"), /<scripts>\s*<postinstall file="\.\/postinstall" timeout="600"\/>\s*<\/scripts>/);
  });
  await t.test("the package has no signature (stage A)", () => {
    assert.match(pkg.signature(), /Status: no signature/);
  });
});
