import assert from "node:assert/strict";
import { test } from "node:test";
import { AppWindows } from "../../src/lucidio-app/shell/app-windows.ts";
import { FakeAppState } from "../fixtures/fake-app-state.ts";
import { FakeWindowWithPages } from "../fixtures/fake-window-with-pages.ts";

// The windows of the app, and the window in front (plan of more AI products,
// "Windows, the product bar and pages", tickets T11 and T12). A product item
// of the menu selects its product in the window in front: the window that had
// the focus last. When no window had the focus, it is the newest window. The
// tests start the app in the background, so no window has the focus there.
// Here the windows are fakes: see FakeWindowWithPages.

/**
 * The windows of an app, with no window open. Each window comes from one
 * function, as `main.ts` gives it: a fake window in the background, with the
 * state of the app `state`. `quits` counts the calls of the quit function.
 */
function appWindows(state = new FakeAppState("chatgpt-webapp")): { windows: AppWindows<FakeWindowWithPages>; quits: { count: number } } {
  const quits = { count: 0 };
  const windows = new AppWindows({ newWindow: () => new FakeWindowWithPages(state, "background"), quit: () => (quits.count += 1) });
  return { windows, quits };
}

/** The windows of an app that opened `count` windows, in the order that they opened. */
function appWithWindows(count: number): { windows: AppWindows<FakeWindowWithPages>; opened: FakeWindowWithPages[]; quits: { count: number } } {
  const { windows, quits } = appWindows();
  const opened = Array.from({ length: count }, () => windows.open());
  return { windows, opened, quits };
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
  const first = windows.open();
  first.focus();
  const second = windows.open();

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
  const first = windows.open();
  await windows.select("claude-webapp");

  const second = windows.open();

  assert.deepEqual([first.first, second.first], ["chatgpt-webapp", "claude-webapp"]);
  assert.deepEqual(selectionsOf([first, second]), [["claude-webapp"], []]);
});

test("the first window and each new window open in the same way: with the one function that main.ts gives, here in the background", () => {
  const { windows } = appWindows();

  const opened = [windows.open(), windows.open(), windows.open()];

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
  const first = windows.open();
  const second = windows.open();
  first.close();
  const third = windows.open();

  second.close();
  assert.equal(quits.count, 0);
  third.close();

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
