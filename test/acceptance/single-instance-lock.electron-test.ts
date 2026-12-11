import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppProcess } from "../fixtures/app-process.ts";
import { ClaudeTestSite } from "../fixtures/claude-test-site/claude-test-site.ts";
import { Poll } from "../fixtures/poll.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

// The single-instance lock of the app (plan of the policy file and the OTEL
// records, item 6 and "Risks"): only one app at a time uses a data folder,
// and thus the send buffer in it. The tests start the built app, as the
// employee starts it, because the lock is in the main process of the app.

/** The console error of a second app with the same data folder. */
const secondAppError = "Lucidio did not start. Another Lucidio app uses the same data folder.";
/** The longest wait for an app to open its capture, in ms. */
const startTimeout = 30_000;
/**
 * The removal of a data folder tries again after `ENOTEMPTY`, at most this
 * number of times. A kill stops the main process of the app, but the child
 * processes of Chromium can write to the data folder for a short time after
 * it. Then the folder has a new file while `rmSync` removes it.
 */
const removeTries = 10;
/** The wait before the first try again, in ms. Node adds this wait to each next wait. */
const removeDelay = 100;

/**
 * Starts the test sites. Gives a function that makes a new data folder, and a
 * function that starts an app with a data folder. At the end of the test, the
 * apps stop first, then the sites, and then the data folders go.
 */
async function openBench(t: TestContext) {
  const [site, claude] = await Promise.all([TestSite.start(), ClaudeTestSite.start()]);
  const apps: AppProcess[] = [];
  const folders: string[] = [];
  t.after(async () => {
    try {
      await Promise.all(apps.map((app) => app.kill()));
      await Promise.all([site.close(), claude.close()]);
    } finally {
      for (const folder of folders) rmSync(folder, { recursive: true, force: true, maxRetries: removeTries, retryDelay: removeDelay });
    }
  });
  return {
    newDataFolder: (): string => {
      const folder = mkdtempSync(join(tmpdir(), "lucidio-lock-test-"));
      folders.push(folder);
      return folder;
    },
    start: (dataFolder: string): AppProcess => {
      const app = AppProcess.start({ "chatgpt-webapp": site.url, "claude-webapp": claude.url }, dataFolder);
      apps.push(app);
      return app;
    },
  };
}

/** The names of the run files of the send buffer in the data folder: one for each app that opened its capture there, until the next start deletes it. */
function runFiles(dataFolder: string): string[] {
  try {
    return readdirSync(join(dataFolder, "event-log"))
      .filter((name) => name.endsWith(".run.json"))
      .sort();
  } catch {
    return [];
  }
}

/** Waits until `app` opens its capture: the send buffer in the data folder has a run file that is not in `before`. Resolves with its name. */
function newRunFile(app: AppProcess, dataFolder: string, before: readonly string[] = []): Promise<string> {
  return Poll.until(
    "new run file in the send buffer",
    () => {
      const found = runFiles(dataFolder).find((name) => !before.includes(name));
      if (found === undefined && !app.running) throw new Error(`The app ended before it opened its capture. ${app.report}`);
      return found;
    },
    startTimeout,
  );
}

test("a second app with the same data folder stops before it captures, with one console error and exit code 1, and an app with another data folder runs", async (t) => {
  const bench = await openBench(t);
  const dataFolder = bench.newDataFolder();
  const first = bench.start(dataFolder);
  const firstRun = await newRunFile(first, dataFolder);

  const second = bench.start(dataFolder);

  assert.equal(await second.exit(), "exit code 1", second.report);
  assert.deepEqual(second.errorLines, [secondAppError]);
  assert.deepEqual(runFiles(dataFolder), [firstRun]);
  const otherFolder = bench.newDataFolder();
  const other = bench.start(otherFolder);
  await newRunFile(other, otherFolder);
  assert.ok(first.running, first.report);
});

test("a lock that a crash left does not stop the next start with the same data folder", async (t) => {
  const bench = await openBench(t);
  const dataFolder = bench.newDataFolder();
  const crashed = bench.start(dataFolder);
  const crashedRun = await newRunFile(crashed, dataFolder);
  await crashed.kill();

  const next = bench.start(dataFolder);

  await newRunFile(next, dataFolder, [crashedRun]);
  assert.ok(!next.errorLines.includes(secondAppError), next.report);
});
