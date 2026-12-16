import assert from "node:assert/strict";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DevelopmentRun } from "../fixtures/macos-release/development-run.ts";
import { LaunchServices } from "../fixtures/macos-release/launch-services.ts";
import { PackagedApp } from "../fixtures/macos-release/packaged-app.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// The name "Lucidio" in development (rule 25 of the macOS plan, work item
// 10). The user of `bun run app` is a developer. Thus this test is the
// specification of the scenario of rule 25, as for the development settings
// of the AI products:
//
//   Scenario: The app in development has the name Lucidio on a Mac
//     Given a developer on a Mac built the Lucidio app
//     When the developer starts it with "bun run app"
//     Then macOS gives the app the name "Lucidio"
//     And the app reads the development settings
//     And the Electron app of node_modules keeps the name "Electron"
//
// `bun run test` builds the code first. The test then starts the entry point
// of `bun run app` from dist/ with the runtime of the test. In Node, this is
// the command of `bun run app`. The app gets the test sites, a new data
// folder and the window in the background. macOS gives the name of an app in
// LaunchServices, so the test runs only on a Mac.

/** The test reads the name of the app from LaunchServices of macOS. */
const macOSOnly = { skip: process.platform === "darwin" ? false : "The test needs LaunchServices of macOS.", timeout: 120_000 };

/** The Electron.app of node_modules. */
const electronApp = RepositoryFolder.path("node_modules", "electron", "dist", "Electron.app");

/**
 * The copy of Electron.app that `bun run app` starts on a Mac:
 * `node_modules/.cache/lucidio-development/<Electron version>/Electron.app`.
 * LaunchServices gives the real path, with no symbolic link.
 */
function copyOfElectron(): string {
  const manifest = JSON.parse(readFileSync(RepositoryFolder.path("node_modules", "electron", "package.json"), "utf8")) as { version: string };
  return join(realpathSync(RepositoryFolder.path()), "node_modules", ".cache", "lucidio-development", manifest.version, "Electron.app");
}

/** The names of the run files in the send buffer of the data folder: one for each start of the app that opened its capture there. */
function runFiles(dataFolder: string): string[] {
  try {
    return readdirSync(join(dataFolder, "event-log")).filter((name) => name.endsWith(".run.json"));
  } catch {
    return [];
  }
}

test('bun run app on a Mac: macOS gives the app the name "Lucidio", the app reads the development settings, and the Electron app of node_modules keeps the name "Electron"', macOSOnly, async (t) => {
  const run = await DevelopmentRun.start(t);
  let pageAsked = false;
  void run.site.accountRequested().then(() => {
    pageAsked = true;
  });

  const app = await run.app();
  assert.equal(app.name, "Lucidio", run.command.report);
  assert.equal(app.bundlePath, copyOfElectron(), run.command.report);

  // The app reads the development settings: it opens the test site of ChatGPT, and its capture in the new data folder.
  await run.waitFor("request of the page to the test site of ChatGPT", () => (pageAsked ? true : undefined));
  await run.waitFor("run file of the app in the new data folder", () => (runFiles(run.dataFolder).length > 0 ? true : undefined));

  const original = new PackagedApp(electronApp).infoPlist();
  assert.equal(original.CFBundleName, "Electron");
  assert.equal(original.CFBundleDisplayName, "Electron");

  // The command gives the signal to the app. The app quits, and the command ends with the exit code of the app.
  run.command.terminate();
  assert.equal(await run.command.exit(), "exit code 0", run.command.report);
  assert.equal(LaunchServices.runs(app.pid), false, `The app still runs after the end of bun run app. ${run.command.report}`);
});
