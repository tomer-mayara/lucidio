import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AppProcess } from "../fixtures/app-process.ts";
import { Poll } from "../fixtures/poll.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";

// The console shows no private data of an error (ticket ER24). The user of
// the console is a developer, so this is a specification in Electron. It
// starts the built app, as a developer starts it, because the console errors
// of the windows and of the start come from the main process of the app. The
// error is a real error of Electron. Electron itself also gives a process
// warning for the failed load, with the full address: the app writes it as a
// console line of its own (see WarningWriter).

/** A port of this computer where no server listens: a load of an address with this port fails at once. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close((error) => (error === undefined ? resolve() : reject(error))));
  if (address === null || typeof address === "string") throw new Error("The test server has no port.");
  return address.port;
}

test("The console shows no private data of an error: a page whose AI product does not load writes one console line with the operation, the product and the net error, one line for the warning of Electron, and no part of its address", async (t) => {
  const address = new URL(`http://127.0.0.1:${await closedPort()}/c/fake-thread?q=fake-secret#fake-part`);
  const dataFolder = mkdtempSync(join(tmpdir(), "lucidio-console-test-"));
  const app = AppProcess.start({ "chatgpt-webapp": address, "claude-webapp": address }, dataFolder);
  t.after(async () => {
    try {
      await app.kill();
    } finally {
      rmSync(dataFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  const operation = "Lucidio could not open the AI product.";
  const warning = "Electron could not load a page.";
  const lines = await Poll.until(
    "console lines of the failed load",
    () => {
      const found = [operation, warning].map((start) => app.errorLines.find((each) => each.startsWith(start)));
      return found.every((each) => each !== undefined) ? found : undefined;
    },
    20_000,
  );

  assert.deepEqual(lines, [`${operation} product=chatgpt-webapp name=Error code=ERR_CONNECTION_REFUSED errno=-102`, `${warning} code=ERR_CONNECTION_REFUSED`], app.report);
  PrivateAddressError.assertNoPart(app.errorLines);
});
