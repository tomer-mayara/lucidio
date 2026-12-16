import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CommandRunner } from "./command-runner.ts";
import { DevelopmentApp } from "./development-app.ts";

// `bun run app` (rule 25 of the macOS plan, work item 10) starts the Lucidio
// app in development. The command first runs `bun run build`. Then Node runs
// this file from dist/src/macos-release/. On a Mac, DevelopmentApp makes a
// copy of the Electron.app of node_modules with the name "Lucidio", when the
// copy is not there. Thus the menu bar says "Lucidio", not "Electron". On
// Linux and Windows, it gives the Electron of node_modules.
//
// The app gets the path of the repository and then the arguments of this
// command, as with `electron .`. It writes to the same terminal. A SIGINT or
// a SIGTERM of this command goes to the app. The command ends when the app
// ends, with the exit code of the app, or 1 when a signal stopped the app.
// When DevelopmentApp cannot make the copy, the command writes the reason
// and ends with the exit code 1, and the app does not start.

/** The root folder of the repository: three folders above dist/src/macos-release/. */
const repository = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runner = new CommandRunner();

try {
  const program = await DevelopmentApp.of(repository, runner, (line) => console.log(line)).program();
  process.exitCode = await runner.runInTerminal(program, [repository, ...process.argv.slice(2)]);
} catch (error) {
  console.error(`bun run app stopped. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
