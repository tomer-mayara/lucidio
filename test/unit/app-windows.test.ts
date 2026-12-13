import assert from "node:assert/strict";
import { test } from "node:test";
import { AppWindows } from "../../src/lucidio-app/shell/app-windows.ts";
import { FakeWindowWithPages } from "../fixtures/fake-window-with-pages.ts";

// The windows of the app, and the window in front (plan of more AI products,
// "Windows, the product bar and pages", ticket T11). A product item of the
// menu selects its product in the window in front: the window that had the
// focus last. When no window had the focus, it is the newest window. The
// tests start the app in the background, so no window has the focus there.
// Here the windows are fakes: see FakeWindowWithPages.

/** The windows of an app with `count` windows, in the order that they opened. */
function appWithWindows(count: number): { windows: AppWindows; opened: FakeWindowWithPages[] } {
  const windows = new AppWindows();
  const opened = Array.from({ length: count }, () => new FakeWindowWithPages());
  for (const window of opened) windows.add(window);
  return { windows, opened };
}

/** The products that each window selected, in the order that the windows opened. */
function selectionsOf(opened: readonly FakeWindowWithPages[]): string[][] {
  return opened.map((window) => [...window.selections]);
}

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
  const windows = new AppWindows();
  const first = new FakeWindowWithPages();
  windows.add(first);
  first.focus();
  const second = new FakeWindowWithPages();
  windows.add(second);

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

test("with no window, a selection does nothing", async () => {
  const windows = new AppWindows();

  await windows.select("claude-webapp");
});

test("after the last window closed, a selection does nothing", async () => {
  const { windows, opened } = appWithWindows(1);
  opened[0]?.focus();

  opened[0]?.close();
  await windows.select("claude-webapp");

  assert.deepEqual(selectionsOf(opened), [[]]);
});
