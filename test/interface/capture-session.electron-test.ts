import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { CaptureSessionHarness } from "../fixtures/capture-session-harness.ts";
import { Poll } from "../fixtures/poll.ts";
import type { RecordedStop } from "../fixtures/recording-network-reader.ts";
import { FakeSignIn } from "../fixtures/signed-in-requests-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { SubagentBackend } from "../fixtures/test-site/subagent-backend.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

const account = ChatBackend.accountPath;
/** Short waits between the tries, in ms, so that the tests are fast. */
const waits = [100, 300] as const;
/** A timer can end up to 1 ms before its time, by the clock of `performance.now()`. */
const timerTolerance = 2;
const attachError = "Lucidio could not attach to the page.";
const triesError = "Lucidio could not start the capture again after 3 tries. It tries again when the page loads again.";

/** The cause of each stop. */
function causes(stops: readonly RecordedStop[]): string[] {
  return stops.map(({ cause }) => cause);
}

/** Sends an account request from the page, and waits until the reader has `count` account requests. */
async function readAccountRequest(harness: CaptureSessionHarness, count: number): Promise<void> {
  await harness.requestAccount();
  await harness.reader.waitForRequests(account, count);
}

/** True when the reader got the request event of the account request with this index after the first stop. */
function readAfterStop(harness: CaptureSessionHarness, index: number): boolean {
  const request = harness.reader.events.filter((event) => event.kind === "request" && new URL(event.url).pathname === account)[index];
  return request !== undefined && harness.reader.eventsAfterStop(0).includes(request);
}

test("after a crash, gives a crash stop with the time of the app, loads the address of the page again, and reads its requests", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  const otherPage = harness.site.page("/other");
  await harness.navigate(otherPage);

  const before = new Date().toISOString();
  const page = await harness.crashPage();
  const [stop] = await harness.reader.waitForStops(1);
  const after = new Date().toISOString();

  assert.equal(page, otherPage.href);
  assert.equal(harness.canGoBack, false);
  assert.equal(stop?.cause, "crash");
  assert.ok(stop.time >= before && stop.time <= after, `${stop.time} is not the time of the crash`);
  await readAccountRequest(harness, 2);
  assert.ok(readAfterStop(harness, 1), "The reader did not get the request after the stop");
  // The debugger stays attached after a crash. The session enables the Network domain again.
  assert.equal(harness.probe.attaches.length, 1);
  await harness.waitForEnables(2);
  assert.deepEqual(causes(harness.reader.stops), ["crash"]);
  assert.deepEqual(harness.probe.detaches, []);
  assert.deepEqual(harness.errors, []);
  assert.equal(harness.consoleErrors.length, 1);
  assert.match(harness.consoleErrors[0] ?? "", /^The page crashed \(\w[\w-]*, exit code -?\d+\)\. Lucidio loads it again\.$/);
});

test("after a crash on a page of a sign-in host, loads the start page of the AI product", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  await harness.navigate(harness.signInPage);

  const page = await harness.crashPage();

  assert.equal(page, harness.site.url.href);
  assert.equal(harness.title, TestSite.startPageTitle);
  // The start page sends its account request again, and the reader reads it.
  await harness.reader.waitForRequests(account, 2);
  assert.ok(readAfterStop(harness, 1), "The reader did not get the request after the stop");
  assert.deepEqual(causes(harness.reader.stops), ["crash"]);
});

test("after a detach, gives a detach stop, attaches again at once, and reads the next requests", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);

  harness.detachDebugger();
  const [stop] = await harness.reader.waitForStops(1);
  await harness.waitForEnables(2);

  assert.equal(stop?.cause, "detach");
  assert.equal(harness.probe.attaches.length, 2);
  await readAccountRequest(harness, 2);
  assert.ok(readAfterStop(harness, 1), "The reader did not get the request after the stop");
  assert.deepEqual(causes(harness.reader.stops), ["detach"]);
  assert.deepEqual(harness.errors, []);
  assert.deepEqual(harness.consoleErrors, []);
});

test("SignedInRequests keeps the sign-in of the page's requests after the session attaches again", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  harness.detachDebugger();
  await harness.waitForEnables(2);

  // A request of the page with another sign-in, after the attach.
  const signIn = new FakeSignIn();
  await harness.runInPage(`fetch("${account}", { headers: ${JSON.stringify(signIn.headers())} }).then((response) => response.text())`);
  await harness.reader.waitForRequests(account, 2);
  await harness.site.takeReceivedRequests();
  const turns = harness.site.page(SubagentBackend.path);
  turns.search = new URLSearchParams({ conversationId: "conversation-TEST1", threadId: "thread-TEST1", limit: "1" }).toString();
  await harness.requests.get(turns.href);

  const sent = (await harness.site.takeReceivedRequests()).filter(({ target }) => target.startsWith(SubagentBackend.path));
  assert.equal(sent.length, 1);
  const authorization = sent[0]?.headers.find(([name]) => name.toLowerCase() === "authorization")?.[1];
  assert.equal(authorization, `Bearer ${signIn.token}`);
});

test("tries to attach again after each wait, gives one stop and one console error after three failures, and tries again when the page loads again", async (t) => {
  const harness = await CaptureSessionHarness.open(t, { waits });
  await harness.reader.waitForEnd(account);
  harness.probe.refuseAttach(3);

  harness.detachDebugger();
  await Poll.until("end of the tries", () => (harness.consoleErrors.includes(triesError) ? true : undefined));

  const tries = harness.probe.attaches.slice(1);
  assert.equal(tries.length, 3);
  const [first = 0, second = 0, third = 0] = tries;
  assert.ok(second - first >= waits[0] - timerTolerance, `The second try came ${second - first} ms after the first`);
  assert.ok(third - second >= waits[1] - timerTolerance, `The third try came ${third - second} ms after the second`);
  assert.deepEqual(harness.consoleErrors, [attachError, attachError, attachError, triesError]);
  assert.deepEqual(causes(harness.reader.stops), ["detach"]);
  // No timer runs while the session waits for the next load of the page.
  await delay(2 * waits[1]);
  assert.equal(harness.probe.attaches.length, 4);

  // The try starts when the load starts, so the first requests of the page can come before the domain is on.
  await harness.reload();
  await harness.waitForEnables(2);
  await readAccountRequest(harness, 2);

  assert.equal(harness.probe.attaches.length, 5);
  assert.ok(readAfterStop(harness, 1), "The reader did not get the request after the stop");
  assert.deepEqual(causes(harness.reader.stops), ["detach"]);
  assert.deepEqual(harness.consoleErrors, [attachError, attachError, attachError, triesError]);
});

test("when Network.enable fails at the start, gives one enable stop, loads the start page, and tries again until the capture reads", async (t) => {
  const harness = await CaptureSessionHarness.open(t, { waits, failEnable: 2 });

  assert.equal(harness.title, TestSite.startPageTitle);
  const [stop] = await harness.reader.waitForStops(1);
  assert.equal(stop?.cause, "enable");
  await harness.waitForEnables(3);
  await readAccountRequest(harness, 1);

  assert.deepEqual(causes(harness.reader.stops), ["enable"]);
  assert.equal(harness.probe.attaches.length, 1);
  assert.deepEqual(harness.errors.map(String), ["Error: The test made Network.enable fail.", "Error: The test made Network.enable fail."]);
  assert.deepEqual(harness.consoleErrors, []);
});

test("holds the quit of the app until the reader has the quit stop and the event log is closed, also when the employee quits twice", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);

  // As Cmd+Q: the app quits while the window is open.
  harness.app.quit();
  harness.app.quit();
  await harness.app.waitForEnd();

  assert.equal(harness.app.held, 2);
  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  assert.equal(harness.log.stopsAtClose, 1);
  assert.equal(harness.log.closes, 1);
  // Then the window closes, and the debugger detaches. This is part of the quit.
  await harness.closeWindow();
  assert.deepEqual(harness.probe.detaches, ["target closed"]);
  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  assert.equal(harness.probe.attaches.length, 1);
  assert.deepEqual(harness.consoleErrors, []);
});

test("gives no detach stop when the employee closes the window, and then gives the quit stop and closes the event log", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);

  // The last window closes. Then the app quits, as main.ts does at "window-all-closed".
  await harness.closeWindow();
  await Poll.until("detach of the closed page", () => (harness.probe.detaches.length > 0 ? true : undefined));
  harness.app.quit();
  await harness.app.waitForEnd();

  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  assert.equal(harness.log.stopsAtClose, 1);
  assert.equal(harness.probe.attaches.length, 1);
  assert.deepEqual(harness.consoleErrors, []);
});
