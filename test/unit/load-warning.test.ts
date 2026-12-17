import assert from "node:assert/strict";
import { test } from "node:test";
import { LoadWarning } from "../../src/lucidio-app/shell/load-warning.ts";
import { FakeWarningProcess } from "../fixtures/fake-warning-process.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";

// The console shows no private data of an error (ticket ER24). Electron 45
// gives a process warning for each failed load of a page: it calls
// `process.emitWarning("Failed to load URL: <address> with error: <net error>", "electron", "")`.
// Node then gives a `warning` event to each listener of the process. Here the
// process is a fake: see FakeWarningProcess.

const loadWarning = `Failed to load URL: ${PrivateAddressError.address} with error: ERR_NAME_NOT_RESOLVED`;

/** The fields of a warning that a listener can read. */
function fieldsOf(warning: Error): Record<string, unknown> {
  return { name: warning.name, message: warning.message, code: Reflect.get(warning, "code") };
}

test("The console shows no private data of an error: the warning of Electron for a failed load reaches the default writer of Node, and each other listener, with no part of the address", () => {
  const process = new FakeWarningProcess({ warnings: true });
  const before: Error[] = [];
  const after: Error[] = [];
  process.on("warning", (warning) => before.push(warning));
  LoadWarning.hideAddress(process);
  process.on("warning", (warning) => after.push(warning));

  process.emitWarning(loadWarning, "electron", "");

  assert.deepEqual(process.console, ["(node:1) electron: Electron could not load a page. code=ERR_NAME_NOT_RESOLVED"]);
  assert.deepEqual([...before, ...after].map((each) => each.name), ["electron", "electron"]);
  PrivateAddressError.assertNoPart([...before, ...after].map((each) => `${each.message} ${each.stack ?? ""}`));
});

test("The console shows no private data of an error: the load warning keeps only the net error that Electron writes at its end, in the strict form", () => {
  const process = new FakeWarningProcess({ warnings: true });
  LoadWarning.hideAddress(process);
  const address = PrivateAddressError.address;

  process.emitWarning(`Failed to load URL: ${address} with error: ERR_CONNECTION_REFUSED`, "electron", "");
  process.emitWarning(`Failed to load URL: ${address} with error: fake-secret`, "electron", "");
  process.emitWarning(`Failed to load URL: ${address} with error: ERR_CONNECTION_REFUSED?q=fake-secret`, "electron", "");
  process.emitWarning(`Failed to load URL: https://chatgpt.com/c/fake-thread?q= with error: ERR_FAKE_PART with error: ERR_NAME_NOT_RESOLVED`, "electron", "");

  assert.deepEqual(process.console, [
    "(node:1) electron: Electron could not load a page. code=ERR_CONNECTION_REFUSED",
    "(node:1) electron: Electron could not load a page.",
    "(node:1) electron: Electron could not load a page.",
    "(node:1) electron: Electron could not load a page. code=ERR_NAME_NOT_RESOLVED",
  ]);
  PrivateAddressError.assertNoPart(process.console);
  assert.equal(process.console.join("\n").includes("ERR_FAKE_PART"), false);
});

test("The console shows no private data of an error: each other process warning reaches each listener unchanged", () => {
  const process = new FakeWarningProcess({ warnings: true });
  const seen: Error[] = [];
  LoadWarning.hideAddress(process);
  process.on("warning", (warning) => seen.push(warning));

  process.emitWarning("The probe API is deprecated.", "DeprecationWarning", "DEP0999");
  process.emitWarning("Something else of Electron.", "electron", "");
  process.emitWarning(loadWarning, "Warning");

  assert.deepEqual(seen.map(fieldsOf), [
    { name: "DeprecationWarning", message: "The probe API is deprecated.", code: "DEP0999" },
    { name: "electron", message: "Something else of Electron.", code: "" },
    { name: "Warning", message: loadWarning, code: undefined },
  ]);
  assert.deepEqual(process.console, ["(node:1) DeprecationWarning: The probe API is deprecated.", "(node:1) electron: Something else of Electron.", `(node:1) Warning: ${loadWarning}`]);
});

test("The console shows no private data of an error: a listener of one warning gets one warning, and a removed listener gets none", () => {
  const process = new FakeWarningProcess({ warnings: true });
  const once: Error[] = [];
  const removed: Error[] = [];
  const listener = (warning: Error) => removed.push(warning);
  process.once("warning", (warning) => once.push(warning));
  process.on("warning", listener);
  LoadWarning.hideAddress(process);
  process.removeListener("warning", listener);

  process.emitWarning("The first warning.");
  process.emitWarning("The second warning.");
  process.emitWarning(loadWarning, "electron", "");

  assert.deepEqual(once.map(fieldsOf), [{ name: "Warning", message: "The first warning.", code: undefined }]);
  assert.deepEqual(removed, []);
  assert.equal(process.console.length, 3);
});

test("The console shows no private data of an error: with no default writer, for example with --no-warnings or NODE_NO_WARNINGS=1, the load warning gives no console line, and a listener of the app gets it with no part of the address", () => {
  const process = new FakeWarningProcess({ warnings: false });
  const seen: Error[] = [];
  process.on("warning", (warning) => seen.push(warning));
  LoadWarning.hideAddress(process);

  process.emitWarning(loadWarning, "electron", "");

  assert.deepEqual(process.console, []);
  assert.deepEqual(seen.map(fieldsOf), [{ name: "electron", message: "Electron could not load a page. code=ERR_NAME_NOT_RESOLVED", code: undefined }]);
});
