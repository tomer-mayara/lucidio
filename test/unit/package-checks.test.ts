import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PackageChecks } from "../../src/macos-release/package-checks.ts";
import { PolicyFolderScript } from "../../src/macos-release/policy-folder-script.ts";
import { FakeReleaseBuild } from "../fixtures/macos-release/fake-release-build.ts";
import { ReleaseFiles } from "../fixtures/macos-release/release-files.ts";

// The package checks of rules 9 and 16 of the macOS plan, with the real
// outputs of pkgutil and lsbom for a fake build. Stage A has no signature.
// Only the policy folder component has a script (decision I19).

/** The names of the results of the package checks, in their order. */
const names = [
  "the package has no signature (stage A, rule 16)",
  "the package has the two component packages of rule 9",
  "the app component has the properties and the payload of rule 9",
  "the policy folder component has the properties and the payload of rule 9",
  "only the policy folder component has a script, postinstall, with the text of PolicyFolderScript and the mode 755 (rule 9, decision I19)",
];

/** The form of the scripts in the PackageInfo of the policy folder component, as pkgbuild writes it for one postinstall script. */
const postinstallOnly = '<scripts><postinstall file="./postinstall" timeout="600"/></scripts>';

/** The real PackageInfo of the app component, with `change` applied. */
function appPackageInfo(change: (text: string) => string): string {
  return change(ReleaseFiles.toolOutput("package-info-app.xml"));
}

/** The real PackageInfo of the policy folder component, with `change` applied. */
function policyFolderPackageInfo(change: (text: string) => string): string {
  return change(ReleaseFiles.toolOutput("package-info-policy-folder.xml"));
}

test("a package with no signature, two component packages, the payload of the app and the script of the policy folder passes each package check", async (t) => {
  const build = FakeReleaseBuild.make(t);

  const results = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(
    results.map((result) => [result.name, result.passed, result.problems]),
    names.map((name) => [name, true, []]),
  );
});

test("notes the entries ._<name> of the app payload, and does not fail for them", async (t) => {
  const build = FakeReleaseBuild.make(t);

  const [, , app] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.equal(app.passed, true);
  assert.deepEqual(app.notes, [
    "The payload has 3 entries ._<name>, for example ./._Lucidio.app. pkgbuild puts the extended attributes of a file in them, for example com.apple.provenance, and the signatures that osx-sign gives to the files that are not Mach-O. The check does not fail for them. The installer puts them back as extended attributes (fact M15).",
  ]);
});

test("notes the file ._postinstall in the scripts of the policy folder component, and does not fail for it", async (t) => {
  const build = FakeReleaseBuild.make(t);

  const [, , , , scripts] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.equal(scripts.passed, true);
  assert.deepEqual(scripts.notes, [
    "The scripts of policy-folder.pkg also have ._postinstall. pkgbuild puts the extended attributes of the script in this file, for example com.apple.provenance. The installer runs only preinstall and postinstall (man pkgbuild). Thus the check does not fail for this file.",
  ]);
});

test("the signature check refuses a package with a signature", async (t) => {
  const build = FakeReleaseBuild.make(t);
  // Not a real output: the form of the output of pkgutil for a signed package. Lucidio has no Apple account yet (decision I8).
  const signed = 'Package "Lucidio-0.1.0.pkg":\n   Status: signed by a developer certificate issued by Apple for distribution\n';
  build.commands.answer((program, args) => (program === "pkgutil" && args[0] === "--check-signature" ? { stdout: signed } : undefined));

  const [signature] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(signature.problems, ['pkgutil --check-signature gives "Status: signed by a developer certificate issued by Apple for distribution". A package of stage A has no signature.']);
});

test("the signature check refuses an output of pkgutil with no status", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const missing = ReleaseFiles.toolOutput("pkgutil-check-signature-missing.txt");
  build.commands.answer((program, args) => (program === "pkgutil" && args[0] === "--check-signature" ? { exitCode: 1, stderr: missing } : undefined));

  const [signature] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(signature.problems, ["pkgutil --check-signature gives no status. It ended with the exit code 1. Package does not exist: /tmp/lucidio-release/Lucidio-0.1.0.pkg"]);
});

test("stops with an error when pkgutil cannot open the package", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const error = ReleaseFiles.toolOutput("pkgutil-expand-missing.txt");
  build.commands.answer((program, args) => (program === "pkgutil" && args[0] === "--expand" ? { exitCode: 1, stderr: error } : undefined));

  await assert.rejects(new PackageChecks(build.commands).run(build.packagePath, build.app, build.version), {
    message: "pkgutil --expand stopped with the exit code 1. Could not open package for expansion: /tmp/lucidio-release/Lucidio-0.1.0.pkg",
  });
});

test("the component check refuses a missing component package and another file in the package", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const files = Object.entries(FakeReleaseBuild.expandedPackage()).filter(([path]) => !path.startsWith("policy-folder.pkg/"));
  build.answerExpand({ ...Object.fromEntries(files), "Resources/en.lproj/welcome.html": "" });

  const [, components, , policyFolder, scripts] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(components.problems, ["The package has Resources, which rule 9 does not have.", "The package does not have the component package policy-folder.pkg."]);
  assert.deepEqual(policyFolder.problems, ["The package does not have the component package policy-folder.pkg."]);
  assert.deepEqual(scripts.problems, ["The package does not have the component package policy-folder.pkg."]);
});

test("the app component check refuses a version check, a relocatable bundle, a bundle ID that is not strict, no upgrade and another install location", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const packageInfo = appPackageInfo((text) =>
    text
      .replace("<bundle-version/>", '<bundle-version>\n        <bundle id="ai.lucidio.app"/>\n    </bundle-version>')
      .replace('relocatable="false"', 'relocatable="true"')
      .replace("<relocate/>", '<relocate>\n        <bundle id="ai.lucidio.app"/>\n    </relocate>')
      .replace(/<strict-identifier>[\s\S]*?<\/strict-identifier>/, "<strict-identifier/>")
      .replace(/<upgrade-bundle>[\s\S]*?<\/upgrade-bundle>/, "<upgrade-bundle/>")
      .replace('install-location="/Applications"', 'install-location="/Users/Shared"'),
  );
  build.answerExpand({ ...FakeReleaseBuild.expandedPackage(), "app.pkg/PackageInfo": packageInfo });

  const [, , app] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(app.problems, [
    'The PackageInfo of app.pkg has install-location="/Users/Shared". Rule 9 needs "/Applications".',
    'The PackageInfo of app.pkg has relocatable="true". Rule 9 needs "false".',
    "The app component checks the version of ai.lucidio.app. Rule 9 needs BundleIsVersionChecked false.",
    "The app component can move ai.lucidio.app to where the person put the app. Rule 9 needs BundleIsRelocatable false.",
    "The app component does not need the bundle ID ai.lucidio.app at its path. Rule 9 needs BundleHasStrictIdentifier true.",
    "The app component does not replace ai.lucidio.app with upgrade. Rule 9 needs BundleOverwriteAction upgrade.",
  ]);
});

test("the app component check refuses the version of another app", async (t) => {
  const build = FakeReleaseBuild.make(t);

  const [, , app] = await new PackageChecks(build.commands).run(build.packagePath, build.app, "0.2.0");

  assert.deepEqual(app.problems, [
    'The PackageInfo of app.pkg has version="0.1.0". Rule 9 needs "0.2.0".',
    'The PackageInfo of app.pkg has the bundle path="./Lucidio.app" id="ai.lucidio.app" CFBundleShortVersionString="0.1.0" CFBundleVersion="0.1.0". Rule 9 needs path="./Lucidio.app" id="ai.lucidio.app" CFBundleShortVersionString="0.2.0" CFBundleVersion="0.2.0".',
  ]);
});

test("the app payload check refuses a mode for /Applications, an owner that is not root, a write for the group or the others, and a path outside of Lucidio.app", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const lines = FakeReleaseBuild.payload().map((line) =>
    line
      .replace(/^\.\t0\t0\/0$/, ".\t40755\t0/0")
      .replace(/^(\.\/Lucidio\.app\/Contents\/MacOS\/Lucidio)\t100755\t0\/0$/, "$1\t100755\t501/20")
      .replace(/^(\.\/Lucidio\.app\/Contents\/Resources\/app\.asar)\t100644/, "$1\t100664")
      .replace(/^(\.\/Lucidio\.app\/Contents\/Resources)\t40755/, "$1\t40757"),
  );
  build.answerPayload("app.pkg", [...lines, "./Other.app\t40755\t0/0"]);

  const [, , app] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(app.problems, [
    "The payload gives /Applications the mode 40755, the owner 0 and the group 0. /Applications has root, admin and 775 on a Mac, and the package says overwrite-permissions. Make the app component with pkgbuild --component.",
    "./Lucidio.app/Contents/MacOS/Lucidio has the owner 501 and the group 20, not root (0) and wheel (0).",
    "./Lucidio.app/Contents/Resources has the mode 40757: the group or the others can write.",
    "./Lucidio.app/Contents/Resources/app.asar has the mode 100664: the group or the others can write.",
    "The payload has ./Other.app, which is not in Lucidio.app.",
  ]);
});

test("the app payload check refuses a file of the app that the payload does not have, and an entry that the app does not have", async (t) => {
  const build = FakeReleaseBuild.make(t);
  mkdirSync(join(build.app, "Contents", "Resources", "app.asar.unpacked"));
  writeFileSync(join(build.app, "Contents", "Resources", "app.asar.unpacked", "addon.node"), "");
  const lines = FakeReleaseBuild.payload().filter((line) => !line.startsWith("./Lucidio.app/Contents/Resources/electron.icns\t"));
  build.answerPayload("app.pkg", [...lines, "./Lucidio.app/Contents/Resources/default_app.asar\t100644\t0/0"]);

  const [, , app] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(app.problems, [
    "The payload has ./Lucidio.app/Contents/Resources/default_app.asar, which the app does not have.",
    "The payload does not have ./Lucidio.app/Contents/Resources/app.asar.unpacked of the app.",
    "The payload does not have ./Lucidio.app/Contents/Resources/app.asar.unpacked/addon.node of the app.",
    "The payload does not have ./Lucidio.app/Contents/Resources/electron.icns of the app.",
  ]);
});

test("the policy folder check refuses another mode or owner of the folder, a file in it, no overwrite-permissions and another install location", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const packageInfo = policyFolderPackageInfo((text) =>
    text
      .replace('overwrite-permissions="true"', 'overwrite-permissions="false"')
      .replace('install-location="/Library/Application Support/Lucidio"', 'install-location="/Library/Application Support"'),
  );
  build.answerExpand({ ...FakeReleaseBuild.expandedPackage(), "policy-folder.pkg/PackageInfo": packageInfo });
  build.answerPayload("policy-folder.pkg", [".\t40775\t0/80", "./policy.json\t100644\t0/0"]);

  const [, , , policyFolder] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(policyFolder.problems, [
    'The PackageInfo of policy-folder.pkg has install-location="/Library/Application Support". Rule 9 needs "/Library/Application Support/Lucidio".',
    'The PackageInfo of policy-folder.pkg has overwrite-permissions="false". Rule 9 needs "true".',
    "The payload gives the policy folder the mode 40775, the owner 0 and the group 80. Rule 9 needs the mode 40755, root (0) and wheel (0).",
    "The payload has ./policy.json. The policy folder component installs only the folder.",
  ]);
});

test("the scripts check refuses a script in the app component, in its scripts and in its PackageInfo", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const packageInfo = appPackageInfo((text) => text.replace("</pkg-info>", '    <scripts>\n        <postinstall file="./postinstall" timeout="600"/>\n    </scripts>\n</pkg-info>'));
  build.answerExpand({ ...FakeReleaseBuild.expandedPackage(), "app.pkg/PackageInfo": packageInfo, "app.pkg/Scripts/postinstall": { text: "#!/bin/sh\n", mode: 0o755 } });

  const [, , app, , scripts] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.equal(app.passed, true);
  assert.deepEqual(scripts.problems, [
    "The component package app.pkg has scripts. Rule 9 gives a script only to policy-folder.pkg.",
    "The PackageInfo of app.pkg has scripts. Rule 9 gives a script only to policy-folder.pkg.",
  ]);
});

test("the scripts check refuses a policy folder component with no script, as in the packages before decision I19", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const files = Object.entries(FakeReleaseBuild.expandedPackage()).filter(([path]) => !path.startsWith("policy-folder.pkg/Scripts/"));
  const packageInfo = policyFolderPackageInfo((text) => text.replace(/\s*<scripts>[\s\S]*<\/scripts>/, ""));
  build.answerExpand({ ...Object.fromEntries(files), "policy-folder.pkg/PackageInfo": packageInfo });

  const [, , , policyFolder, scripts] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.equal(policyFolder.passed, true);
  assert.deepEqual(scripts.problems, [
    "The component package policy-folder.pkg does not have the script postinstall (decision I19).",
    `The PackageInfo of policy-folder.pkg has no scripts. Rule 9 needs ${postinstallOnly}.`,
  ]);
});

test("the scripts check refuses a changed text and another mode of the script of the policy folder component", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const changed = PolicyFolderScript.text.replace("/bin/chmod -h 755", "/bin/chmod -R 755");
  build.answerExpand({ ...FakeReleaseBuild.expandedPackage(), "policy-folder.pkg/Scripts/postinstall": { text: changed, mode: 0o644 } });

  const [, , , , scripts] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(scripts.problems, [
    "The script postinstall of policy-folder.pkg does not have the text of PolicyFolderScript.",
    "The script postinstall of policy-folder.pkg has the mode 644. Rule 9 needs 755.",
  ]);
});

test("the scripts check refuses a second script in the policy folder component, in its scripts and in its PackageInfo", async (t) => {
  const build = FakeReleaseBuild.make(t);
  const packageInfo = policyFolderPackageInfo((text) => text.replace("<scripts>", '<scripts>\n        <preinstall file="./preinstall" timeout="600"/>'));
  build.answerExpand({ ...FakeReleaseBuild.expandedPackage(), "policy-folder.pkg/PackageInfo": packageInfo, "policy-folder.pkg/Scripts/preinstall": { text: "#!/bin/sh\n", mode: 0o755 } });

  const [, , , , scripts] = await new PackageChecks(build.commands).run(build.packagePath, build.app, build.version);

  assert.deepEqual(scripts.problems, [
    "The scripts of policy-folder.pkg have preinstall. Rule 9 gives the component only the script postinstall.",
    `The PackageInfo of policy-folder.pkg has <scripts><preinstall file="./preinstall" timeout="600"/><postinstall file="./postinstall" timeout="600"/></scripts>. Rule 9 needs ${postinstallOnly}.`,
  ]);
});
