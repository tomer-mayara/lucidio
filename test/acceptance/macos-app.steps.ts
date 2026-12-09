import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { After, Before, Given, Then, When, type World } from "@cucumber/cucumber";
import { type FolderState, FolderStates } from "../fixtures/macos-release/folder-state.ts";
import { LocalPort } from "../fixtures/macos-release/local-port.ts";
import { MacosTestBuild } from "../fixtures/macos-release/macos-test-build.ts";
import { type AppStartEnd, PackagedAppStart } from "../fixtures/macos-release/packaged-app-start.ts";

// The scenarios with the tag @macos-app (rule 24 of the macOS plan). Only
// `bun run test:macos` runs them, on a Mac. They start the packaged app of
// the runner from its temporary folder with one argument, and with no
// Playwright. Rule 4 then stops the app before it opens a window or a data
// folder. Each start also gets a home folder in the folder of the scenario
// (HOME and CFFIXED_USER_HOME), so that an app that does not stop cannot
// open the data folder of the person. After each scenario, a hook checks
// that the data folder of the person did not change, and that the app made
// no data folder in the home folder of the scenario.

/** The message of rule 4 when a program starts the packaged app with one argument. */
const ruleFourMessage = "Lucidio did not start. A packaged app accepts no command-line arguments, but this start had 1.";
/** The data folder of the person who runs the tests. The scenarios never read a file or a name in it. */
const dataFolder = join(homedir(), "Library", "Application Support", "Lucidio");
/** The longest time of a step that starts the app, in ms. */
const startTimeout = 60_000;

interface MacosAppWorld extends World {
  /** A new folder for the files of the scenario. The scenario deletes it at its end. */
  folder: string;
  /** The data folder of the person before the scenario. */
  dataFolderBefore: FolderState;
  /** The path of the packaged app. */
  app?: string;
  /** How the last start of the app ended. */
  end?: AppStartEnd;
  /** The port of the debug switch of the last start. */
  port?: LocalPort;
  /** The file that the script of the scenario writes when it runs. */
  marker?: string;
}

/** The environment of a start: only the path of the programs, and a home folder in the folder of the scenario. */
function environment(world: MacosAppWorld, more: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  const home = join(world.folder, "home");
  mkdirSync(home, { recursive: true });
  return { PATH: process.env.PATH, HOME: home, CFFIXED_USER_HOME: home, ...more };
}

/** The last start of the app, and the app of the scenario. Fails when no step started the app. */
function lastEnd(world: MacosAppWorld): AppStartEnd {
  assert.ok(world.end !== undefined, "No step started the app.");
  return world.end;
}

/** The app stopped because of rule 4: exit code 1 and the message of rule 4, not a signal or a crash. */
function assertRuleFourStop(end: AppStartEnd): void {
  const report = `Exit code ${String(end.exitCode)}, signal ${String(end.signal)}. Error output: ${end.errorOutput}`;
  assert.equal(end.signal, null, report);
  assert.equal(end.exitCode, 1, report);
  assert.ok(end.errorOutput.includes(ruleFourMessage), report);
}

Before({ tags: "@macos-app" }, function (this: MacosAppWorld) {
  this.folder = mkdtempSync(join(tmpdir(), "lucidio-macos-app-"));
  this.dataFolderBefore = FolderStates.of(dataFolder);
});

After({ tags: "@macos-app" }, function (this: MacosAppWorld) {
  const dataFolderInHome = existsSync(join(this.folder, "home", "Library", "Application Support", "Lucidio"));
  rmSync(this.folder, { recursive: true, force: true });
  assert.deepEqual(FolderStates.of(dataFolder), this.dataFolderBefore, `The scenario changed ${dataFolder}, or made it.`);
  assert.equal(dataFolderInHome, false, "The app made a data folder in the home folder of the scenario.");
});

Given("the packaged Lucidio app", function (this: MacosAppWorld) {
  this.app = MacosTestBuild.app();
  assert.ok(this.app !== undefined, `Run this scenario with bun run test:macos. The runner gives the path of the packaged app in ${MacosTestBuild.appVariable}.`);
});

When("a program starts the app with {string}", { timeout: startTimeout }, async function (this: MacosAppWorld, argument: string) {
  assert.ok(this.app !== undefined, "No step gave the packaged app.");
  const port = /^--remote-debugging-port=(\d+)$/.exec(argument)?.[1];
  if (port !== undefined) {
    this.port = new LocalPort(Number(port));
    const before = await this.port.tryToConnect();
    // The scenario does not touch a program that listens on the port. It only stops.
    assert.equal(before, "refused", `Before the start, a program listens on port ${port} (${before}). Stop that program, and run bun run test:macos again.`);
  }
  this.end = await new PackagedAppStart(this.app).run([argument], environment(this), this.port);
});

When("a program starts the app with ELECTRON_RUN_AS_NODE and a script", { timeout: startTimeout }, async function (this: MacosAppWorld) {
  assert.ok(this.app !== undefined, "No step gave the packaged app.");
  this.marker = join(this.folder, "marker.txt");
  const script = join(this.folder, "script.js");
  writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(this.marker)}, "The script ran.");\n`);
  // With the fuse RunAsNode on, Electron runs the script as Node. With the
  // fuse off, Electron ignores the variable and starts as the app, with the
  // path of the script as its one argument. Then rule 4 stops the app.
  this.end = await new PackagedAppStart(this.app).run([script], environment(this, { ELECTRON_RUN_AS_NODE: "1" }));
});

Then("the app stops with an error before it opens a window", function (this: MacosAppWorld) {
  assertRuleFourStop(lastEnd(this));
});

Then("no program can connect to port {int}", async function (this: MacosAppWorld, port: number) {
  const end = lastEnd(this);
  const local = this.port;
  assert.ok(local?.port === port, `The start did not have the debug switch for port ${port}.`);
  assert.ok(end.triesWhileRunning.length > 0, "The app ended before the first try to connect to the port.");
  assert.deepEqual([...new Set(end.triesWhileRunning)], ["refused"], "A try to connect to the port while the app ran was not refused.");
  assert.equal(end.tryAfterEnd, "refused", "The try to connect to the port right after the end of the app was not refused.");
  assert.equal(await local.tryToConnect(), "refused");
});

Then("the script does not run", function (this: MacosAppWorld) {
  assert.ok(this.marker !== undefined, "No step started the app with a script.");
  assert.equal(existsSync(this.marker), false, "The script ran: it wrote its marker file.");
  // The marker is also absent when the app crashed before the script could run. Thus the app must have stopped because of rule 4.
  assertRuleFourStop(lastEnd(this));
});
