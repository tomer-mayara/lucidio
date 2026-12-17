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
const handoffAnswer = "The expenses rose by 4 %.";
/** Short waits between the tries, in ms, so that the tests are fast. */
const waits = [100, 300] as const;
/** A timer can end up to 1 ms before its time, by the clock of `performance.now()`. */
const timerTolerance = 2;
const attachError = "Lucidio could not attach to the page.";
const triesError = "Lucidio could not start the capture again after 3 tries. It tries again when the page loads again.";
const crashError = /^The page crashed \(\w[\w-]*, exit code -?\d+\)\. Lucidio loads it again\.$/;
/**
 * The time limit of each CDP command in one test, in ms. In that test, the
 * command of an earlier try does not end. The tries after the crash must
 * start the capture before the time limit ends that command. This limit
 * gives them enough time, also on a slow computer.
 */
const timeLimit = 2000;
/** A command that the browser never ends. */
const never = new Promise<void>(() => {});

/** The cause of each stop. */
function causes(stops: readonly RecordedStop[]): string[] {
  return stops.map(({ cause }) => cause);
}

/** Sends an account request from the page. Waits until the reader has `count` account requests, and the last of them has ended. */
async function readAccountRequest(harness: CaptureSessionHarness, count: number): Promise<void> {
  await harness.requestAccount();
  const request = (await harness.reader.waitForRequests(account, count))[count - 1];
  assert.ok(request !== undefined, `The reader has no account request ${count}`);
  // After the end, the tap sends no command for the request. Thus a detach after this step does not lose its body.
  await harness.reader.waitForEnds(request.requestId, 1);
}

/** True when the reader got the request event of the account request with this index after the stop with the index `stop`. */
function readAfterStop(harness: CaptureSessionHarness, index: number, stop = 0): boolean {
  const request = harness.reader.events.filter((event) => event.kind === "request" && new URL(event.url).pathname === account)[index];
  return request !== undefined && harness.reader.eventsAfterStop(stop).includes(request);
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
  assert.match(harness.consoleErrors[0] ?? "", crashError);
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

test("after a detach, reads the answer of a hand-off on the WebSocket that the page kept open, at the time of each frame", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  // The page opens its WebSocket when it loads, and keeps it open. A frame before the detach gives the ID of that WebSocket.
  await harness.site.sendFramesToPage(['[{"type":"message","topic_id":"conversations"}]']);
  const [first] = await harness.reader.waitForFrames(1);

  harness.detachDebugger();
  await harness.reader.waitForStops(1);
  await harness.waitForEnables(2);
  // As ChatGPT does: the answer after the hand-off comes on the WebSocket that is open. The page opens no new WebSocket.
  const start = Date.now();
  harness.site.sendAnswers("handoff");
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(handoffAnswer);

  const frames = await Poll.until("done of the topic after the stop", () => {
    const after = harness.reader.eventsAfterStop(0).flatMap((event) => (event.kind === "frame" ? [event] : []));
    return after.some(({ data }) => data.includes('"type":"done"')) ? after : undefined;
  });
  const end = Date.now();
  assert.ok(
    frames.some(({ data }) => data.includes('"stream-item"')),
    "No frame after the stop has the stream items of the answer",
  );
  for (const frame of frames) {
    assert.equal(frame.requestId, first?.requestId);
    const time = Date.parse(frame.time);
    assert.ok(time >= start && time <= end, `${frame.time} is not in the time of the answer`);
  }
  assert.deepEqual(causes(harness.reader.stops), ["detach"]);
  assert.deepEqual(harness.errors, []);
  assert.deepEqual(harness.consoleErrors, []);
});

// Ticket ER11: at a new document of the page, the session gives the reader a document-replaced event through the queue of
// the tap. The reader of ChatGPT then waits for the topic of an answer after a hand-off again.

const reload = "A reload during a ChatGPT answer on the WebSocket gives the response line";

test(`${reload}: a reload gives the reader one document-replaced event with the time of the app, after the request of the new document and before the requests of the new page`, async (t) => {
  // The reader reads the request of the document of the start page, with no body.
  const harness = await CaptureSessionHarness.open(t, { requests: ["GET /"], bodies: { "GET /": { requestBody: false, responseBody: false } } });
  await harness.reader.waitForEnd(account);
  const earlier = harness.reader.replacements.length;
  const before = new Date().toISOString();

  await harness.reload();
  // The start page sends its account request when it loads.
  const [, accountRequest] = await harness.reader.waitForRequests(account, 2);
  const after = new Date().toISOString();

  const [replaced, ...others] = harness.reader.replacements.slice(earlier);
  assert.ok(replaced !== undefined, "The reader got no document-replaced event");
  assert.deepEqual(others, []);
  assert.ok(replaced.time >= before && replaced.time <= after, `${replaced.time} is not the time of the reload`);
  const [, documentRequest] = await harness.reader.waitForRequests("/", 2);
  assert.ok(documentRequest !== undefined && accountRequest !== undefined);
  const { events } = harness.reader;
  assert.ok(events.indexOf(documentRequest) < replaced.eventsBefore, "The request of the new document came after the event");
  assert.ok(events.indexOf(accountRequest) >= replaced.eventsBefore, "The account request of the new page came before the event");
  assert.deepEqual(harness.errors, []);
  assert.deepEqual(harness.reader.stops, []);
});

test(`${reload}: a change of the page inside the same document gives no document-replaced event`, async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  const earlier = harness.reader.replacements.length;

  // A change of the address with the history API, and a change of the hash, as a page of a chat does.
  await harness.runInPage(`history.pushState({}, "", "/c/conversation-TEST1"); location.hash = "answer"; location.href`);
  // The account request after the changes: the reader then has each event that came before it.
  await readAccountRequest(harness, 2);

  assert.equal(harness.reader.replacements.length, earlier);
  assert.equal(await harness.runInPage("location.href"), harness.site.page("/c/conversation-TEST1#answer").href);
});

test(`${reload}: a reload that ends on the error page of the browser gives one document-replaced event, and the next reload one more. A reload that gets HTTP 204 keeps the document, and gives none`, async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  const earlier = harness.reader.replacements.length;

  // The site closes the connection. The browser shows its error page, and Electron gives no did-navigate for it.
  harness.site.answerStartPage("no-response");
  await harness.reload();
  await Poll.until("a document-replaced event for the error page", () => (harness.reader.replacements.length > earlier ? true : undefined));
  harness.site.answerStartPage("page");
  await harness.reload();
  // The start page sends its account request when it loads. The reader then has each event that came before it.
  await harness.reader.waitForRequests(account, 2);
  assert.equal(harness.reader.replacements.length, earlier + 2);

  await harness.runInPage("window.lucidioDocument = 'kept'");
  harness.site.answerStartPage("no-content");
  await harness.reloadUntilStopped();
  assert.equal(await harness.runInPage("window.lucidioDocument"), "kept");
  await readAccountRequest(harness, 3);
  assert.equal(harness.reader.replacements.length, earlier + 2);
  assert.deepEqual(harness.errors, []);
  assert.deepEqual(harness.reader.stops, []);
});

test("SignedInRequests keeps the sign-in of the page's requests after the session attaches again", async (t) => {
  const harness = await CaptureSessionHarness.open(t, { keepReceived: true });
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

test("a try from before a crash changes nothing when its Network.enable ends with the time limit after the capture started again", async (t) => {
  const harness = await CaptureSessionHarness.open(t, { waits, timeLimit });
  await harness.reader.waitForEnd(account);
  harness.probe.holdNext("Network.enable", never);

  // The try after the detach waits for its Network.enable, as a command that waits at a crash.
  harness.detachDebugger();
  await harness.waitForSentEnables(2);
  // The crash starts a new series of tries. The capture is already stopped. Thus no crash stop comes.
  await harness.crashPage();
  await harness.waitForEnables(2);
  // Then the Network.enable of the earlier try ends with the time limit.
  const late = `Error: Network.enable did not end in ${timeLimit} ms.`;
  await Poll.until("end of the held Network.enable", () => (harness.errors.map(String).includes(late) ? true : undefined));
  await readAccountRequest(harness, 3);

  assert.deepEqual(causes(harness.reader.stops), ["detach"]);
  assert.ok(readAfterStop(harness, 2), "The reader did not get the request after the stop");
  // The capture did not stop for good: a detach stops it, and the session starts it again.
  harness.detachDebugger();
  await harness.reader.waitForStops(2);
  await harness.waitForEnables(3);
  await readAccountRequest(harness, 4);

  assert.deepEqual(causes(harness.reader.stops), ["detach", "detach"]);
  assert.ok(readAfterStop(harness, 3, 1), "The reader did not get the request after the second stop");
  assert.equal(harness.probe.attaches.length, 3);
  assert.equal(harness.sentEnables, 4);
  assert.deepEqual(harness.errors.map(String), [late]);
  assert.equal(harness.consoleErrors.length, 1);
  assert.match(harness.consoleErrors[0] ?? "", crashError);
});

test("a try from before a crash changes nothing when its Network.enable succeeds while the tries after the crash fail", async (t) => {
  const harness = await CaptureSessionHarness.open(t, { waits });
  await harness.reader.waitForEnd(account);
  // The test ends each of the next three Network.enable commands. These are the commands of the try after the detach, and of the first two tries after the crash.
  const [earlier, first, second] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  for (const { promise } of [earlier, first, second]) harness.probe.holdNext("Network.enable", promise);
  const refused = new Error("The test refused Network.enable.");

  harness.detachDebugger();
  await harness.waitForSentEnables(2);
  // The crash starts a new series of tries. Its first try fails, and then the page loads again.
  const crashed = harness.crashPage();
  await harness.waitForSentEnables(3);
  first.reject(refused);
  await crashed;
  // While the second try of the new series waits, the Network.enable of the earlier try succeeds.
  await harness.waitForSentEnables(4);
  earlier.resolve();
  await harness.waitForEnables(3);
  // The second try of the new series fails, and its third try starts the capture.
  second.reject(refused);
  await harness.waitForEnables(5);
  await readAccountRequest(harness, 2);

  assert.deepEqual(causes(harness.reader.stops), ["detach"]);
  assert.ok(readAfterStop(harness, 1), "The reader did not get the request after the stop");
  assert.equal(harness.probe.attaches.length, 2);
  assert.equal(harness.sentEnables, 5);
  assert.deepEqual(harness.errors.map(String), [String(refused), String(refused)]);
  assert.equal(harness.consoleErrors.length, 1);
  assert.match(harness.consoleErrors[0] ?? "", crashError);
});

test("at its end, gives the reader one quit stop, also when it ends twice", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);

  // As at Cmd+Q: the capture ends while the window is open.
  await Promise.all([harness.session.end(), harness.session.end()]);

  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  // Then the window closes, and the debugger detaches. This is part of the quit.
  await harness.closeWindow();
  assert.deepEqual(harness.probe.detaches, ["target closed"]);
  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  assert.equal(harness.probe.attaches.length, 1);
  assert.deepEqual(harness.consoleErrors, []);
});

test("gives no detach stop when the page closes before the end, and then gives the quit stop at its end", async (t) => {
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);

  // The page closes before its capture ends. The detach of a closed page is not a stop.
  await harness.closeWindow();
  await Poll.until("detach of the closed page", () => (harness.probe.detaches.length > 0 ? true : undefined));
  await harness.session.end();

  // One quit stop, one attach, and no console error.
  assert.deepEqual(
    { stops: causes(harness.reader.stops), attaches: harness.probe.attaches.length, consoleErrors: harness.consoleErrors },
    { stops: ["quit"], attaches: 1, consoleErrors: [] },
  );
});

// A closed window stops only its own capture (plan of more AI products, rule 9, ticket T13). When the employee closes a
// window, the window first ends the capture of its pages, while the pages are still open, and then closes them.

test("when its window closes, the session ends while the page is open: the reader gets the answer that the page has, one quit stop and no detach stop, and nothing starts the capture again", async (t) => {
  // The test lets the held command go also when it fails. node:test runs the after hooks in the order of their calls,
  // so this hook comes before the hooks of the harness.
  const release = Promise.withResolvers<void>();
  t.after(() => release.resolve());
  const harness = await CaptureSessionHarness.open(t);
  await harness.reader.waitForEnd(account);
  // The page gets an answer when its window closes. The tap still waits for the body of the answer.
  const streamCommands = (): number => harness.probe.commands.filter(({ method }) => method === "Network.streamResourceContent").length;
  const before = streamCommands();
  harness.probe.holdNext("Network.streamResourceContent", release.promise);
  await harness.sendPrompt("Write a long story");
  harness.site.startAnswer("Once upon a time").catch(() => {});
  await harness.waitForAnswer("Once upon a time");
  // The page shows the answer before the tap asks for its body: wait until the tap sent the command that the probe holds.
  await Poll.until("held Network.streamResourceContent", () => (streamCommands() > before ? true : undefined));

  // As the window does when the employee closes it: the capture ends first, while the page is open.
  const ended = harness.session.end();
  release.resolve();
  await ended;

  // The tap read the body of the answer from the open page, and then gave the one quit stop.
  const data = harness.reader.events.flatMap((event) => (event.kind === "data" ? [event.data] : [])).join("");
  assert.match(data, /Once upon a time/);
  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  assert.equal(harness.reader.stops[0]?.eventsBefore, harness.reader.events.length, "The reader got an event after the stop");
  // Nothing starts the capture again: not a detach of the debugger, and not a new load of the page.
  const replacements = harness.reader.replacements.length;
  harness.detachDebugger();
  await harness.reload();
  assert.equal(harness.probe.attaches.length, 1);
  assert.equal(harness.sentEnables, 1);
  // After the quit stop, the new document gives the reader no event (ticket ER11).
  assert.equal(harness.reader.replacements.length, replacements);
  // Then the window closes the page.
  await harness.closeWindow();
  assert.deepEqual(causes(harness.reader.stops), ["quit"]);
  assert.deepEqual(harness.errors, []);
  assert.deepEqual(harness.consoleErrors, []);
});
