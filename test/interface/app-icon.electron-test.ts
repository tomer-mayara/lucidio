import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import type { NativeImage } from "electron";
import { AppIcon, type DockIconTarget } from "../../src/lucidio-app/shell/app-icon.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

test("chooses the Windows ICO icon on win32 and the PNG icon on other platforms", () => {
  assert.equal(AppIcon.relativePath("win32"), join("assets", "icons", "lucidio.ico"));
  assert.equal(AppIcon.relativePath("darwin"), join("assets", "icons", "lucidio-icon-512.png"));
  assert.equal(AppIcon.relativePath("linux"), join("assets", "icons", "lucidio-icon-512.png"));
});

test("loads the Lucidio app icon from the repository folder", () => {
  const errors: string[] = [];
  const icon = AppIcon.load(RepositoryFolder.path(), {
    platform: "linux",
    onError: (message) => errors.push(message),
  });

  assert.ok(icon, "AppIcon.load should return the icon");
  assert.deepEqual(errors, []);
  assert.equal(icon.filePath, RepositoryFolder.path("assets", "icons", "lucidio-icon-512.png"));
  assert.equal(icon.image.isEmpty(), false);
  assert.deepEqual(icon.image.getSize(), { width: 512, height: 512 });
});

test("reports an error and returns undefined when the icon file is missing", (t) => {
  const emptyFolder = TemporaryFolder.create(t);
  const errors: string[] = [];

  const icon = AppIcon.load(emptyFolder, {
    platform: "linux",
    onError: (message) => errors.push(message),
  });

  assert.equal(icon, undefined);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /lucidio-icon-512\.png/);
});

test("applies the icon to a dock when one is present, and ignores an absent dock", () => {
  const icon = AppIcon.load(RepositoryFolder.path(), { platform: "linux" });
  assert.ok(icon);

  const applied: NativeImage[] = [];
  const dock: DockIconTarget = {
    setIcon(image) {
      applied.push(image);
    },
  };

  icon.applyToDock(dock);
  icon.applyToDock(undefined);

  assert.deepEqual(applied, [icon.image]);
});
