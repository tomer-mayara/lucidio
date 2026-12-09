import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { CommandRunner } from "../../src/macos-release/command-runner.ts";
import { CleanConsole } from "../fixtures/macos-install-check/clean-console.ts";
import { InstallCheck } from "../fixtures/macos-install-check/install-check.ts";
import { InstallCheckArguments } from "../fixtures/macos-install-check/install-check-arguments.ts";
import { NodeInstallCheckFiles } from "../fixtures/macos-install-check/install-check-files.ts";
import { InstallCheckPaths } from "../fixtures/macos-install-check/install-check-paths.ts";
import { ProgramArguments } from "../fixtures/otel-collector/program-arguments.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";

// The helper of the manual install check on the owner's Mac (work item 5 of
// the macOS plan). It runs as the employee, with no sudo, and does one
// command of the steps in docs/tracks/phase1/macos-installer/install-check.md:
//
//   node dist/test/manual/macos-install-check.js <command>
//
// - state: shows the owners, the modes, the ACLs, the `._` entries, the
//   signature and the version of the installed app, of /Applications and of
//   the policy folder, the receipts, the keychain item (only if it is there),
//   the processes of Lucidio, and the runs of the event log of the check.
// - aside and back: move the data folder of the account aside before the
//   check, and back after it, with a record of the new name (rule 22).
// - try-app and try-policy: try the changes of the app and of the policy
//   file as the employee, and undo each change that macOS did not refuse.
// - dev-settings: open the app with a development value in each LUCIDIO
//   variable, and check that the app ignored them.
// - watch [--seconds <1 to 3600>]: write when Lucidio starts or stops, and
//   when the version on the disk changes. Ctrl+C stops it.
// - install-log: the first time, put a mark at the end of
//   /var/log/install.log. Each next time, show the lines after the mark, and
//   put the mark at the end again.
//
// The helper never reads a cookie, a key or a line of the event log. No line
// of its output has the home folder, the name of the account or the name of
// the Mac. Run it after `bun run build`. The exit code is 0 after a success,
// 1 after a failure or an error, and 2 after a wrong argument. CI does not
// run it.

const settings = ProgramArguments.read((args) => InstallCheckArguments.read(args), InstallCheckArguments.usage);
if (settings === undefined) {
  process.exitCode = 2;
} else if (process.platform !== "darwin") {
  console.error("The install check runs only on macOS.");
  process.exitCode = 1;
} else {
  // Ctrl+C stops only watch. The other commands first undo their changes and finish.
  const stop = new AbortController();
  const onSignal = settings.command === "watch" ? () => stop.abort() : () => console.log("The helper finishes the command first, and undoes each change that it made. Wait.");
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(name, onSignal);
  // A write to a closed terminal fails. Then the helper must still undo its changes.
  process.stdout.on("error", () => undefined);
  process.stderr.on("error", () => undefined);
  // The timer of Node removes its listener of the signal. Ctrl+C ends the wait at once.
  const wait = (ms: number, signal: AbortSignal): Promise<void> => sleep(ms, undefined, { signal }).catch(() => undefined);
  const output = CleanConsole.forThisMac({ line: (text) => console.log(text) });
  try {
    process.exitCode = await new InstallCheck({
      files: new NodeInstallCheckFiles(),
      commands: new CommandRunner(),
      paths: new InstallCheckPaths(homedir()),
      console: output,
      now: () => new Date(),
      account: { uid: process.getuid?.() ?? -1, groups: process.getgroups?.() ?? [] },
      wait,
      signal: stop.signal,
      placeholderKey: TestPlaceholderKey.make(),
    }).run(settings);
  } catch (error) {
    output.line(`The helper stopped. ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
