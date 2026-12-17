import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { format } from "node:util";
import { AppCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { TrafficFile } from "../../src/lucidio-app/shell/traffic-file.ts";
import { FakeApp } from "../fixtures/fake-app.ts";
import { FakeCaptureOutput } from "../fixtures/fake-capture-output.ts";
import { FakeFailingPage } from "../fixtures/fake-failing-page.ts";
import { FakeLogTransport } from "../fixtures/fake-log-transport.ts";
import { Poll } from "../fixtures/poll.ts";
import { PrivateAddressError } from "../fixtures/private-address-error.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";
import { TestWebProduct } from "../fixtures/test-web-product.ts";

// The capture of the app (plan of more AI products, rule 6 and rule 9, ticket
// T05): the parts that all pages share, and the session of each page. Here
// the event log and the sessions are fakes: see FakeCaptureOutput.

const product = new TestWebProduct("chatgpt-webapp", "Test product", "https://test-product.example/");
const closeError = "Lucidio could not close the event log or the traffic file.";

/** An `AppCapture` with a fake output. `errors` has each console error, with the text of its error. */
function fakeCapture() {
  const output = new FakeCaptureOutput();
  const errors: string[] = [];
  const capture = new AppCapture(output, (message, error) => errors.push(error === undefined ? message : `${message} ${String(error)}`));
  return { output, errors, capture };
}

/** Asks `capture` for the session of `page`. */
function sessionOf(capture: AppCapture<string>, page: string) {
  return capture.session(page, product, product.startPage);
}

test("the quit ends each session, also a session that came later, and then closes the event log one time", async () => {
  const { output, errors, capture } = fakeCapture();
  await sessionOf(capture, "first page")?.start();
  // A page can get its session at each time while the app runs, for example at the first selection of its product.
  sessionOf(capture, "second page");
  const [first, second] = output.sessions;
  second?.holdEnd();

  const quit = capture.quit();
  await Promise.resolve();
  // The event log stays open while a session ends.
  assert.equal(output.closes, 0);
  second?.releaseEnd();
  await quit;

  assert.deepEqual(
    output.sessions.map(({ page, ends, ended }) => ({ page, ends, ended })),
    [
      { page: "first page", ends: 1, ended: true },
      { page: "second page", ends: 1, ended: true },
    ],
  );
  assert.deepEqual({ closes: output.closes, endedAtClose: output.endedAtClose, closed: output.closed }, { closes: 1, endedAtClose: 2, closed: true });
  assert.equal(first?.starts, 1);
  assert.deepEqual(errors, []);
});

test("a second quit does nothing more: it gives the result of the first quit, ends no session again and does not close the event log again", async () => {
  const { output, capture } = fakeCapture();
  sessionOf(capture, "page");

  const first = capture.quit();
  const second = capture.quit();
  await first;
  const third = capture.quit();

  assert.equal(second, first);
  assert.equal(third, first);
  assert.deepEqual({ ends: output.sessions.map(({ ends }) => ends), closes: output.closes }, { ends: [1], closes: 1 });
});

test("holds the quit of the app until each session ended and the event log is closed, also when the employee quits twice, and then quits the app one time", async () => {
  const { output, capture } = fakeCapture();
  sessionOf(capture, "first page");
  sessionOf(capture, "second page");
  const app = new FakeApp();
  capture.holdQuit(app);
  const releaseClose = output.holdClose();

  // As Cmd+Q, two times.
  app.quit();
  app.quit();
  await new Promise((resolve) => setImmediate(resolve));

  // The app does not quit before the event log is closed.
  assert.deepEqual({ held: app.held, ends: app.ends, closes: output.closes, endedAtClose: output.endedAtClose }, { held: 2, ends: 0, closes: 1, endedAtClose: 2 });
  releaseClose();
  await app.waitForEnd();
  assert.deepEqual({ held: app.held, ends: app.ends, closes: output.closes }, { held: 2, ends: 1, closes: 1 });
  assert.deepEqual(
    output.sessions.map(({ ends }) => ends),
    [1, 1],
  );
});

test("a page that asks for its session after the quit started gets no capture", async () => {
  const { output, errors, capture } = fakeCapture();
  sessionOf(capture, "first page");
  const quit = capture.quit();

  const late = sessionOf(capture, "late page");
  await quit;

  assert.equal(late, undefined);
  assert.deepEqual(
    output.sessions.map(({ page }) => page),
    ["first page"],
  );
  assert.deepEqual(errors, []);
});

test("a session that cannot open gives the page no capture and one console error, and the quit still ends the other sessions", async () => {
  const { output, errors, capture } = fakeCapture();
  sessionOf(capture, "first page");
  output.refuse("second page");

  const refused = sessionOf(capture, "second page");
  await capture.quit();

  assert.equal(refused, undefined);
  assert.deepEqual(errors, ["Lucidio could not start the capture. Error: The test refused the session of second page."]);
  assert.deepEqual({ ends: output.sessions.map(({ ends }) => ends), closes: output.closes }, { ends: [1], closes: 1 });
});

test("when the event log cannot close, the quit writes one console error, and the app still quits", async () => {
  const { output, errors, capture } = fakeCapture();
  sessionOf(capture, "page");
  output.failClose(new Error("The test made the close fail."));
  const app = new FakeApp();
  capture.holdQuit(app);

  app.quit();
  await app.waitForEnd();

  assert.deepEqual(errors, [`${closeError} Error: The test made the close fail.`]);
  assert.equal(app.ends, 1);
});

// A closed window stops only its own capture (plan of more AI products, rule 9, ticket T13). The window gives the pages
// of the window. The capture ends only their sessions, and the event log stays open for the other windows.

test("a closed window ends only the sessions of that window, and the event log stays open", async () => {
  const { output, errors, capture } = fakeCapture();
  for (const page of ["first window, ChatGPT", "first window, Claude", "second window, ChatGPT"]) await sessionOf(capture, page)?.start();

  await capture.endPages(["first window, ChatGPT", "first window, Claude"]);

  assert.deepEqual(
    output.sessions.map(({ page, ends, ended }) => ({ page, ends, ended })),
    [
      { page: "first window, ChatGPT", ends: 1, ended: true },
      { page: "first window, Claude", ends: 1, ended: true },
      { page: "second window, ChatGPT", ends: 0, ended: false },
    ],
  );
  assert.deepEqual({ closes: output.closes, closed: output.closed }, { closes: 0, closed: false });
  // A page of the other window can still get its session.
  assert.notEqual(sessionOf(capture, "second window, Claude"), undefined);
  assert.deepEqual(errors, []);
});

test("a later quit ends the other sessions and closes the event log one time: no session ends two times", async () => {
  const { output, capture } = fakeCapture();
  for (const page of ["first window", "second window"]) sessionOf(capture, page);
  await capture.endPages(["first window"]);

  await capture.quit();

  assert.deepEqual(
    output.sessions.map(({ page, ends, ended }) => ({ page, ends, ended })),
    [
      { page: "first window", ends: 1, ended: true },
      { page: "second window", ends: 1, ended: true },
    ],
  );
  assert.deepEqual({ closes: output.closes, endedAtClose: output.endedAtClose }, { closes: 1, endedAtClose: 2 });
});

test("a quit that starts while a window ends its capture waits for that window, and ends no session two times", async () => {
  const { output, capture } = fakeCapture();
  for (const page of ["first window", "second window"]) sessionOf(capture, page);
  const [closing] = output.sessions;
  closing?.holdEnd();
  const windowEnd = capture.endPages(["first window"]);

  const quit = capture.quit();
  await new Promise((resolve) => setImmediate(resolve));

  // The event log stays open while the window ends its capture.
  assert.deepEqual({ closes: output.closes, ends: output.sessions.map(({ ends }) => ends) }, { closes: 0, ends: [1, 1] });
  closing?.releaseEnd();
  await Promise.all([windowEnd, quit]);
  assert.deepEqual(
    { closes: output.closes, endedAtClose: output.endedAtClose, ends: output.sessions.map(({ ends }) => ends) },
    { closes: 1, endedAtClose: 2, ends: [1, 1] },
  );
});

test("a window that closes two times ends its sessions one time: the second end waits for the first", async () => {
  const { output, capture } = fakeCapture();
  sessionOf(capture, "page");
  const [session] = output.sessions;
  session?.holdEnd();

  const first = capture.endPages(["page"]);
  const second = capture.endPages(["page"]);
  assert.notEqual(second, undefined);
  session?.releaseEnd();
  await Promise.all([first, second]);

  assert.deepEqual({ ends: session?.ends, ended: session?.ended }, { ends: 1, ended: true });
});

test("gives nothing to wait for when no page has a session that still has to end: the window can close at once", async () => {
  const { output, capture } = fakeCapture();
  sessionOf(capture, "ended page");
  sessionOf(capture, "page of the quit");
  output.refuse("page with no capture");
  sessionOf(capture, "page with no capture");
  await capture.endPages(["ended page"]);

  const afterTheEnd = capture.endPages(["ended page"]);
  const noCapture = capture.endPages(["page with no capture", "page that the capture does not know"]);
  const noPage = capture.endPages([]);
  await capture.quit();
  const afterTheQuit = capture.endPages(["page of the quit"]);

  assert.deepEqual([afterTheEnd, noCapture, noPage, afterTheQuit], [undefined, undefined, undefined, undefined]);
  assert.deepEqual(
    output.sessions.map(({ ends }) => ends),
    [1, 1],
  );
});

/** The console of the app in a test, with each line as the console of Node writes it, and the network of the sender, which a test of the start must not make. */
function appParts(t: TestContext, trafficFile?: TrafficFile) {
  const folder = TemporaryFolder.create(t);
  const warnings: string[] = [];
  const errors: string[] = [];
  let transports = 0;
  const parts = {
    version: "0.0.0-test",
    dataFolder: folder,
    transport: () => {
      transports += 1;
      return new FakeLogTransport();
    },
    trafficFile,
    // The console of Node writes each error with its message, its stack, its cause and its other values (ticket ER24).
    console: {
      warn: (message: string) => warnings.push(message),
      error: (...values: unknown[]) => errors.push(format(...values)),
    },
  };
  return { folder, parts, warnings, errors, transports: () => transports };
}

/** The settings of a development build with these development settings. */
function developmentSettings(environment: Readonly<Record<string, string>> = {}): LaunchSettings {
  return LaunchSettings.read(false, environment, [], new ProductCatalog([product]));
}

test("with LUCIDIO_CAPTURE=off, the app has no capture, and writes the console warning of today: it opens no event log and makes no network", (t) => {
  const { folder, parts, warnings, errors, transports } = appParts(t);

  const capture = AppCapture.open(developmentSettings({ LUCIDIO_CAPTURE: "off" }), parts);

  assert.equal(capture, undefined);
  assert.deepEqual(warnings, ["Lucidio does not capture, because LUCIDIO_CAPTURE is off. It writes no lines to the event log."]);
  assert.deepEqual({ errors, transports: transports(), files: readdirSync(folder) }, { errors: [], transports: 0, files: [] });
});

test("when the event log cannot open, the app has no capture, and writes one console error with the system error code and no path: it makes no network", (t) => {
  const { folder, parts, warnings, errors, transports } = appParts(t);
  // A file in the place of the folder of the event log.
  const eventLogFolder = join(folder, "not-a-folder");
  writeFileSync(eventLogFolder, "");

  const capture = AppCapture.open(developmentSettings({ LUCIDIO_EVENT_LOG: eventLogFolder }), parts);

  assert.equal(capture, undefined);
  assert.equal(errors.length, 1);
  // The message of a file error has the path of the file: the console line has only its name, code and number (ticket ER24).
  assert.match(errors[0] ?? "", /^Lucidio could not start the capture\. name=Error code=E[A-Z]+ errno=-\d+$/);
  assert.deepEqual({ warnings, transports: transports() }, { warnings: [], transports: 0 });
});

test("when the network of the sender cannot start, the app has no capture, and writes one console error", (t) => {
  const { parts, warnings, errors } = appParts(t);
  const failingNetwork = () => {
    throw new Error("The test made the network fail.");
  };

  const capture = AppCapture.open(developmentSettings(), { ...parts, transport: failingNetwork });

  assert.equal(capture, undefined);
  // The console line has the name of the error, and not its message (ticket ER24).
  assert.deepEqual({ warnings, errors }, { warnings: [], errors: ["Lucidio could not start the capture. name=Error"] });
});

test("with the traffic recorder, the quit closes the traffic file: the app opens no event log and makes no network", async (t) => {
  const trafficFolder = TemporaryFolder.create(t);
  const file = TrafficFile.open(trafficFolder, new Date());
  const { folder, parts, warnings, errors, transports } = appParts(t, file);

  const capture = AppCapture.open(developmentSettings(), parts);
  await capture?.quit();

  assert.notEqual(capture, undefined);
  assert.throws(() => file.write({ kind: "capture-stopped", time: new Date().toISOString(), cause: "quit" }), /The traffic file is closed\./);
  assert.deepEqual({ warnings, errors, transports: transports(), files: readdirSync(folder) }, { warnings: [], errors: [], transports: 0, files: [] });
});

// The console shows no private data of an error (ticket ER24). The capture writes each console error of the event log,
// of the sender, of the policy file and of the capture of each page through the one console of the errors: see
// ErrorConsole. Each error here has a fake private address with a path, a query and a fragment.

/**
 * Opens the capture of the app with the event log, in a development build whose policy file is in the folder of the
 * test. There is no file, so the source writes one console error. The capture quits at the end of the test.
 */
function openCapture(t: TestContext) {
  const { folder, parts, errors } = appParts(t);
  const capture = AppCapture.open(developmentSettings({ LUCIDIO_POLICY_FILE: join(folder, "policy.json") }), parts);
  t.after(() => capture?.quit());
  return { capture, errors };
}

/** The console errors in `errors` that are not about the policy file. */
function withNoPolicyError(errors: readonly string[]): string[] {
  return errors.filter((line) => !line.startsWith("Lucidio cannot use the policy file "));
}

test("The console shows no private data of an error: when the capture cannot start, the console line has the operation and the name of the error, and no part of the address", (t) => {
  const { parts, errors } = appParts(t);

  const capture = AppCapture.open(developmentSettings(), { ...parts, transport: () => {
    throw PrivateAddressError.plain();
  } });

  assert.equal(capture, undefined);
  assert.deepEqual(errors, ["Lucidio could not start the capture. name=Error"]);
});

test("The console shows no private data of an error: when the capture of a page cannot open, the console line names the product, and has no part of the address", async (t) => {
  const { capture, errors } = openCapture(t);

  const session = capture?.session(new FakeFailingPage({ contents: false }).asProductView, product, product.startPage);

  assert.equal(session, undefined);
  assert.deepEqual(withNoPolicyError(errors), ["Lucidio could not start the capture. product=chatgpt-webapp name=Error"]);
  PrivateAddressError.assertNoPart(errors);
});

test("The console shows no private data of an error: the errors of the tap, of an own request of the reader, and of the load after a crash name the product, and have no part of the address that the page loads again", async (t) => {
  const { capture, errors } = openCapture(t);
  const page = new FakeFailingPage();
  const reload = "Lucidio could not load the AI product again after a crash.";

  // The tap cannot enable the Network domain: the command of the debugger fails.
  await capture?.session(page.asProductView, product, product.startPage)?.start();
  // The reader cannot write the line of an own request.
  product.readerErrors.at(-1)?.(PrivateAddressError.plain());
  // The page crashes, and its load of the address that it showed fails.
  page.crash();
  await Poll.until("console error of the load after the crash", () => (errors.some((line) => line.startsWith(reload)) ? true : undefined));

  assert.deepEqual(page.loads, [PrivateAddressError.address]);
  assert.deepEqual(withNoPolicyError(errors), [
    "Lucidio could not read the network traffic. product=chatgpt-webapp name=Error",
    "Lucidio could not write a line after an own request of the reader. product=chatgpt-webapp name=Error",
    "The page crashed (crashed, exit code 139). Lucidio loads it again. product=chatgpt-webapp",
    `${reload} product=chatgpt-webapp name=Error code=ERR_NAME_NOT_RESOLVED errno=-105`,
  ]);
  PrivateAddressError.assertNoPart(errors);
});
