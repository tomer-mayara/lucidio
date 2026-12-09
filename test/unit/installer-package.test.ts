import assert from "node:assert/strict";
import { test } from "node:test";
import { InstallerPackage } from "../../src/macos-release/installer-package.ts";
import { ReleaseFiles } from "../fixtures/macos-release/release-files.ts";

// The files that InstallerPackage writes for the tools of macOS (rule 9 of
// the macOS plan): the distribution file of productbuild, and the change in
// the PackageInfo of the app component. The interface test makes a real
// package with pkgbuild and productbuild.

test("the distribution file names the product with the bundle ID and the version, has the two component packages of the version, installs only on the system volume with no choices and no JavaScript, needs Apple silicon and macOS 13.0, and asks the person to quit the app", () => {
  assert.equal(InstallerPackage.distribution("0.3.1"), ReleaseFiles.expected("distribution-0.3.1.xml"));
});

test("turns off the version check of the app in the PackageInfo of pkgbuild, and keeps the other properties", () => {
  const packageInfo = ReleaseFiles.toolOutput("pkgbuild-component-package-info.xml");

  assert.equal(InstallerPackage.withoutVersionCheck(packageInfo), ReleaseFiles.expected("app-package-info-without-version-check.xml"));
});

test("refuses a PackageInfo that does not check the version of the app, because pkgbuild then wrote a form that InstallerPackage does not know", () => {
  const packageInfo = ReleaseFiles.toolOutput("package-info-policy-folder.xml");

  assert.throws(() => InstallerPackage.withoutVersionCheck(packageInfo), {
    message: "The PackageInfo of pkgbuild does not check the version of the bundle ai.lucidio.app in one known form. Thus InstallerPackage cannot turn the check off.",
  });
});
