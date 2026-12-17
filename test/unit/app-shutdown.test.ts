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

test("the start of a new version starts the shutdown first, and releases the lock, starts the new version and ends the process only after the end of the capture", async () => {
  const app = new FakeApp();
  const shutdown = AppShutdown.watch(app);
  const steps: string[] = [];
  shutdown.onStart(() => steps.push("shutdown"));
  const end = Promise.withResolvers<void>();
  const capture = {
    quit: () => {
      steps.push("capture quit");
      return end.promise;
    },
  };

  const restart = shutdown.startNewVersion(capture);
  await Promise.resolve();
  assert.deepEqual({ steps, restartSteps: app.restartSteps, started: shutdown.hasStarted }, { steps: ["shutdown", "capture quit"], restartSteps: [], started: true });
  end.resolve();
  await restart;

  assert.deepEqual(app.restartSteps, ["release lock", "relaunch []", "exit 0"]);
  // `app.exit()` sends no `before-quit`: the app does not quit.
  assert.deepEqual({ held: app.held, ends: app.ends }, { held: 0, ends: 0 });
});

test("with no capture, the start of a new version starts the shutdown and the new version at once", async () => {
  const app = new FakeApp();
  const shutdown = AppShutdown.watch(app);

  await shutdown.startNewVersion(undefined);

  assert.equal(shutdown.hasStarted, true);
  assert.deepEqual(app.restartSteps, ["release lock", "relaunch []", "exit 0"]);
});
