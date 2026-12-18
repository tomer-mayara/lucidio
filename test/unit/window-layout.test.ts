import assert from "node:assert/strict";
import { test } from "node:test";
import { ScriptedWindowLayout } from "../fixtures/scripted-window-layout.ts";
import { WindowLayout } from "../fixtures/window-layout.ts";

const { beforeMenuBar, beforePageFit, last } = ScriptedWindowLayout;

test("a visible Linux menu bar delays the page measurement until the content gets shorter", async () => {
  const window = new ScriptedWindowLayout(true, [beforeMenuBar, last]);
  const layout = await WindowLayout.waitForPage(() => window.measure(), 1000);

  assert.deepEqual(layout, { id: 1, bounds: { x: 0, y: 36, width: 1200, height: 797 }, width: 1200, height: 833 });
  assert.equal(window.reads, 2);
});

test("Linux CI race: the page measurement waits until the page fills the shorter content", async () => {
  const window = new ScriptedWindowLayout(true, [beforeMenuBar, beforePageFit, last]);
  const layout = await WindowLayout.waitForPage(() => window.measure(), 1000);

  assert.deepEqual(layout, { id: 1, bounds: { x: 0, y: 36, width: 1200, height: 797 }, width: 1200, height: 833 });
  assert.equal(window.reads, 3);
});

test("a hidden menu bar lets the page keep the first measured bounds", async () => {
  const window = new ScriptedWindowLayout(false, [beforeMenuBar]);
  const layout = await WindowLayout.waitForPage(() => window.measure(), 1000);

  assert.deepEqual(layout, { id: 1, bounds: { x: 0, y: 36, width: 1200, height: 824 }, width: 1200, height: 860 });
  assert.equal(window.reads, 1);
});
