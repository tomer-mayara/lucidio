import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { ErrorConsole } from "../../src/lucidio-app/shell/error-console.ts";
import { WarningWriter } from "../../src/lucidio-app/shell/warning-writer.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";

// The console shows no private data of an error (ticket ER24). Electron 45
// gives a process warning for each failed load of a page: it calls
// `process.emitWarning("Failed to load URL: <address> with error: <net error>", "electron")`.
// Node then gives a `warning` event, and its default listener writes the
// warning to the console. These events are as Node gives them.

/** A process warning as Node makes it: an `Error` whose name is the type of the warning. */
function warning(message: string, type: string, code?: string): Error {
  const value = new Error(message);
  value.name = type;
  if (code !== undefined) Object.assign(value, { code });
  return value;
}

/** The warning events of a process whose default writer is Node's writer, and the warnings that the default writer got. */
function processWithDefaultWriter() {
  const events = new EventEmitter<{ warning: [Error] }>();
  const written: Error[] = [];
  events.on("warning", (each) => written.push(each));
  const lines: string[] = [];
  WarningWriter.replaceDefault(events, new ErrorConsole({ error: (text) => lines.push(text) }).report);
  return { events, written, lines };
}

const loadWarning = `Failed to load URL: ${PrivateAddressError.address} with error: ERR_NAME_NOT_RESOLVED`;

test("The console shows no private data of an error: the warning of Electron for a failed load is one console line with the net error, and no part of the address", () => {
  const { events, written, lines } = processWithDefaultWriter();

  events.emit("warning", warning(loadWarning, "electron"));

  assert.deepEqual(lines, ["Electron could not load a page. code=ERR_NAME_NOT_RESOLVED"]);
  assert.deepEqual(written, []);
  PrivateAddressError.assertNoPart(lines);
});

test("The console shows no private data of an error: a load warning of Electron with no net error in the fixed form gives only the operation", () => {
  const { events, written, lines } = processWithDefaultWriter();

  events.emit("warning", warning(`Failed to load URL: ${PrivateAddressError.address} with error: a ${PrivateAddressError.address}`, "electron"));

  assert.deepEqual(lines, ["Electron could not load a page."]);
  assert.deepEqual(written, []);
});

test("The console shows no private data of an error: each other process warning still goes to the default writer of Node, unchanged", () => {
  const { events, written, lines } = processWithDefaultWriter();
  const others = [
    warning("The probe API is deprecated.", "DeprecationWarning", "DEP0999"),
    warning("Something else of Electron.", "electron"),
    warning(loadWarning, "Warning"),
  ];

  for (const each of others) events.emit("warning", each);

  assert.deepEqual(lines, []);
  assert.equal(written.length, others.length);
  for (const [index, each] of others.entries()) assert.equal(written[index], each);
});

test("The console shows no private data of an error: with no default writer, for example with --no-warnings, no warning is written", () => {
  const events = new EventEmitter<{ warning: [Error] }>();
  const lines: string[] = [];

  WarningWriter.replaceDefault(events, new ErrorConsole({ error: (text) => lines.push(text) }).report);
  events.emit("warning", warning(loadWarning, "electron"));

  assert.equal(events.listenerCount("warning"), 0);
  assert.deepEqual(lines, []);
});
