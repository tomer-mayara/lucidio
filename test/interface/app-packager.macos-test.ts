import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppPackager } from "../../src/macos-release/app-packager.ts";
import { AsarArchive } from "../../src/macos-release/asar-archive.ts";
import { InstalledElectron } from "../../src/macos-release/installed-electron.ts";
import { PackagedApp } from "../fixtures/macos-release/packaged-app.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// AppPackager wraps @electron/packager (decision I1 of the macOS plan). This
// test makes a real app from a small staged app, with the Electron of
// node_modules. Thus it needs macOS. It runs in `bun run test:macos` (work
// item 4), not in `bun run check`.

/** The test needs macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs macOS." };

/** The icon of the bundle (rule 2). */
const icon = RepositoryFolder.path("assets", "icons", "lucidio.icns");

/** The files of the small staged app, sorted. */
const stagedFiles = ["assets/icons/lucidio.icns", "dist/src/lucidio-app/shell/main.js", "package.json"];

/** A small staged app in a new folder: package.json with four fields, a main file and the icon of Lucidio. */
function stagedApp(t: TestContext): { folder: string; version: string } {
  const folder = TemporaryFolder.create(t);
  mkdirSync(join(folder, "dist", "src", "lucidio-app", "shell"), { recursive: true });
  mkdirSync(join(folder, "assets", "icons"), { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "lucidio", version: "0.3.1", type: "module", main: "dist/src/lucidio-app/shell/main.js" }));
  writeFileSync(join(folder, "dist", "src", "lucidio-app", "shell", "main.js"), 'import { app } from "electron";\napp.quit();\n');
  copyFileSync(icon, join(folder, "assets", "icons", "lucidio.icns"));
  return { folder, version: "0.3.1" };
}

test("makes Lucidio.app with the Info.plist of the plan, the icon of Lucidio, and the whole staged app in app.asar", macOSOnly, async (t) => {
  const out = TemporaryFolder.create(t);

  const path = await new AppPackager().package(stagedApp(t), InstalledElectron.read(RepositoryFolder.path()), out);

  assert.equal(path, join(out, "Lucidio-darwin-arm64", "Lucidio.app"));
  const app = new PackagedApp(path);
  const { CFBundleName, CFBundleDisplayName, CFBundleExecutable, CFBundleIdentifier, CFBundleShortVersionString, CFBundleVersion, LSMinimumSystemVersion, ElectronAsarIntegrity } = app.infoPlist();
  assert.deepEqual(
    { CFBundleName, CFBundleDisplayName, CFBundleExecutable, CFBundleIdentifier, CFBundleShortVersionString, CFBundleVersion, LSMinimumSystemVersion, ElectronAsarIntegrity },
    {
      CFBundleName: "Lucidio",
      CFBundleDisplayName: "Lucidio",
      CFBundleExecutable: "Lucidio",
      CFBundleIdentifier: "ai.lucidio.app",
      CFBundleShortVersionString: "0.3.1",
      CFBundleVersion: "0.3.1",
      LSMinimumSystemVersion: "13.0",
      // Asar integrity needs this hash (fact A15). The fuse EnableEmbeddedAsarIntegrityValidation makes Electron check it.
      ElectronAsarIntegrity: { "Resources/app.asar": { algorithm: "SHA256", hash: app.asarHeaderSha256() } },
    },
  );
  // The digest of ElectronAsarIntegrity in the Electron Framework: SHA-256 over each key, algorithm and hash, in the order of the keys. Then
  // Electron refuses an Info.plist with another hash, also after a new ad hoc signature of the app (work item 4).
  const digest = createHash("sha256").update("Resources/app.asar").update("SHA256").update(app.asarHeaderSha256()).digest("hex");
  assert.equal(app.integrityDigest(), `0101${digest}`);
  assert.deepEqual(readFileSync(join(path, "Contents", "Resources", "electron.icns")), readFileSync(icon));
  assert.deepEqual(
    AsarArchive.open(join(path, "Contents", "Resources", "app.asar"))
      .entries()
      .map((entry) => [entry.path, entry.type, entry.unpacked]),
    stagedFiles.map((file) => [file, "file", false]),
  );
  assert.equal(existsSync(join(path, "Contents", "Resources", "app")), false, "The app has a folder app/ next to app.asar");
  assert.equal(existsSync(join(path, "Contents", "Resources", "app.asar.unpacked")), false, "The app has a folder app.asar.unpacked/");
});
