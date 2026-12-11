import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppCapture } from "../../src/lucidio-app/shell/app-capture.ts";
import { LaunchSettings } from "../../src/lucidio-app/shell/launch-settings.ts";
import { ProductCatalog } from "../../src/lucidio-app/shell/product-catalog.ts";
import { TrafficFile } from "../../src/lucidio-app/shell/traffic-file.ts";
import { FakeApp } from "../fixtures/fake-app.ts";
import { FakeCaptureOutput } from "../fixtures/fake-capture-output.ts";
import { FakeLogTransport } from "../fixtures/fake-log-transport.ts";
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

/** The console of the app in a test, and the network of the sender, which a test of the start must not make. */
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
    console: {
      warn: (message: string) => warnings.push(message),
      error: (message: string, error?: unknown) => errors.push(error === undefined ? message : `${message} ${String(error)}`),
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

test("when the event log cannot open, the app has no capture, and writes the console error of today: it makes no network", (t) => {
  const { folder, parts, warnings, errors, transports } = appParts(t);
  // A file in the place of the folder of the event log.
  const eventLogFolder = join(folder, "not-a-folder");
  writeFileSync(eventLogFolder, "");

  const capture = AppCapture.open(developmentSettings({ LUCIDIO_EVENT_LOG: eventLogFolder }), parts);

  assert.equal(capture, undefined);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /^Lucidio could not start the capture\. Error: /);
  assert.deepEqual({ warnings, transports: transports() }, { warnings: [], transports: 0 });
});

test("when the network of the sender cannot start, the app has no capture, and writes one console error", (t) => {
  const { parts, warnings, errors } = appParts(t);
  const failingNetwork = () => {
    throw new Error("The test made the network fail.");
  };

  const capture = AppCapture.open(developmentSettings(), { ...parts, transport: failingNetwork });

  assert.equal(capture, undefined);
  assert.deepEqual({ warnings, errors }, { warnings: [], errors: ["Lucidio could not start the capture. Error: The test made the network fail."] });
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
