import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { PolicyFolderScript } from "../../src/macos-release/policy-folder-script.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The postinstall script of the policy folder component (rule 9 of the macOS
// plan, decision I19). The installer runs it as root after it installs the
// component. These tests run its text with the /bin/sh of macOS. A folder in
// a new temporary folder takes the place of the volume of the install, so the
// script never sees the real policy folder. The tests do not run as root, so
// chown to root fails. They run in `bun run test:macos`, not in
// `bun run check`, because the script uses the chown and chmod of macOS.

/** The script uses the chown and chmod of macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs macOS." };

/** The paths of one test. */
interface Volume {
  /** The new temporary folder of the test. The script goes in it, outside of the volume. */
  readonly folder: string;
  /** The folder that takes the place of the volume of the install, for example `/`. It has the folder `Library/Application Support`. */
  readonly root: string;
  /** The path of the policy folder on the volume. */
  readonly policyFolder: string;
}

/** A new temporary folder with a volume that has the folder `Library/Application Support`, and no policy folder. */
function newVolume(t: TestContext): Volume {
  const folder = TemporaryFolder.create(t);
  const root = join(folder, "volume");
  const policyFolder = join(root, "Library", "Application Support", "Lucidio");
  mkdirSync(dirname(policyFolder), { recursive: true });
  return { folder, root, policyFolder };
}

/** Writes the text of the script in `folder`, and gives its path. */
function scriptIn(folder: string): string {
  const path = join(folder, PolicyFolderScript.fileName);
  writeFileSync(path, PolicyFolderScript.text);
  return path;
}

/**
 * Runs the script with /bin/sh and the four arguments of the installer: the
 * package, the destination, the volume and the root of the startup volume.
 * The volume has a slash at the end, as `/` has. The script removes it.
 */
function runOn(volume: Volume): SpawnSyncReturns<string> {
  return spawnSync("/bin/sh", [scriptIn(volume.folder), "package", "destination", `${volume.root}/`, "/"], { encoding: "utf8" });
}

/** The message of the script when the path of the policy folder is not a folder. */
function notAFolder(volume: Volume): string {
  return `Lucidio: ${volume.policyFolder} is not a folder. The install did not change it.\n`;
}

/** The mode of a file or a folder, with no bits of the type. */
function modeOf(path: string): number {
  return statSync(path).mode & 0o7777;
}

test("/bin/sh -n accepts the text of the script", macOSOnly, (t) => {
  const result = spawnSync("/bin/sh", ["-n", scriptIn(TemporaryFolder.create(t))], { encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
});

test("stops before it finds the folder when the installer gives no volume", macOSOnly, (t) => {
  // With no third argument, the script must not use the real policy folder of this Mac.
  const result = spawnSync("/bin/sh", [scriptIn(TemporaryFolder.create(t)), "package", "destination"], { encoding: "utf8" });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /\$3: unbound variable/);
});

test("stops with exit code 1, and makes nothing, when the volume has no policy folder", macOSOnly, (t) => {
  const volume = newVolume(t);

  const result = runOn(volume);

  assert.equal(result.status, 1);
  assert.equal(result.stderr, notAFolder(volume));
  assert.deepEqual(readdirSync(dirname(volume.policyFolder)), []);
});

test("stops with exit code 1, and changes nothing, when the path of the policy folder is a file", macOSOnly, (t) => {
  const volume = newVolume(t);
  writeFileSync(volume.policyFolder, "");
  chmodSync(volume.policyFolder, 0o664);

  const result = runOn(volume);

  assert.equal(result.status, 1);
  assert.equal(result.stderr, notAFolder(volume));
  assert.equal(modeOf(volume.policyFolder), 0o664);
});

test("stops with exit code 1, and changes nothing, when the policy folder is a symbolic link to another folder", macOSOnly, (t) => {
  const volume = newVolume(t);
  const other = join(volume.folder, "other");
  mkdirSync(other);
  chmodSync(other, 0o775);
  symlinkSync(other, volume.policyFolder);

  const result = runOn(volume);

  assert.equal(result.status, 1);
  assert.equal(result.stderr, notAFolder(volume));
  assert.equal(lstatSync(volume.policyFolder).isSymbolicLink(), true);
  assert.equal(modeOf(other), 0o775);
});

test("sets the owner before the mode: when chown to root fails, the folder keeps the mode 775", macOSOnly, (t) => {
  const volume = newVolume(t);
  mkdirSync(volume.policyFolder);
  chmodSync(volume.policyFolder, 0o775);

  const result = runOn(volume);

  const folder = statSync(volume.policyFolder);
  if (process.getuid?.() === 0) {
    // Only root can give the folder to root. As root, the script does all of its work.
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual([folder.uid, folder.gid, modeOf(volume.policyFolder)], [0, 0, 0o755]);
  } else {
    assert.notEqual(result.status, 0);
    assert.equal(result.stderr, `chown: ${volume.policyFolder}: Operation not permitted\n`);
    assert.deepEqual([folder.uid, modeOf(volume.policyFolder)], [process.getuid?.(), 0o775]);
  }
});
