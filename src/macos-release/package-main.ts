import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PackageBuild } from "./package-build.ts";

// `bun run package:mac` (work items 2 and 4 of the macOS plan) makes
// Lucidio.app and Lucidio-<version>.pkg on a Mac, with no key, no Apple
// account and no sudo. The command first runs `bun run build`. Then Node runs
// this file from dist/src/macos-release/. PackageBuild copies the files of
// the app, makes the app, sets its fuses, signs it ad hoc and makes the
// package. Then it runs the release checks. The app and the package go to
// the folder macos-package/ of the repository, which git ignores. When a
// check finds a problem, the exit code is 1.
//
// Stage A: the app has an ad hoc signature with no hardened runtime
// (decision I18), and the package has no signature. No customer gets them
// (decision I16).

/** The root folder of the repository: three folders above dist/src/macos-release/. */
const repository = fileURLToPath(new URL("../../..", import.meta.url));
/** The folder of the app and of the package. Git ignores it. */
const output = join(repository, "macos-package");

if (process.platform !== "darwin") {
  console.error("bun run package:mac runs only on macOS.");
  process.exit(1);
}
try {
  const built = await new PackageBuild(repository, (line) => console.log(line)).make(output);
  for (const line of built.results.flatMap((result) => result.report())) console.log(line);
  if (built.results.every((result) => result.passed)) {
    console.log(`Each release check passed. The package is ${built.packagePath}. It is a package of stage A: do not give it to a customer.`);
  } else {
    console.error("A release check found a problem. Do not use this app or this package.");
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`bun run package:mac stopped. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
