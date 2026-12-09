import assert from "node:assert/strict";
import { test } from "node:test";
import { AppProcesses } from "../fixtures/macos-install-check/app-processes.ts";
import { FakeInstallCheckFiles } from "../fixtures/macos-install-check/fake-install-check-files.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { InstallLog } from "../fixtures/macos-install-check/install-log.ts";
import { ProcessWatch } from "../fixtures/macos-install-check/process-watch.ts";
import { RecordingLines } from "../fixtures/macos-install-check/recording-lines.ts";
import { FakeCommands } from "../fixtures/macos-release/fake-commands.ts";

// The commands install-log and watch of the install check (work item 5 of
// the macOS plan). install-log shows the lines that the installer wrote in
// /var/log/install.log since the last command. watch writes when Lucidio
// starts or stops, and when the version of the app on the disk changes, for
// the install while the app runs (rule 8 and must-close).

const paths = new InstallCheckPaths("/Users/employee");
const log = "/var/log/install.log";
const record = "/Users/employee/Library/Application Support/Lucidio install check.json";

function installLog(files: FakeInstallCheckFiles): { show: () => number; output: RecordingLines } {
  const output = new RecordingLines();
  const command = new InstallLog({ files, paths, console: output });
  return { show: () => command.show(), output };
}

test("install-log first puts the mark at the end of the log, and then shows only the lines after the mark", () => {
  const files = new FakeInstallCheckFiles().folder("/Users/employee/Library/Application Support").file(log, "old line 1\nold line 2\n");
  const first = installLog(files);

  assert.equal(first.show(), 0);
  assert.match(first.output.text, /^The mark is now at the end of the install log\. Run install-log again after the install\.$/m);
  files.file(log, "old line 1\nold line 2\n2026-12-09 10:15:00+01 host installer[1]: Installation Check: Passed\n2026-12-09 10:15:01+01 host installd[2]: PackageKit: Touched bundle /Applications/Lucidio.app\n");
  const second = installLog(files);

  assert.equal(second.show(), 0);

  assert.deepEqual(second.output.lines, [
    "The install log has 2 new lines since the mark:",
    "  2026-12-09 10:15:00+01 host installer[1]: Installation Check: Passed",
    "  2026-12-09 10:15:01+01 host installd[2]: PackageKit: Touched bundle /Applications/Lucidio.app",
  ]);
  assert.equal(JSON.parse(files.textOf(record) ?? "").installLogOffset, Buffer.byteLength(files.textOf(log) ?? ""));
});

test("install-log reads the log from the start when it is smaller than at the mark, and shows at most 300 lines", () => {
  const files = new FakeInstallCheckFiles().folder("/Users/employee/Library/Application Support").file(record, JSON.stringify({ installLogOffset: 1_000_000 })).file(log, Array.from({ length: 302 }, (_, index) => `line ${index}\n`).join(""));
  const { show, output } = installLog(files);

  assert.equal(show(), 0);

  assert.match(output.text, /^The install log is smaller than at the mark: macOS started a new log\. The helper reads it from the start\.$/m);
  assert.match(output.text, /^ {2}line 299\n {2}\.\.\. and 2 more lines\. They are in \/var\/log\/install\.log\.$/m);
});

test("install-log refuses when there is no install log", () => {
  const { show, output } = installLog(new FakeInstallCheckFiles());

  assert.equal(show(), 1);
  assert.match(output.text, /^There is no install log at \/var\/log\/install\.log\.$/m);
});

test("watch writes the first state, and then only the changes of the processes and of the version on the disk, until the time ends", async () => {
  const ticks: [string, string | undefined][] = [
    [" 4321 05:00 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", "0.1.0"],
    [" 4321 05:01 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", "0.1.0"],
    [" 4321 05:02 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", undefined],
    [" 4321 05:03 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", "0.1.1"],
    ["", "0.1.1"],
    [" 4400 00:00 /Applications/Lucidio.app/Contents/MacOS/Lucidio\n", "0.1.1"],
  ];
  let tick = 0;
  let time = Date.parse("2026-12-09T10:15:00.000Z");
  const commands = new FakeCommands().answer((program, args) => {
    if (program === "ps") return { stdout: ticks[tick]?.[0] ?? "" };
    if (program !== "plutil" || args.join(" ") !== "-extract CFBundleShortVersionString raw -o - /Applications/Lucidio.app/Contents/Info.plist") return undefined;
    const version = ticks[tick]?.[1];
    return version === undefined ? { exitCode: 1, stderr: "file does not exist\n" } : { stdout: `${version}\n` };
  });
  const output = new RecordingLines();
  const watch = new ProcessWatch({
    processes: new AppProcesses(commands),
    commands,
    console: output,
    now: () => new Date(time),
    wait: (ms) => {
      time += ms;
      tick += 1;
      return Promise.resolve();
    },
    signal: new AbortController().signal,
    seconds: 6,
  });

  assert.equal(await watch.run(), 0);

  assert.deepEqual(output.lines, [
    "The helper watches Lucidio for 6 seconds, or until Ctrl+C. It writes the first state, and then each change. The times are UTC.",
    "10:15:00Z Version on the disk: 0.1.0.",
    "10:15:00Z Lucidio runs: PID 4321, started 300 s before, /Applications/Lucidio.app/Contents/MacOS/Lucidio.",
    "10:15:02Z Version on the disk: no app.",
    "10:15:03Z Version on the disk: 0.1.1.",
    "10:15:04Z Lucidio stopped: PID 4321.",
    "10:15:05Z Lucidio runs: PID 4400, started 0 s before, /Applications/Lucidio.app/Contents/MacOS/Lucidio.",
    "10:15:06Z The watch ends.",
  ]);
});
