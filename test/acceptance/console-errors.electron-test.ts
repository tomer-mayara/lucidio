import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppProcess } from "../fixtures/app-process.ts";
import { Poll } from "../fixtures/poll.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";

// The console shows no private data of an error (ticket ER24). The user of
// the console is a developer, so this is a specification in Electron. It
// starts the built app, as a developer starts it, because the console errors
// of the windows and of the start come from the main process of the app. The
// error is a real error of Electron. Electron itself also gives a process
// warning for the failed load, with the full address: the app gives it to
// Node with no address (see LoadWarning). The app gets the setting
// NODE_NO_WARNINGS of each test, and not the setting of the shell that runs
// the tests.

/** A port of this computer where no server listens: a load of an address with this port fails at once. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close((error) => (error === undefined ? resolve() : reject(error))));
  if (address === null || typeof address === "string") throw new Error("The test server has no port.");
  return address.port;
}

/**
 * Starts the app with a new data folder, and the development settings in
 * `settings`. The address of each AI product is a private address on a
 * closed port, so the load of the AI product fails. At the end of the test,
 * the app stops, and then the data folder goes.
 */
async function startApp(t: TestContext, settings: (dataFolder: string) => Readonly<Record<string, string>>): Promise<AppProcess> {
  const address = new URL(`http://127.0.0.1:${await closedPort()}/c/fake-thread?q=fake-secret#fake-part`);
  const dataFolder = mkdtempSync(join(tmpdir(), "lucidio-console-test-"));
  const app = AppProcess.start({ "chatgpt-webapp": address, "claude-webapp": address }, dataFolder, settings(dataFolder));
  t.after(async () => {
    try {
      await app.kill();
    } finally {
      rmSync(dataFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
  return app;
}

const operation = "Lucidio could not open the AI product.";
/** The line of the default writer of Node for the load warning, with the net error: `(node:<pid>) electron: …`. */
const warning = /^\(\w+:\d+\) electron: Electron could not load a page\. code=ERR_CONNECTION_REFUSED$/;

test("The console shows no private data of an error: a page whose AI product does not load writes one console line with the operation, the product and the net error, Node writes the warning of Electron with the net error and no address, and no line has a part of the address", async (t) => {
  const app = await startApp(t, () => ({ NODE_NO_WARNINGS: "0" }));

  const lines = await Poll.until(
    "console lines of the failed load",
    () => {
      const found = [app.errorLines.find((each) => each.startsWith(operation)), app.errorLines.find((each) => warning.test(each))];
      return found.every((each) => each !== undefined) ? found : undefined;
    },
    20_000,
  );

  assert.equal(lines[0], `${operation} product=chatgpt-webapp name=Error code=ERR_CONNECTION_REFUSED errno=-102`, app.report);
  PrivateAddressError.assertNoPart(app.errorLines);
});

test("The console shows no private data of an error: with NODE_NO_WARNINGS=1, a page whose AI product does not load writes its console line, and no line for the warning of Electron", async (t) => {
  const app = await startApp(t, () => ({ NODE_NO_WARNINGS: "1" }));

  // Electron gives the warning before it rejects the load. Thus a line of the warning comes before the console line.
  await Poll.until("console line of the failed load", () => app.errorLines.find((each) => each.startsWith(operation)), 20_000);

  assert.deepEqual(
    app.errorLines.filter((each) => each.includes("electron:") || each.includes("Electron could not load a page")),
    [],
    app.report,
  );
  PrivateAddressError.assertNoPart(app.errorLines);
});

test("The console shows no private data of an error: when the app cannot make the traffic file in the folder of LUCIDIO_TRAFFIC_RECORD, it writes one console line that names the setting and has no part of the path, and stops with exit code 1", async (t) => {
  let file = "";
  const app = await startApp(t, (dataFolder) => {
    // A file, not a folder, with a fake private name.
    file = join(dataFolder, "fake-secret-recording");
    writeFileSync(file, "");
    return { LUCIDIO_TRAFFIC_RECORD: file };
  });

  assert.equal(await app.exit(), "exit code 1", app.report);
  assert.deepEqual(app.errorLines, ["Lucidio did not start. It cannot make a new traffic file in the folder of LUCIDIO_TRAFFIC_RECORD. name=Error code=EEXIST errno=-17"], app.report);
  for (const part of [file, "fake-secret-recording", tmpdir()]) assert.equal(app.report.includes(part), false, `A console line has "${part}" of the path: ${app.report}`);
});
