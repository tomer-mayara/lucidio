import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { BundleWatch } from "../../src/lucidio-app/shell/bundle-watch.ts";
import { FakeBundleFiles } from "../fixtures/fake-bundle-files.ts";
import { FakeClock } from "../fixtures/fake-clock.ts";

// The watch of the version of the bundle on the disk (macOS plan, rule 8,
// decision I7). IT can install a new version while the app runs. Then the
// app starts the new version.

const executable = "/Applications/Lucidio.app/Contents/MacOS/Lucidio";
const infoPlist = "/Applications/Lucidio.app/Contents/Info.plist";
/** The version of the running app. */
const ownVersion = "0.1.0";
/** The property list of the new version. */
const newPlist = FakeBundleFiles.infoPlist("0.2.0");

/**
 * Starts a watch of the app with the version 0.1.0, with a fake clock and a
 * fake `Info.plist` with the version `onDisk`. `started` gets each version
 * that the watch tells main.ts to start. The watch stops at the end of the
 * test.
 */
function startWatch(t: TestContext, onDisk = ownVersion) {
  const clock = new FakeClock();
  const files = new FakeBundleFiles(onDisk);
  const started: string[] = [];
  const watch = BundleWatch.start({ executable, version: ownVersion }, (version) => started.push(version), { clock, files });
  t.after(() => watch.stop());
  return { clock, files, started, watch };
}

/** The files that the watch cannot read a version from (rule 8, "Errors"). */
const unreadableFiles: Readonly<Record<string, string | Uint8Array>> = {
  "a binary property list": Uint8Array.of(...new TextEncoder().encode("bplist00"), 0xd1, 0x01, 0x02, 0x5a, 0x30, 0x2e, 0x32, 0x2e, 0x30),
  "text that is not UTF-8": Uint8Array.of(0xff, 0xfe, 0x3c, 0x00, 0x3f, 0x00),
  "text that is not a property list": "CFBundleShortVersionString = 0.2.0",
  "an empty file": "",
  "a file that ends in the version, as in an install that is not complete": newPlist.slice(0, newPlist.indexOf("0.2.0") + 3),
  "a property list with no version": newPlist.replace(/<key>CFBundleShortVersionString<\/key>\s*<string>0\.2\.0<\/string>/, ""),
  "a version that is not a string": newPlist.replace("<string>0.2.0</string>", "<integer>2</integer>"),
  "an empty version": newPlist.replace("<string>0.2.0</string>", "<string></string>"),
  "an empty version tag": newPlist.replace("<string>0.2.0</string>", "<string/>"),
  "a version with a tag in it": newPlist.replace("<string>0.2.0</string>", "<string>0.<b/>2.0</string>"),
  "a version only in an inner dict": newPlist.replace(
    /<key>CFBundleShortVersionString<\/key>\s*<string>0\.2\.0<\/string>/,
    "<key>Inner</key><dict><key>CFBundleShortVersionString</key><string>0.2.0</string></dict>",
  ),
  "a property list whose root is not a dict": `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><array><key>CFBundleShortVersionString</key><string>0.2.0</string></array></plist>\n`,
  "an end tag of another element": newPlist.replace("<key>CFBundleShortVersionString</key>", "<key>CFBundleShortVersionString</string>"),
  "a < that starts no tag, before the version": newPlist.replace("<key>CFBundleDisplayName</key>", "< key>CFBundleDisplayName</key>"),
};

test("the watch reads the Info.plist of its own bundle each 30 seconds, and does nothing while the file has the version of the app", async (t) => {
  const { clock, files, started } = startWatch(t);

  await clock.advance(29_999);
  assert.deepEqual(files.reads, []);
  await clock.advance(1);
  assert.deepEqual(files.reads, [infoPlist]);
  await clock.advance(60_000);

  assert.deepEqual(files.reads, [infoPlist, infoPlist, infoPlist]);
  assert.deepEqual(started, []);
  assert.deepEqual(clock.waits, [30_000]);
});

test("a new version on the disk: the watch reads the file again 10 seconds later, and starts the new version when that read gives the same version", async (t) => {
  const { clock, files, started } = startWatch(t, "0.2.0");

  await clock.advance(30_000);
  assert.deepEqual(started, []);
  assert.deepEqual(clock.waits, [10_000]);
  await clock.advance(10_000);

  assert.deepEqual(started, ["0.2.0"]);
  assert.deepEqual(files.reads, [infoPlist, infoPlist]);
  // The watch acts once. Then it has no timer, and reads no more.
  assert.deepEqual(clock.waits, []);
  await clock.advance(120_000);
  assert.deepEqual(files.reads, [infoPlist, infoPlist]);
  assert.deepEqual(started, ["0.2.0"]);
});

test("a version that changes again in the 10 seconds: the watch does not act, and reads again 30 seconds later", async (t) => {
  const { clock, files, started } = startWatch(t, "0.2.0");
  await clock.advance(30_000);

  files.setVersion("0.3.0");
  await clock.advance(10_000);

  assert.deepEqual(started, []);
  assert.deepEqual(clock.waits, [30_000]);
  await clock.advance(40_000);
  assert.deepEqual(started, ["0.3.0"]);
});

test("a version that goes back to the version of the app in the 10 seconds: the watch does not act, and reads again 30 seconds later", async (t) => {
  const { clock, files, started } = startWatch(t, "0.2.0");
  await clock.advance(30_000);

  files.setVersion(ownVersion);
  await clock.advance(10_000);

  assert.deepEqual(started, []);
  assert.deepEqual(clock.waits, [30_000]);
  await clock.advance(120_000);
  assert.deepEqual(started, []);
});

test("a missing file, or a file that the app cannot read, is not a new version: the watch ignores that read, and reads again 30 seconds later", async (t) => {
  for (const code of ["ENOENT", "EACCES", "EISDIR"]) {
    const { clock, files, started } = startWatch(t);
    files.fail(code);
    await clock.advance(30_000);
    assert.deepEqual(started, [], code);
    assert.deepEqual(clock.waits, [30_000], code);

    // The file has a new version, and then is missing at the read that must confirm the version.
    files.setVersion("0.2.0");
    await clock.advance(30_000);
    files.fail(code);
    await clock.advance(10_000);
    assert.deepEqual(started, [], code);
    assert.deepEqual(clock.waits, [30_000], code);

    // The new version is complete: the watch reads it twice, and then acts.
    files.setVersion("0.2.0");
    await clock.advance(40_000);
    assert.deepEqual(started, ["0.2.0"], code);
  }
});

test("a file that the watch cannot read a version from is not a new version: the watch ignores that read, and reads again 30 seconds later", async (t) => {
  for (const [name, content] of Object.entries(unreadableFiles)) {
    const { clock, files, started } = startWatch(t);
    if (typeof content === "string") files.setText(content);
    else files.setBytes(content);

    await clock.advance(30_000);
    assert.deepEqual(clock.waits, [30_000], name);
    await clock.advance(40_000);

    assert.deepEqual(started, [], name);
    assert.equal(files.reads.length, 2, name);
  }
});

test("the version of the bundle is the version in the top dict, not a version in an inner dict or an array", async (t) => {
  const inner = "<key>Inner</key><dict><key>CFBundleShortVersionString</key><string>9.9.9</string></dict><key>List</key><array><string>8.8.8</string></array>";
  const { clock, files, started } = startWatch(t);
  files.setText(newPlist.replace("<key>CFBundleDisplayName</key>", `${inner}<key>CFBundleDisplayName</key>`));

  await clock.advance(40_000);

  assert.deepEqual(started, ["0.2.0"]);
});

test("the watch reads a property list with comments, no XML declaration and other spaces", async (t) => {
  const { clock, files, started } = startWatch(t);
  files.setText(
    '<plist version="1.0"><!-- The app. --><dict ><key>CFBundleName</key><string>Lucidio</string>\n\t<key>CFBundleShortVersionString</key>\n\n\t<string>0.2.0</string></dict></plist>',
  );

  await clock.advance(40_000);

  assert.deepEqual(started, ["0.2.0"]);
});

test("the watch stops its timer when the app quits: it reads no more, and does not start a new version", async (t) => {
  const quitBefore = startWatch(t, "0.2.0");
  await quitBefore.clock.advance(15_000);
  quitBefore.watch.stop();
  assert.deepEqual(quitBefore.clock.waits, []);
  await quitBefore.clock.advance(120_000);
  assert.deepEqual(quitBefore.files.reads, []);
  assert.deepEqual(quitBefore.started, []);

  // The app quits while the watch waits for the read that must confirm a new version.
  const quitInConfirm = startWatch(t, "0.2.0");
  await quitInConfirm.clock.advance(30_000);
  quitInConfirm.watch.stop();
  assert.deepEqual(quitInConfirm.clock.waits, []);
  await quitInConfirm.clock.advance(120_000);
  assert.deepEqual(quitInConfirm.files.reads, [infoPlist]);
  assert.deepEqual(quitInConfirm.started, []);
});
