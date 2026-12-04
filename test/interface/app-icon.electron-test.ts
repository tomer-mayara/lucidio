import assert from "node:assert/strict";
import { test } from "node:test";
import type { NativeImage } from "electron";
import { AppIcon, type AppDock } from "../../src/lucidio-app/shell/app-icon.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

class RecordingDock implements AppDock {
  readonly icons: NativeImage[] = [];

  setIcon(image: NativeImage): void {
    this.icons.push(image);
  }
}

test("loads the full-bleed window icon from the repository folder", () => {
  const errors: string[] = [];
  const icon = AppIcon.fromFolder(RepositoryFolder.path(), (message) => errors.push(message)).windowIcon();

  assert.ok(icon, "windowIcon() should return a decoded image");
  assert.deepEqual(errors, []);
  assert.equal(icon.isEmpty(), false);
  assert.deepEqual(icon.getSize(), { width: 512, height: 512 });
});

test("applies the padded Dock icon when the app is not packaged and a dock is present", () => {
  const errors: string[] = [];
  const dock = new RecordingDock();

  AppIcon.fromFolder(RepositoryFolder.path(), (message) => errors.push(message)).applyDockIcon(dock, false);

  assert.deepEqual(errors, []);
  assert.equal(dock.icons.length, 1);
  assert.equal(dock.icons[0]?.isEmpty(), false);
  assert.deepEqual(dock.icons[0]?.getSize(), { width: 512, height: 512 });
});

test("does not override the Dock icon when the app is packaged or has no dock", () => {
  const errors: string[] = [];
  const dock = new RecordingDock();
  const appIcon = AppIcon.fromFolder(RepositoryFolder.path(), (message) => errors.push(message));

  appIcon.applyDockIcon(dock, true);
  appIcon.applyDockIcon(undefined, false);

  assert.deepEqual(errors, []);
  assert.deepEqual(dock.icons, []);
});

test("reports an error and falls back cleanly when icon files are missing", (t) => {
  const errors: string[] = [];
  const dock = new RecordingDock();
  const appIcon = AppIcon.fromFolder(TemporaryFolder.create(t), (message) => errors.push(message));

  const windowImage = appIcon.windowIcon();
  appIcon.applyDockIcon(dock, false);

  assert.equal(windowImage, undefined);
  assert.deepEqual(dock.icons, []);
  assert.equal(errors.length, 2);
  assert.match(errors[0] ?? "", /lucidio-icon-512\.png/);
  assert.match(errors[1] ?? "", /lucidio-dock-512\.png/);
});
