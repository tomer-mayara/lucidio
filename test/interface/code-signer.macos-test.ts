import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CodeSigner } from "../../src/macos-release/code-signer.ts";
import { CodesignTool } from "../fixtures/macos-release/codesign-tool.ts";
import { ElectronAppCopy } from "../fixtures/macos-release/electron-app-copy.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// CodeSigner wraps @electron/osx-sign (rule 6 of the macOS plan, decision
// I1). These tests sign a copy of the Electron.app of node_modules ad hoc,
// with no keychain. Thus they need macOS. They run in `bun run test:macos`,
// not in `bun run check`.

/** The tests need the Electron.app and the codesign of macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs macOS." };

/** The only entitlement of rule 6. */
const allowJit = ["com.apple.security.cs.allow-jit"];

/** The folder of the binary of the Electron Framework. */
const framework = "Contents/Frameworks/Electron Framework.framework/Versions/A";

/** Each binary of Electron.app, and its entitlements of rule 6: `allow-jit` for the app and its Renderer, GPU and Plugin helpers. */
const ruleSix: Readonly<Record<string, readonly string[]>> = {
  "Contents/MacOS/Electron": allowJit,
  "Contents/Frameworks/Electron Helper (Renderer).app/Contents/MacOS/Electron Helper (Renderer)": allowJit,
  "Contents/Frameworks/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU)": allowJit,
  "Contents/Frameworks/Electron Helper (Plugin).app/Contents/MacOS/Electron Helper (Plugin)": allowJit,
  "Contents/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper": [],
  [`${framework}/Electron Framework`]: [],
  [`${framework}/Helpers/app_shim_loader`]: [],
  [`${framework}/Helpers/chrome_crashpad_handler`]: [],
  [`${framework}/Libraries/libffmpeg.dylib`]: [],
  [`${framework}/Libraries/libvk_swiftshader.dylib`]: [],
  "Contents/Frameworks/Mantle.framework/Versions/A/Mantle": [],
  "Contents/Frameworks/ReactiveObjC.framework/Versions/A/ReactiveObjC": [],
  "Contents/Frameworks/Squirrel.framework/Versions/A/Squirrel": [],
  "Contents/Frameworks/Squirrel.framework/Versions/A/Resources/ShipIt": [],
};

/** The folders for the files of the entitlements, from `@electron/osx-sign` or `CodeSigner`, in the temporary folder of the system. */
function entitlementFolders(): string[] {
  return readdirSync(tmpdir())
    .filter((name) => /^(tmp-entitlements-|lucidio-entitlements-)/.test(name))
    .sort();
}

test("signs a copy of Electron.app ad hoc from the inside out, with the entitlements of rule 6", macOSOnly, async (t) => {
  const app = ElectronAppCopy.make(t);
  const foldersBefore = entitlementFolders();

  await new CodeSigner().sign(app);

  await t.test("the app passes codesign --verify --deep --strict", () => {
    const result = CodesignTool.verify(app);
    assert.equal(result.status, 0, result.output);
  });
  await t.test("each binary has an ad hoc signature of its own, with the entitlements of rule 6", () => {
    for (const [path, entitlements] of Object.entries(ruleSix)) {
      assert.ok(CodesignTool.details(join(app, path)).includes("Signature=adhoc"), path);
      // The binaries of Electron have the signature of the linker. CodeSigner replaces it.
      assert.equal(CodesignTool.flags(join(app, path)).includes("linker-signed"), false, path);
      assert.deepEqual(CodesignTool.entitlements(join(app, path)), entitlements, path);
    }
  });
  await t.test("the app has no team and no timestamp, and the hardened runtime of the setting (decision I18)", () => {
    const details = CodesignTool.details(app);
    assert.ok(details.includes("TeamIdentifier=not set"), details.join("\n"));
    assert.equal(
      details.some((line) => line.startsWith("Timestamp=")),
      false,
      details.join("\n"),
    );
    assert.equal(CodesignTool.flags(app).includes("runtime"), CodeSigner.hardenedRuntime);
  });
  await t.test("no folder for the files of the entitlements stays in the temporary folder", () => {
    assert.deepEqual(entitlementFolders(), foldersBefore);
  });
});

test("refuses a path that has no app, and keeps no folder for the files of the entitlements", macOSOnly, async (t) => {
  const foldersBefore = entitlementFolders();

  await assert.rejects(new CodeSigner().sign(join(TemporaryFolder.create(t), "Missing.app")));

  assert.deepEqual(entitlementFolders(), foldersBefore);
});
