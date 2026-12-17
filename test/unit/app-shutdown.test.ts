import assert from "node:assert/strict";
import { test } from "node:test";
import { AppShutdown } from "../../src/lucidio-app/shell/app-shutdown.ts";
import { FakeApp } from "../fixtures/fake-app.ts";

// The shutdown of the app (ticket ER15): one flag for the app. The first quit sets it, and so does the start of a new
// version. The windows read it: then they go out of view, and no command opens or changes a page.

test("the first quit starts the shutdown one time: each listener gets one call, also after a second quit, and a later listener gets its call at once", () => {
  const app = new FakeApp();
  const shutdown = AppShutdown.watch(app);
  const calls: string[] = [];
  shutdown.onStart(() => calls.push("first"));
  shutdown.onStart(() => calls.push("second"));
  assert.equal(shutdown.hasStarted, false);

  app.quit();
  app.quit();
  shutdown.onStart(() => calls.push("later"));

  assert.equal(shutdown.hasStarted, true);
  assert.deepEqual(calls, ["first", "second", "later"]);
  // The shutdown does not hold the quit: with no capture, the app quits at once.
  assert.deepEqual({ held: app.held, ends: app.ends }, { held: 0, ends: 2 });
});

/** The capture of the app, as the end of the process ends it. */
type EndingCapture = Parameters<AppShutdown["startNewVersion"]>[0];

/**
 * Ends the process with `end`, while the capture holds its quit. Checks that
 * the shutdown starts first, and that the end waits for the quit of the
 * capture. Resolves with the app when `end` has ended. `app.exit()` sends no
 * `before-quit`: the app does not quit.
 */
async function endWithHeldCapture(end: (shutdown: AppShutdown, capture: EndingCapture) => Promise<void>): Promise<FakeApp> {
  const app = new FakeApp();
  const shutdown = AppShutdown.watch(app);
  const steps: string[] = [];
  shutdown.onStart(() => steps.push("shutdown"));
  const quit = Promise.withResolvers<void>();
  const capture = {
    quit: () => {
      steps.push("capture quit");
      return quit.promise;
    },
  };

  const ending = end(shutdown, capture);
  await Promise.resolve();
  assert.deepEqual({ steps, restartSteps: app.restartSteps, started: shutdown.hasStarted }, { steps: ["shutdown", "capture quit"], restartSteps: [], started: true });
  quit.resolve();
  await ending;

  assert.deepEqual({ held: app.held, ends: app.ends }, { held: 0, ends: 0 });
  return app;
}

test("the start of a new version starts the shutdown first, and releases the lock, starts the new version and ends the process only after the end of the capture", async () => {
  const app = await endWithHeldCapture((shutdown, capture) => shutdown.startNewVersion(capture));

  assert.deepEqual(app.restartSteps, ["release lock", "relaunch []", "exit 0"]);
});

test("with no capture, the start of a new version starts the shutdown and the new version at once", async () => {
  const app = new FakeApp();
  const shutdown = AppShutdown.watch(app);

  await shutdown.startNewVersion(undefined);

  assert.equal(shutdown.hasStarted, true);
  assert.deepEqual(app.restartSteps, ["release lock", "relaunch []", "exit 0"]);
});

// A page that cannot be made does not change the selected product (ticket ER16). When the first window of the app cannot
// open, the app has no window: it stops as at the start of a new version, with no new start and with code 1.

test("A page that cannot be made does not change the selected product: the stop after a failed start starts the shutdown first, and releases the lock and exits with code 1 only after the end of the capture", async () => {
  const app = await endWithHeldCapture((shutdown, capture) => shutdown.stopFailedStart(capture));

  assert.deepEqual(app.restartSteps, ["release lock", "exit 1"]);
});
