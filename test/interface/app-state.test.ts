import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { AppState } from "../../src/lucidio-app/shell/app-state.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

/** The app offers ChatGPT and Claude, with ChatGPT first. */
const offered: readonly [Product, ...Product[]] = ["chatgpt-webapp", "claude-webapp"];
/** The name of the state file in the data folder. */
const fileName = "app-state.json";

/** Check the file and what the next start reads from it. */
function assertSaved(dataFolder: string, lastProduct: Product, switcherPinned: boolean): void {
  const path = join(dataFolder, fileName);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { version: 1, lastProduct, switcherPinned });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const reopened = AppState.open(dataFolder, offered);
  assert.equal(reopened.lastProduct, lastProduct);
  assert.equal(reopened.switcherPinned, switcherPinned);
}

test("pinning saves the current product and the next product selection keeps the pin", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  const state = AppState.open(dataFolder, offered);

  state.setSwitcherPinned(true);
  assertSaved(dataFolder, "chatgpt-webapp", true);
  state.save("claude-webapp");
  assertSaved(dataFolder, "claude-webapp", true);
});

test("a product selection saves the pin default and pinning or unpinning keeps the product", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  const state = AppState.open(dataFolder, offered);

  state.save("claude-webapp");
  assertSaved(dataFolder, "claude-webapp", false);
  state.setSwitcherPinned(true);
  assertSaved(dataFolder, "claude-webapp", true);
  state.setSwitcherPinned(false);
  assertSaved(dataFolder, "claude-webapp", false);
});

test("a later selection replaces the product in the state file", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  const state = AppState.open(dataFolder, offered);

  state.save("claude-webapp");
  state.save("chatgpt-webapp");

  assert.equal(state.lastProduct, "chatgpt-webapp");
  assert.equal(AppState.open(dataFolder, offered).lastProduct, "chatgpt-webapp");
});

test("a new file that an earlier write left, for example after a crash, does not stop a save, and the save removes it", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  // The write makes this file first, and then renames it to the state file.
  writeFileSync(join(dataFolder, `${fileName}.new`), '{"version":1,"lastPro');
  const state = AppState.open(dataFolder, offered);

  assert.doesNotThrow(() => state.save("claude-webapp"));

  assert.equal(AppState.open(dataFolder, offered).lastProduct, "claude-webapp");
  assert.deepEqual(readdirSync(dataFolder), [fileName]);
});

test("with no state file, the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);

  const state = AppState.open(dataFolder, offered);
  assert.equal(state.lastProduct, "chatgpt-webapp");
  assert.equal(state.switcherPinned, false);
  assert.equal(AppState.open(dataFolder, ["claude-webapp", "chatgpt-webapp"]).lastProduct, "claude-webapp");
  assert.deepEqual(readdirSync(dataFolder), []);
});

for (const [kind, fields, product, pinned] of [
  ["both choices", { lastProduct: "claude-webapp", switcherPinned: true }, "claude-webapp", true],
  ["an older file", { lastProduct: "claude-webapp" }, "claude-webapp", false],
  ["a pin stored as text", { lastProduct: "claude-webapp", switcherPinned: "true" }, "claude-webapp", false],
  ["a pin stored as a number", { lastProduct: "claude-webapp", switcherPinned: 1 }, "claude-webapp", false],
  ["a stale ID", { lastProduct: "unknown", switcherPinned: true }, "chatgpt-webapp", true],
  ["a missing ID", { switcherPinned: true }, "chatgpt-webapp", true],
  ["a numeric ID", { lastProduct: 7, switcherPinned: true }, "chatgpt-webapp", true],
] as const) {
  test(`version 1 restores the product and pin independently with ${kind}`, (t) => {
    const dataFolder = TemporaryFolder.create(t);
    const path = join(dataFolder, fileName);
    const text = JSON.stringify({ version: 1, ...fields });
    writeFileSync(path, text);

    const state = AppState.open(dataFolder, offered);

    assert.equal(state.lastProduct, product);
    assert.equal(state.switcherPinned, pinned);
    assert.equal(readFileSync(path, "utf8"), text);
  });
}

for (const [kind, text] of [
  ["text that is not JSON", "claude-webapp"],
  ["a part of a file", '{"version":1,"lastPro'],
  ["JSON that is not an object", '["claude-webapp"]'],
  ["no product", '{"version":1}'],
  ["a product that is not text", '{"version":1,"lastProduct":7}'],
  ["another format version", '{"version":2,"lastProduct":"claude-webapp","switcherPinned":true}'],
  ["no format version", '{"lastProduct":"claude-webapp","switcherPinned":true}'],
  ["an empty file", ""],
] as const) {
  test(`with a state file that is not correct (${kind}), the last product is the first product that the app offers, and the start does not stop`, (t) => {
    const dataFolder = TemporaryFolder.create(t);
    writeFileSync(join(dataFolder, fileName), text);

    const state = AppState.open(dataFolder, offered);
    assert.equal(state.lastProduct, "chatgpt-webapp");
    assert.equal(state.switcherPinned, false);
    assert.equal(readFileSync(join(dataFolder, fileName), "utf8"), text);
  });
}

test("with a product in the state file that the app does not offer, the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  writeFileSync(join(dataFolder, fileName), '{"version":1,"lastProduct":"claude-webapp","switcherPinned":true}');

  // For example, a development build that offers only ChatGPT, with LUCIDIO_PRODUCTS.
  const state = AppState.open(dataFolder, ["chatgpt-webapp"]);
  assert.equal(state.lastProduct, "chatgpt-webapp");
  assert.equal(state.switcherPinned, true);
});

test("with an ID in the state file that is not a product of the catalog, the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  writeFileSync(join(dataFolder, fileName), '{"version":1,"lastProduct":"chatgpt"}');

  assert.equal(AppState.open(dataFolder, offered).lastProduct, "chatgpt-webapp");
});

test("a state file that the app cannot read, for example a folder, does not stop the start: the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  mkdirSync(join(dataFolder, fileName));

  const state = AppState.open(dataFolder, offered);
  assert.equal(state.lastProduct, "chatgpt-webapp");
  assert.equal(state.switcherPinned, false);
});

for (const choice of ["product", "pin"] as const) {
  test(`a failed ${choice} write keeps both choices in memory and the next change saves both`, (t) => {
    const dataFolder = TemporaryFolder.create(t);
    const state = AppState.open(dataFolder, offered);
    state.save("chatgpt-webapp");
    // A directory in place of the temporary file prevents replacement.
    const blocked = join(dataFolder, `${fileName}.new`);
    mkdirSync(blocked);

    if (choice === "product") assert.throws(() => state.save("claude-webapp"));
    else assert.throws(() => state.setSwitcherPinned(true));

    assert.equal(state.lastProduct, choice === "product" ? "claude-webapp" : "chatgpt-webapp");
    assert.equal(state.switcherPinned, choice === "pin");
    assertSaved(dataFolder, "chatgpt-webapp", false);

    rmdirSync(blocked);
    if (choice === "product") state.setSwitcherPinned(true);
    else state.save("claude-webapp");
    assertSaved(dataFolder, "claude-webapp", true);
  });
}
