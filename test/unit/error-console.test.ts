import assert from "node:assert/strict";
import { test } from "node:test";
import { ErrorConsole } from "../../src/lucidio-app/shell/error-console.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";

// The console errors of the app (ticket ER24). Each error is one line: the
// operation, the product when one product failed, and a safe cause. The
// message, the stack and the cause of an error do not go to the console,
// because Electron and the network put addresses with their path, query and
// fragment there. Here the console is a list of lines.

/** A console of errors whose lines go to `lines`. */
function errorConsole() {
  const lines: string[] = [];
  return { lines, errors: new ErrorConsole({ error: (text) => lines.push(text) }) };
}

test("The console shows no private data of an error: a failed load gives the operation, the product, the name, and the net error code and its number, and no part of the address", () => {
  const { lines, errors } = errorConsole();

  errors.report("Lucidio could not open the AI product.", PrivateAddressError.load(), "chatgpt-webapp");

  assert.deepEqual(lines, ["Lucidio could not open the AI product. product=chatgpt-webapp name=Error code=ERR_NAME_NOT_RESOLVED errno=-105"]);
  PrivateAddressError.assertNoPart(lines);
});

test("The console shows no private data of an error: a name or a code that is not in the fixed form, an errno that is not a whole number, and a value that is not an error give no text of the error", () => {
  const { address } = PrivateAddressError;
  const { lines, errors } = errorConsole();
  const failures: readonly unknown[] = [
    Object.assign(PrivateAddressError.plain(), { name: address }),
    Object.assign(PrivateAddressError.plain(), { code: address, errno: "-105" }),
    Object.assign(PrivateAddressError.plain(), { code: "ERR NAME", errno: -105.5 }),
    { message: address, url: address, reason: address },
    address,
    null,
  ];

  for (const failure of failures) errors.report("Lucidio could not stop.", failure);

  assert.deepEqual(lines, ["Lucidio could not stop.", "Lucidio could not stop. name=Error", "Lucidio could not stop. name=Error", "Lucidio could not stop.", "Lucidio could not stop.", "Lucidio could not stop."]);
  PrivateAddressError.assertNoPart(lines);
});

test("The console shows no private data of an error: a system error gives its code and its number, and a diagnostic of the shell gives its operation, its known ID, its reason and its system error code", () => {
  const { lines, errors } = errorConsole();
  const systemError = Object.assign(new Error(`ENOSPC: no space left on device, write '/Users/fake-person/${PrivateAddressError.address}'`), { code: "ENOSPC", errno: -28, syscall: "write" });

  errors.report("Lucidio could not close the event log.", systemError);
  errors.report("app-state", { reason: "save-failed", code: "ENOSPC" });
  errors.report("title-bar", { reason: "renderer-gone" }, "claude-webapp");
  errors.report("mac-app", { reason: "unavailable" }, "claude-mac");

  assert.deepEqual(lines, [
    "Lucidio could not close the event log. name=Error code=ENOSPC errno=-28",
    "app-state reason=save-failed code=ENOSPC",
    "title-bar product=claude-webapp reason=renderer-gone",
    "mac-app product=claude-mac reason=unavailable",
  ]);
  assert.equal(lines.join("\n").includes("fake-person"), false);
});

test("The console shows no private data of an error: a console error with no error is the text of the operation, and the product", () => {
  const { lines, errors } = errorConsole();

  errors.report("Lucidio could not start the capture again after 3 tries. It tries again when the page loads again.", undefined, "claude-webapp");
  errors.report("Lucidio stopped sending the records to OTEL, because it cannot read or delete a file of the send buffer (ENOENT).");

  assert.deepEqual(lines, [
    "Lucidio could not start the capture again after 3 tries. It tries again when the page loads again. product=claude-webapp",
    "Lucidio stopped sending the records to OTEL, because it cannot read or delete a file of the send buffer (ENOENT).",
  ]);
});
