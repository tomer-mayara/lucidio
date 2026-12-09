import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { MacState } from "../fixtures/macos-install-check/mac-state.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// The command `state` of the install check (work item 5 of the macOS plan)
// shows the owners, the modes, the ACLs, the `._` entries, the signature
// and the versions of the installed app, of /Applications and of the policy
// folder, and what the check needs to know of the account and the data folder.

const app = "/Applications/Lucidio.app";
const support = "/Users/employee/Library/Application Support";
const record = `${support}/Lucidio install check.json`;
const runFile = "2026-12-09T10-00-00.000Z_1a2b3c4d-1111-2222-3333-444455556666";

function output(name: string): string {
  return readFileSync(RepositoryFolder.path("test", "fixtures", "macos-install-check", "tool-outputs", name), "utf8");
}

/** A Mac after the install of version 0.1.0, with the policy file, and with the data folder of the employee aside. */
function installedMac(): FakeInstallCheckFiles {
  return new FakeInstallCheckFiles()
    .folder("/Applications", { group: 80, mode: 0o775 })
    .folder(app)
    .file(`${app}/Contents/Info.plist`, "<plist/>")
    .file(`${app}/Contents/MacOS/Lucidio`, "binary", { mode: 0o755 })
    .file(`${app}/Contents/Resources/app.asar`, "asar")
    .file(`${app}/Contents/Resources/._app.asar`, "apple double", { owner: 501, group: 20, mode: 0o664 })
    .folder(`${app}/Contents/Frameworks/Electron Framework.framework/Versions/A`)
    .file(`${app}/Contents/Frameworks/Electron Framework.framework/Versions/Current`, "", { kind: "link", mode: 0o755 })
    .folder("/Library/Application Support/Apple")
    .folder("/Library/Application Support/Lucidio")
    .file("/Library/Application Support/._Lucidio", "apple double")
    .file("/Library/Application Support/Lucidio/policy.json", "{}\n", { inode: 1234, changedMs: Date.parse("2026-12-09T09:00:00.000Z") })
    .folder(`${support}/Lucidio/event-log`, { owner: 501, group: 20, mode: 0o700 })
    .file(`${support}/Lucidio/event-log/${runFile}.run.json`, `${JSON.stringify({ runId: "1a2b3c4d-1111-2222-3333-444455556666", start: "2026-12-09T10:00:00.000Z", appVersion: "0.1.0" })}\n`, { owner: 501 })
    .file(`${support}/Lucidio/event-log/${runFile}_000000001.jsonl`, "line\n".repeat(40), { owner: 501 })
    .file(`${support}/Lucidio/event-log/${runFile}_000000002.jsonl`, "line\n".repeat(2), { owner: 501 })
    .folder(`${support}/Lucidio (before the install check)`, { owner: 501, group: 20, mode: 0o700, inode: 9 })
    .file(record, JSON.stringify({ dataFolder: { from: `${support}/Lucidio`, to: `${support}/Lucidio (before the install check)`, inode: 9 } }))
    .file("/Users/employee/Library/Preferences/ai.lucidio.app.plist", "plist", { owner: 501, group: 20, mode: 0o600 });
}

/** The tools of a Mac after the install of the version 0.1.0 of stage A. */
function installedTools(): FakeCommands {
  return new FakeCommands().answer((program, args) => {
    const command = [program, ...args].join(" ");
    if (command === "ls -led /Applications") return { stdout: output("ls-led-applications.txt") };
    if (command === "ls -led /Library/Application Support/Lucidio") return { stdout: "drwxr-xr-x  3 root  wheel  96 Dec  9 10:00 /Library/Application Support/Lucidio\n" };
    if (command === `ls -led ${app}`) return { stdout: `drwxr-xr-x  3 root  wheel  96 Dec  9 10:00 ${app}\n` };
    if (command === `ls -leR ${app}`) return { stdout: output("ls-leR-with-acl.txt") };
    if (command === `xattr -r ${app}`) return { stdout: `${app}: com.apple.provenance\n${app}/Contents/MacOS/Lucidio: com.apple.provenance\n${app}/Contents/Resources/app.asar: com.apple.cs.CodeDirectory\n` };
    if (command === `codesign --verify --deep --strict --verbose=2 ${app}`) return { stderr: `${app}: valid on disk\n${app}: satisfies its Designated Requirement\n` };
    if (command === `spctl --assess -vv ${app}`) return { exitCode: 3, stderr: `${app}: rejected\n` };
    if (command === `codesign -dv ${app}` || command === `codesign -dvvv ${app}`) return { stderr: output("codesign-dvvv-adhoc.txt") };
    if (program === "codesign" && args[3]?.startsWith("-R=")) return { exitCode: 3, stderr: output("codesign-requirement-not-satisfied.txt") };
    if (command === `defaults read ${app}/Contents/Info.plist CFBundleShortVersionString`) return { stdout: "0.1.0\n" };
    if (command === "pkgutil --pkg-info ai.lucidio.app.pkg.app") return { stdout: "package-id: ai.lucidio.app.pkg.app\nversion: 0.1.0\nvolume: /\nlocation: Applications\ninstall-time: 1796810400\n" };
    if (command === "pkgutil --pkg-info ai.lucidio.app.pkg.policy-folder") return { exitCode: 1, stderr: "No receipt for 'ai.lucidio.app.pkg.policy-folder' found at '/'.\n" };
    if (command === "security find-generic-password -s Lucidio Safe Storage") return { stdout: 'keychain: "/Users/employee/Library/Keychains/login.keychain-db"\n' };
    if (program === "ps") return { stdout: " 4321    02:15 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n" };
    return undefined;
  });
}

async function stateOf(files: FakeInstallCheckFiles, commands: FakeCommands): Promise<string> {
  const lines = new RecordingLines();
  await new MacState({ files, commands, paths: new InstallCheckPaths("/Users/employee"), console: lines, now: () => new Date("2026-12-09T10:15:00.000Z"), account: { uid: 501, groups: [20, 80] } }).print();
  return lines.text;
}

test("shows the owners, the modes and the ACLs of /Applications, the app and each entry in it", async () => {
  const text = await stateOf(installedMac(), installedTools());

  assert.match(text, /^State of the install check at 2026-12-09T10:15:00\.000Z\.$/m);
  assert.match(text, /^The helper runs as uid 501, not as root\. The account is in the group admin: yes\.$/m);
  assert.match(text, /^\/Applications: folder, owner root, group admin, mode 775, no ACL\.$/m);
  assert.match(text, /^\/Applications\/Lucidio\.app: folder, owner root, group wheel, mode 755, no ACL\.$/m);
  assert.match(text, /^ {2}Entries in the app: 12\. Owner not root: 1\. Group not wheel: 1\. Write for the group or the others: 1\. Links: 1\.$/m);
  assert.match(text, /^ {2}Names that start with \._: 1, for example Contents\/Resources\/\._app\.asar\.$/m);
  assert.match(text, /^ {2}ACL entries in the app \(ls -leR\): 1\.$/m);
  assert.match(text, /^ {2}Extended attributes \(xattr -r\): com\.apple\.cs\.CodeDirectory 1, com\.apple\.provenance 2\.$/m);
});

test("shows the signature checks of macos-install.md, the version and the receipts", async () => {
  const text = await stateOf(installedMac(), installedTools());

  assert.match(text, /^ {2}codesign --verify --deep --strict --verbose=2 \/Applications\/Lucidio\.app: exit 0\n {4}\/Applications\/Lucidio\.app: valid on disk\n {4}\/Applications\/Lucidio\.app: satisfies its Designated Requirement$/m);
  assert.match(text, /^ {2}spctl --assess -vv \/Applications\/Lucidio\.app: exit 3\n {4}\/Applications\/Lucidio\.app: rejected$/m);
  assert.match(text, /^ {4}Signature=adhoc\n(?: {4}.*\n)* {4}TeamIdentifier=not set$/m);
  assert.match(text, /^ {2}The check of the MDM inventory of macos-install\.md, with the Team ID EXAMPLE123: not valid \(exit 3\)\.$/m);
  assert.match(text, /^ {2}The code hash \(codesign -dvvv\): CDHash=c93fd8548261c812cd9633f63755def61496f202\. Each ad hoc version has another one\.$/m);
  assert.match(text, /^ {2}defaults read \/Applications\/Lucidio\.app\/Contents\/Info\.plist CFBundleShortVersionString: exit 0\n {4}0\.1\.0$/m);
  assert.match(text, /^pkgutil --pkg-info ai\.lucidio\.app\.pkg\.app: exit 0\n {2}package-id: ai\.lucidio\.app\.pkg\.app\n {2}version: 0\.1\.0\n {2}volume: \/\n {2}location: Applications\n {2}install-time: 1796810400 \(2026-12-09T10:00:00\.000Z\)$/m);
  assert.match(text, /^pkgutil --pkg-info ai\.lucidio\.app\.pkg\.policy-folder: exit 1\n {2}No receipt for 'ai\.lucidio\.app\.pkg\.policy-folder' found at '\/'\.$/m);
});

test("shows the policy folder, the SHA-256 of each file in it, and each entry of /Library/Application Support with the name Lucidio", async () => {
  const text = await stateOf(installedMac(), installedTools());

  assert.match(text, /^\/Library\/Application Support\/Lucidio: folder, owner root, group wheel, mode 755, no ACL\.$/m);
  assert.match(text, /^ {2}policy\.json: file, owner root, group wheel, mode 644, 3 bytes, inode 1234, changed 2026-12-09T09:00:00\.000Z, SHA-256 ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356\.$/m);
  assert.match(text, /^Entries of \/Library\/Application Support with a name that starts with Lucidio or \._Lucidio: \._Lucidio, Lucidio\.$/m);
});

test("shows the keychain item, the processes, the runs of the event log of the check and the files of the bundle ID, but not the output of security", async () => {
  const text = await stateOf(installedMac(), installedTools());

  assert.match(text, /^The keychain item "Lucidio Safe Storage": there\. The helper does not read it\.$/m);
  assert.match(text, /^Lucidio processes: PID 4321, started 2 min ago \(2026-12-09T10:12:45\.000Z\), \/Applications\/Lucidio\.app\/Contents\/MacOS\/Lucidio\.$/m);
  assert.match(text, /^ {2}Run 2026-12-09T10:00:00\.000Z, version 0\.1\.0, ID 1a2b3c4d: 2 line files, 210 bytes\.$/m);
  assert.match(text, /^\/Users\/employee\/Library\/Application Support\/Lucidio \(before the install check\): folder, owner the employee \(uid 501\), group staff, mode 700\.$/m);
  assert.match(text, /^\/Users\/employee\/Library\/Preferences\/ai\.lucidio\.app\.plist: file, owner the employee \(uid 501\), group staff, mode 600, 5 bytes\.$/m);
  assert.match(text, /^\/Users\/employee\/Library\/Caches\/ai\.lucidio\.app: not there\.$/m);
  assert.doesNotMatch(text, /keychain-db|line\n/);
});

test("on a Mac with no app, shows that each part is not there, and does not read the data folder of the employee", async () => {
  const files = new FakeInstallCheckFiles().folder("/Applications", { group: 80, mode: 0o775 }).folder("/Library/Application Support/Apple").folder(`${support}/Lucidio/event-log`, { owner: 501, mode: 0o700 }).refuse("names", `${support}/Lucidio/event-log`, "EACCES");
  const commands = new FakeCommands().answer((program, args) => {
    if (program === "ls") return { stdout: output("ls-led-applications.txt") };
    if (program === "pkgutil") return { exitCode: 1, stderr: `No receipt for '${args[1] ?? ""}' found at '/'.\n` };
    if (program === "security") return { exitCode: 44, stderr: "security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.\n" };
    if (program === "ps") return { stdout: "  1 10:00 /sbin/launchd\n" };
    return undefined;
  });

  const text = await stateOf(files, commands);

  assert.match(text, /^\/Applications\/Lucidio\.app: not there\.$/m);
  assert.match(text, /^\/Library\/Application Support\/Lucidio: not there\.$/m);
  assert.match(text, /^Entries of \/Library\/Application Support with a name that starts with Lucidio or \._Lucidio: none\.$/m);
  assert.match(text, /^The keychain item "Lucidio Safe Storage": not there\.$/m);
  assert.match(text, /^Lucidio processes: none\.$/m);
  assert.match(text, /^ {2}The helper reads the runs of the event log only while the data folder of the employee is aside\.$/m);
  assert.deepEqual(commands.calls.filter((call) => call.startsWith("codesign") || call.startsWith("spctl") || call.startsWith("xattr")), []);
});
