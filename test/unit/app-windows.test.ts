import assert from "node:assert/strict";
import { test } from "node:test";
import { AppShutdown } from "../../src/lucidio-app/shell/app-shutdown.ts";
import { AppWindows } from "../../src/lucidio-app/shell/app-windows.ts";
import { type ConsoleReport, ErrorConsole } from "../../src/lucidio-app/shell/error-console.ts";
import { FakeApp } from "../fixtures/fake-app.ts";
import { FakeAppState } from "../fixtures/fake-app-state.ts";
import { FakeWindowWithPages } from "../fixtures/fake-window-with-pages.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";

// The windows of the app, and the window in front (plan of more AI products,
// "Windows, the product bar and pages", tickets T11 and T12). A product item
// of the menu selects its product in the window in front: the window that had
// the focus last. When no window had the focus, it is the newest window. The
// tests start the app in the background, so no window has the focus there.
// Here the windows are fakes: see FakeWindowWithPages.

/** The windows of an app in a test, and what a test reads from them. */
interface TestAppWindows {
  readonly windows: AppWindows<FakeWindowWithPages>;
  /** The number of calls of the quit function. */
  readonly quits: { count: number };
  readonly app: FakeApp;
  /** Each console error of the windows, in their order. */
  readonly errors: [string, unknown][];
  /** Each stop of the app after a failed start. Each resolves when the process ended. */
  readonly stops: Promise<void>[];
  /** The next window that the function makes throws this error, as a window that cannot open (ticket ER16). */
  nextWindowFailure: Error | undefined;
}

/**
 * The windows of an app, with no window open. Each window comes from one
 * function, as `main.ts` gives it: a fake window in the background, with the
 * state of the app `state`. `quits` counts the calls of the quit function.
 * The first quit of `app` starts the shutdown of the app, as in `main.ts`.
 * The stop after a failed start is the stop of the shutdown, with no capture.
 * The console errors go to `reportError` when a test gives it, else to
 * `errors`.
 */
function appWindows(state = new FakeAppState("chatgpt-webapp"), reportError?: ConsoleReport): TestAppWindows {
  const app = new FakeApp();
  const shutdown = AppShutdown.watch(app);
  const parts: Omit<TestAppWindows, "windows"> = { quits: { count: 0 }, app, errors: [], stops: [], nextWindowFailure: undefined };
  const windows = new AppWindows({
    newWindow: () => {
      const failure = parts.nextWindowFailure;
      parts.nextWindowFailure = undefined;
      if (failure !== undefined) throw failure;
      return new FakeWindowWithPages(state, "background");
    },
    quit: () => (parts.quits.count += 1),
    shutdown,
    reportError: reportError ?? ((message: string, error: unknown) => parts.errors.push([message, error])),
    stopFailedStart: () => void parts.stops.push(shutdown.stopFailedStart(undefined)),
  });
  return Object.assign(parts, { windows });
}

/** Opens a new window of `windows`, as "New Window" does. Fails when no window opened. */
function openWindow(windows: AppWindows<FakeWindowWithPages>): FakeWindowWithPages {
  const window = windows.open();
  assert.ok(window !== undefined, "No window opened.");
  return window;
}

/** The windows of an app that opened `count` windows, in the order that they opened. */
function appWithWindows(count: number): { windows: AppWindows<FakeWindowWithPages>; opened: FakeWindowWithPages[]; quits: { count: number }; app: FakeApp } {
  const { windows, quits, app } = appWindows();
  const opened = Array.from({ length: count }, () => openWindow(windows));
  return { windows, opened, quits, app };
}

/** The products that each window selected, in the order that the windows opened. */
function selectionsOf(opened: readonly FakeWindowWithPages[]): string[][] {
  return opened.map((window) => [...window.selections]);
}

test("Switch Agent… uses the last focused window that has not started to close", () => {
  const { windows, opened } = appWithWindows(3);
  const [first, second] = opened;
  const pickerOpens = () => opened.map((window) => window.pickerOpens);
  first.focus();
  second.focus();

  windows.openPicker();
  assert.deepEqual(pickerOpens(), [0, 1, 0]);

  second.startClose();
  windows.openPicker();
  assert.deepEqual(pickerOpens(), [1, 1, 0]);
  assert.deepEqual(selectionsOf(opened), [[], [], []]);
});

test("without a focused window, Switch Agent… uses the newest open window or does nothing", () => {
  const { windows, opened } = appWithWindows(2);
  const [first, second] = opened;

  windows.openPicker();
  assert.deepEqual([first.pickerOpens, second.pickerOpens], [0, 1]);

  second.close();
  first.startClose();
  windows.openPicker();
  assert.deepEqual([first.pickerOpens, second.pickerOpens], [0, 1]);
});

test("a selection goes to the window that had the focus last", async () => {
  const { windows, opened } = appWithWindows(3);
  const [first, second] = opened;

  second?.focus();
  first?.focus();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [["claude-webapp"], [], []]);
});

test("when no window had the focus, a selection goes to the newest window", async () => {
  const { windows, opened } = appWithWindows(2);

  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [[], ["claude-webapp"]]);
});

test("a new window that never had the focus is not the window in front when another window had the focus", async () => {
  const { windows } = appWindows();
  const first = openWindow(windows);
  first.focus();
  const second = openWindow(windows);

  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf([first, second]), [["claude-webapp"], []]);
});

test("when the window that had the focus last closes, a selection goes to the window that had the focus before it", async () => {
  const { windows, opened } = appWithWindows(3);
  const [first, second] = opened;
  first?.focus();
  second?.focus();

  second?.close();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [["claude-webapp"], [], []]);
});

test("when the newest window closes and no window had the focus, a selection goes to the newest open window", async () => {
  const { windows, opened } = appWithWindows(3);

  opened[2]?.close();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [[], ["claude-webapp"], []]);
});

// A window that closes (ticket T13). It stays open while the capture of its pages ends, but it is not the window in
// front any more: the employee closed it.

test("a window that starts to close is not the window in front: a selection goes to the window that had the focus before it", async () => {
  const { windows, opened } = appWithWindows(2);
  const [first, second] = opened;
  first?.focus();
  second?.focus();

  second?.startClose();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [["claude-webapp"], []]);
});

test("when no window had the focus and the newest window starts to close, a selection goes to the newest window that does not close", async () => {
  const { windows, opened } = appWithWindows(3);

  for (const window of opened.slice(1)) window.startClose();
  await windows.select("chatgpt-webapp");

  assert.deepEqual(selectionsOf(opened), [["chatgpt-webapp"], [], []]);
});

test("with no window, a selection does nothing", async () => {
  const { windows } = appWindows();

  await windows.select("claude-webapp");
});

test("after the last window closed, a selection does nothing", async () => {
  const { windows, opened } = appWithWindows(1);
  opened[0]?.focus();

  opened[0]?.close();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [[]]);
});

// A new window (ticket T12). Each window has its own bar and its own pages. The app quits when the last window closes
// (plan of more AI products, rule 9).

test("a new window shows the product that the employee selected last, in a window of the app", async () => {
  const { windows } = appWindows(new FakeAppState("chatgpt-webapp"));
  const first = openWindow(windows);
  await windows.select("claude-webapp");

  const second = openWindow(windows);

  assert.deepEqual([first.first, second.first], ["chatgpt-webapp", "claude-webapp"]);
  assert.deepEqual(selectionsOf([first, second]), [["claude-webapp"], []]);
});

test("the first window and each new window open in the same way: with the one function that main.ts gives, here in the background", () => {
  const { windows } = appWindows();

  const opened = [openWindow(windows), openWindow(windows), openWindow(windows)];

  assert.deepEqual(
    opened.map((window) => window.presentation),
    ["background", "background", "background"],
  );
  assert.equal(new Set(opened).size, 3);
});

test("when the last window closes, the windows call the quit function one time, and not before", () => {
  const { opened, quits } = appWithWindows(2);
  const [first, second] = opened;

  first?.close();
  assert.equal(quits.count, 0);
  second?.close();

  assert.equal(quits.count, 1);
});

test("when the employee opens a new window after a window closed, the app does not quit until the last open window closes", () => {
  const { windows, quits } = appWindows();
  const first = openWindow(windows);
  const second = openWindow(windows);
  first.close();
  const third = openWindow(windows);

  second.close();
  assert.equal(quits.count, 0);
  third.close();

  assert.equal(quits.count, 1);
});

// A page that cannot be made does not change the selected product (ticket ER16). A window that cannot open, for example
// because the page of its first product cannot be made, removes what it made and throws. The windows of the app do not
// keep it.

test("A page that cannot be made does not change the selected product: when the first window cannot open, the app writes one console error, keeps no window, releases the single-instance lock and exits with code 1", async () => {
  const app = appWindows();
  const failure = new Error("The page cannot be made.");
  app.nextWindowFailure = failure;

  const window = app.windows.open();
  await Promise.all(app.stops);

  assert.equal(window, undefined);
  assert.deepEqual(app.errors, [["Lucidio could not open the AI product.", failure]]);
  assert.deepEqual(app.app.restartSteps, ["release lock", "exit 1"]);
  // The app does not quit as after the close of its last window: `app.exit()` sends no `before-quit`.
  assert.deepEqual({ quits: app.quits.count, held: app.app.held, ends: app.app.ends }, { quits: 0, held: 0, ends: 0 });
  // While the process ends, New Window opens no window.
  assert.equal(app.windows.open(), undefined);
});

test("The console shows no private data of an error: when the first window cannot open with an error whose values cannot be read, the console line has only the operation, and the app still stops one time with code 1", async () => {
  const lines: string[] = [];
  const app = appWindows(undefined, new ErrorConsole({ error: (text) => lines.push(text) }).report);
  app.nextWindowFailure = Object.defineProperty(PrivateAddressError.load(), "code", {
    get: () => {
      throw new Error(`The test cannot read the code of ${PrivateAddressError.address}.`);
    },
  });

  const window = app.windows.open();
  await Promise.all(app.stops);

  assert.equal(window, undefined);
  assert.deepEqual(lines, ["Lucidio could not open the AI product."]);
  assert.equal(app.stops.length, 1);
  assert.deepEqual(app.app.restartSteps, ["release lock", "exit 1"]);
});

test("A page that cannot be made does not change the selected product: when a later window cannot open, the app writes one console error, and the windows that exist go on", async () => {
  const app = appWindows();
  const first = openWindow(app.windows);
  const failure = new Error("The page cannot be made.");
  app.nextWindowFailure = failure;

  const late = app.windows.open();
  await app.windows.select("claude-webapp");
  const next = openWindow(app.windows);

  assert.equal(late, undefined);
  assert.deepEqual(app.errors, [["Lucidio could not open the AI product.", failure]]);
  assert.deepEqual(app.stops, []);
  assert.deepEqual(app.app.restartSteps, []);
  // The window in front is the newest window that opened, as before the failure.
  assert.deepEqual(selectionsOf([first, next]), [["claude-webapp"], []]);
  first.close();
  assert.equal(app.quits.count, 0);
  next.close();
  assert.equal(app.quits.count, 1);
});

// The shutdown of the app (ticket ER15). The first quit, or the start of a new version, starts it. While the quit waits
// for the capture of the pages, no command opens or changes a page.

test("after the start of the shutdown, each window goes out of view, New Window opens no window, and a product item and Switch Agent… do nothing and save no choice", async () => {
  const state = new FakeAppState("chatgpt-webapp");
  const { windows, app } = appWindows(state);
  const opened = [openWindow(windows), openWindow(windows)];
  opened[0]?.focus();

  app.quit();
  const late = windows.open();
  await windows.select("claude-webapp");
  windows.openPicker();

  assert.equal(late, undefined);
  assert.deepEqual(
    opened.map(({ hiddenForQuit, selections, pickerOpens }) => ({ hiddenForQuit, selections, pickerOpens })),
    [
      { hiddenForQuit: true, selections: [], pickerOpens: 0 },
      { hiddenForQuit: true, selections: [], pickerOpens: 0 },
    ],
  );
  assert.deepEqual(state.saved, []);
});

test("a window that closes when the shutdown starts still closes, and the app quits after the last window closed", () => {
  const { opened, quits, app } = appWithWindows(2);

  app.quit();
  for (const window of opened) window.close();

  assert.equal(quits.count, 1);
});

// A sign-in window (ticket T26). The page of a product opens it, not the windows of the app. Thus it is not a window
// with pages: it is never the window in front, and it does not keep the app open (plan of more AI products, rule 13).

test("with a sign-in window in front, a selection goes to the window with pages that had the focus last", async () => {
  const { windows, opened } = appWithWindows(2);
  opened[0]?.focus();
  const signInWindow = new FakeWindowWithPages();

  signInWindow.focus();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf([...opened, signInWindow]), [["claude-webapp"], [], []]);
});

test("the windows call the quit function when the last window with pages closes, also while a sign-in window is open", () => {
  const { opened, quits } = appWithWindows(1);
  const signInWindow = new FakeWindowWithPages();

  opened[0]?.close();
  assert.equal(quits.count, 1);
  signInWindow.close();

  assert.equal(quits.count, 1);
});
