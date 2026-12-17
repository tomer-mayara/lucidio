import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PackageBuild } from "../src/macos-release/package-build.ts";
import { MacosTestBuild } from "./fixtures/macos-release/macos-test-build.ts";

/**
 * `bun run test:macos` (rule 24 of the macOS plan), only on a Mac. Node runs
 * this file from dist/test/ after `bun run build`. The runner makes the app
 * and the package in a new temporary folder, with no Apple account, no key
 * and no sudo, and runs the release checks (rule 16). Then it runs the
 * Mac-only tests (`*.macos-test.js`), including the two temporary windows
 * in the switcher test. The scenarios with the tag `@macos-app` stop the
 * packaged app before it opens a data folder. At the end, the runner deletes
 * the folder. It never installs the package. `bun run check` does not run
 * this command, because it makes an app of about 250 MB.
 */
class MacosTestRunner {
  /** The script of Cucumber, in the repository. */
  private static readonly cucumber = join("node_modules", "@cucumber", "cucumber", "bin", "cucumber.js");

  constructor(
    /** The root folder of the repository. */
    private readonly repository: string,
  ) {}

  /** Runs each part, also after a part that failed. Gives the exit code: 0 when each part passed. */
  async run(): Promise<number> {
    const folder = mkdtempSync(join(tmpdir(), "lucidio-macos-test-"));
    try {
      const built = await new PackageBuild(this.repository, (line) => console.log(line)).make(folder);
      for (const line of built.results.flatMap((result) => result.report())) console.log(line);
      const checks = built.results.every((result) => result.passed);
      const env = { ...process.env, ...MacosTestBuild.variables(built.app, built.packagePath) };
      // Two tests that open separate apps cannot both own keyboard focus.
      const tests = this.part("The Mac-only tests", ["--test", "--test-concurrency=1", "dist/test/**/*.macos-test.js"], env);
      const scenarios = this.part(
        "The scenarios with the tag @macos-app",
        [MacosTestRunner.cucumber, "--tags", "@macos-app and not @wip", "--import", "dist/test/acceptance/macos-app.steps.js", "test/acceptance/macos-app.feature"],
        env,
      );
      console.log("");
      console.log(`The release checks: ${checks ? "passed" : "FAILED"}.`);
      console.log(`The Mac-only tests: ${tests ? "passed" : "FAILED"}.`);
      console.log(`The scenarios with the tag @macos-app: ${scenarios ? "passed" : "FAILED"}.`);
      return checks && tests && scenarios ? 0 : 1;
    } finally {
      rmSync(folder, { recursive: true, force: true });
      console.log(`Deleted ${folder}.`);
    }
  }

  /** Runs Node with `args` in the repository, and shows its output. Gives true when it ended with the exit code 0. */
  private part(name: string, args: readonly string[], env: NodeJS.ProcessEnv): boolean {
    console.log("");
    console.log(`${name}:`);
    const result = spawnSync(process.execPath, args, { cwd: this.repository, env, stdio: "inherit" });
    if (result.error !== undefined) console.error(`${name} did not start. ${result.error.message}`);
    return result.status === 0;
  }
}

if (process.platform !== "darwin") {
  console.error("bun run test:macos runs only on macOS.");
  process.exit(1);
}
try {
  // The root folder of the repository: two folders above dist/test/.
  process.exitCode = await new MacosTestRunner(fileURLToPath(new URL("../..", import.meta.url))).run();
} catch (error) {
  console.error(`bun run test:macos stopped. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
