import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PackageBuild } from "../../src/macos-release/package-build.ts";
import { CleanConsole } from "../fixtures/macos-install-check/clean-console.ts";
import { NodeInstallCheckFiles } from "../fixtures/macos-install-check/install-check-files.ts";
import { InstallCheckPackages } from "../fixtures/macos-install-check/install-check-packages.ts";
import { ProgramArguments } from "../fixtures/otel-collector/program-arguments.ts";

// Builds the two packages of the manual install check (work item 5 of the
// macOS plan), with no key, no Apple account and no sudo: version 1 with
// the version of package.json, and version 2 with the next patch version,
// from the same code. It does not change package.json. Run it after
// `bun run build`:
//
//   node dist/test/manual/macos-install-packages.js --out <absolute path of a new or empty folder>
//
// The folder gets Lucidio-<version 1>.pkg, Lucidio-<version 2>.pkg and
// SHA256SUMS, and a folder for each version with its app. Each build runs
// the release checks of rule 16. The exit code is 0 when each check passed,
// 1 after a failure or an error, and 2 after a wrong argument. CI does not
// run it. The packages are of stage A: no customer gets them (decision I16).

/** The root folder of the repository: three folders above dist/test/manual/. */
const repository = fileURLToPath(new URL("../../..", import.meta.url));

const out = ProgramArguments.read((args) => InstallCheckPackages.outFolder(args), InstallCheckPackages.usage);
if (out === undefined) {
  process.exitCode = 2;
} else if (process.platform !== "darwin") {
  console.error("The packages of the install check need macOS.");
  process.exitCode = 1;
} else {
  const output = CleanConsole.forThisMac({ line: (text) => console.log(text) });
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(repository, "package.json"), "utf8"));
    const version = typeof manifest === "object" && manifest !== null && "version" in manifest ? String(manifest.version) : "";
    const maker = new PackageBuild(repository, (line) => output.line(line));
    process.exitCode = await new InstallCheckPackages({ maker, files: new NodeInstallCheckFiles(), console: output, version }).make(out);
  } catch (error) {
    output.line(`The build of the packages stopped. ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
