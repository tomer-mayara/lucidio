import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Product } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { AppState } from "../../src/lucidio-app/shell/app-state.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The state of the app in its data folder (plan of more AI products, rule 5,
// ticket T10): the product that the employee selected last. The next start
// of the app shows it. Each test uses a new temporary folder as the data
// folder.

/** The app offers ChatGPT and Claude, with ChatGPT first. */
const offered: readonly [Product, ...Product[]] = ["chatgpt-webapp", "claude-webapp"];
/** The name of the state file in the data folder. */
const fileName = "app-state.json";

test("the state file keeps the product that the employee selected last, for the next start of the app", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  const state = AppState.open(dataFolder, offered);

  state.save("claude-webapp");

  assert.equal(state.lastProduct, "claude-webapp");
  assert.equal(AppState.open(dataFolder, offered).lastProduct, "claude-webapp");
});

test("the state file has the mode 0600: only the account of the employee can read and write it", (t) => {
  const dataFolder = TemporaryFolder.create(t);

  AppState.open(dataFolder, offered).save("claude-webapp");

  assert.equal(statSync(join(dataFolder, fileName)).mode & 0o777, 0o600);
});

test("the state file has only a format version and the ID of the product", (t) => {
  const dataFolder = TemporaryFolder.create(t);

  AppState.open(dataFolder, offered).save("claude-webapp");

  assert.deepEqual(JSON.parse(readFileSync(join(dataFolder, fileName), "utf8")), { version: 1, lastProduct: "claude-webapp" });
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

  assert.equal(AppState.open(dataFolder, offered).lastProduct, "chatgpt-webapp");
  assert.equal(AppState.open(dataFolder, ["claude-webapp", "chatgpt-webapp"]).lastProduct, "claude-webapp");
});

for (const [kind, text] of [
  ["text that is not JSON", "claude-webapp"],
  ["a part of a file", '{"version":1,"lastPro'],
  ["JSON that is not an object", '["claude-webapp"]'],
  ["no product", '{"version":1}'],
  ["a product that is not text", '{"version":1,"lastProduct":7}'],
  ["another format version", '{"version":2,"lastProduct":"claude-webapp"}'],
  ["no format version", '{"lastProduct":"claude-webapp"}'],
  ["an empty file", ""],
] as const) {
  test(`with a state file that is not correct (${kind}), the last product is the first product that the app offers, and the start does not stop`, (t) => {
    const dataFolder = TemporaryFolder.create(t);
    writeFileSync(join(dataFolder, fileName), text);

    assert.equal(AppState.open(dataFolder, offered).lastProduct, "chatgpt-webapp");
  });
}

test("with a product in the state file that the app does not offer, the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  AppState.open(dataFolder, offered).save("claude-webapp");

  // For example, a development build that offers only ChatGPT, with LUCIDIO_PRODUCTS.
  assert.equal(AppState.open(dataFolder, ["chatgpt-webapp"]).lastProduct, "chatgpt-webapp");
});

test("with an ID in the state file that is not a product of the catalog, the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  writeFileSync(join(dataFolder, fileName), '{"version":1,"lastProduct":"chatgpt"}');

  assert.equal(AppState.open(dataFolder, offered).lastProduct, "chatgpt-webapp");
});

test("a state file that the app cannot read, for example a folder, does not stop the start: the last product is the first product that the app offers", (t) => {
  const dataFolder = TemporaryFolder.create(t);
  mkdirSync(join(dataFolder, fileName));

  assert.equal(AppState.open(dataFolder, offered).lastProduct, "chatgpt-webapp");
});

test("a write that fails throws, and the state still gives the product that the employee selected", (t) => {
  // The data folder is a file, so the app cannot write a file in it.
  const dataFolder = join(TemporaryFolder.create(t), "not-a-folder");
  writeFileSync(dataFolder, "");
  const state = AppState.open(dataFolder, offered);

  // Node and Bun give different error codes here.
  assert.throws(() => state.save("claude-webapp"));
  assert.equal(state.lastProduct, "claude-webapp");
});
