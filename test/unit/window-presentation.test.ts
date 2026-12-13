import assert from "node:assert/strict";
import { test } from "node:test";
import { ScreenPresentation, type WindowPresentation } from "../../src/lucidio-app/shell/window-presentation.ts";

/** A new window that records how the presentation shows it. */
class FakeWindow {
  readonly calls: string[] = [];

  setIgnoreMouseEvents(ignore: boolean): void {
    this.calls.push(`setIgnoreMouseEvents(${ignore})`);
  }

  showInactive(): void {
    this.calls.push("showInactive()");
  }
}

/** What each presentation gives: the options of a new window, the keyboard focus, and the calls that show a new window. */
function resultOf(presentation: WindowPresentation): unknown {
  const screen = new ScreenPresentation(presentation);
  const window = new FakeWindow();
  screen.showNew(window);
  return { options: screen.windowOptions(), givesFocus: screen.givesFocus, calls: window.calls };
}

test("a normal window shows when Electron makes it, and gives the keyboard focus to its pages", () => {
  assert.deepEqual(resultOf("normal"), { options: { show: true }, givesFocus: true, calls: [] });
});

test("a hidden window never shows, and never gives the keyboard focus", () => {
  assert.deepEqual(resultOf("hidden"), { options: { show: false }, givesFocus: false, calls: [] });
});

test("a background window shows after Electron makes it, transparent, with no focus and no mouse events", () => {
  assert.deepEqual(resultOf("background"), {
    options: { show: false, opacity: 0, hasShadow: false, skipTaskbar: true },
    givesFocus: false,
    calls: ["setIgnoreMouseEvents(true)", "showInactive()"],
  });
});
