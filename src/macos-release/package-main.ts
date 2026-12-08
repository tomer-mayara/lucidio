import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AppFuses } from "./app-fuses.ts";
import { AppPackager } from "./app-packager.ts";
import { AsarArchive } from "./asar-archive.ts";
import { InstalledElectron } from "./installed-electron.ts";
import { ReleaseChecks } from "./release-checks.ts";
import { StagedApp } from "./staged-app.ts";

// `bun run package:mac` (work item 2 of the macOS plan) makes Lucidio.app on
// a Mac, with no key, no Apple account and no sudo. The command first runs
// `bun run build`. Then Node runs this file from dist/src/macos-release/.
// It copies the files of the app to a temporary folder (rule 2), and makes
// the app with @electron/packager. Then it sets the fuses (rule 3), and does
// the release checks of rules 2, 3 and 5. The app goes to the folder
// macos-package/ of the repository, which git ignores. When a check finds a
// problem, the exit code is 1.
//
// The app has no signature. After the change of the fuses, it does not
// start on Apple silicon. Work item 4 adds the ad hoc signature.

/** The root folder of the repository: three folders above dist/src/macos-release/. */
const repository = fileURLToPath(new URL("../../..", import.meta.url));
/** The folder of the app. Git ignores it. */
const output = join(repository, "macos-package");

/** Makes the app, sets its fuses and runs the release checks. Gives true when each check passed. */
async function packageApp(): Promise<boolean> {
  const staging = mkdtempSync(join(tmpdir(), "lucidio-staged-app-"));
  try {
    const staged = StagedApp.copy(repository, join(staging, "app"));
    console.log(`Copied ${staged.files.length} files of Lucidio ${staged.version} to ${staged.folder}.`);
    const app = await new AppPackager().package(staged, InstalledElectron.read(repository), output);
    const fuses = new AppFuses(app);
    await fuses.set();
    console.log(`Made ${app}, and set its fuses.`);
    const results = await new ReleaseChecks(AsarArchive.open(join(app, "Contents", "Resources", "app.asar")), fuses).run(staged.files);
    for (const result of results) {
      console.log(`${result.passed ? "Passed" : "FAILED"}: ${result.name}`);
      for (const problem of result.problems) console.log(`  ${problem}`);
    }
    return results.every((result) => result.passed);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.platform !== "darwin") {
  console.error("bun run package:mac runs only on macOS.");
  process.exit(1);
}
try {
  if (await packageApp()) {
    console.log("The app has no signature. Thus it does not start on Apple silicon. Work item 4 signs it ad hoc.");
  } else {
    console.error("A release check found a problem. Do not use this app.");
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`bun run package:mac stopped. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
