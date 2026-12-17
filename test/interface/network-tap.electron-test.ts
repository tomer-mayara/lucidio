import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ClaudeReader } from "../../src/lucidio-app/capture/claude/claude-reader.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import type { CaptureStop, LostCause, NetworkEvent, ReadBodies, RequestSent } from "../../src/lucidio-app/capture/network-event.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import { NetworkTap } from "../../src/lucidio-app/shell/network-tap.ts";
import { BinaryBackend } from "../fixtures/binary-backend.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import type { DebuggerProbe } from "../fixtures/debugger-probe.ts";
import { LostBodyMessages } from "../fixtures/lost-body-messages.ts";
import { NetworkTapHarness, type NetworkTapOptions } from "../fixtures/network-tap-harness.ts";
import { Poll } from "../fixtures/poll.ts";
import { type RecordedEvent, RecordingNetworkReader } from "../fixtures/recording-network-reader.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

const conversation = ChatBackend.conversationPath;
const account = ChatBackend.accountPath;
const redirect = TestSite.redirectPath;
/** The backend splits the first character of more than one byte between two pieces of the stream. */
const answer = "Expenses rose by 4 % — Zwölf €. 😀";

/** The fields that each event kind can have. An event has no other field, thus no header. */
const fieldsOf: Readonly<Record<NetworkEvent["kind"], readonly string[]>> = {
  request: ["kind", "requestId", "time", "method", "url", "body", "bytes"],
  response: ["kind", "requestId", "time", "status", "contentType"],
  data: ["kind", "requestId", "time", "data"],
  bytes: ["kind", "requestId", "time", "bytes"],
  finished: ["kind", "requestId", "time"],
  failed: ["kind", "requestId", "time", "errorText"],
  lost: ["kind", "requestId", "time", "body", "cause"],
  frame: ["kind", "requestId", "time", "data"],
  "document-replaced": ["kind", "time"],
};
/** The format of the time of each event: UTC, with milliseconds. */
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** A page of the test site that answers each method. The reader reads a POST to it in the tests of a request body. */
const otherPage = "/other";
/** The time limit of each CDP command in the tests of the time limits, in ms. */
const timeLimit = 200;
/** The most bytes of a request body after the tap removes gzip (plan of more AI products, rule 14). */
const gzipLimit = 16 * 1024 * 1024;
/** A command that the browser never ends. */
const never = new Promise<void>(() => {});

/** A way in which the browser does not give a body: its command does not end in time, or the browser refuses it. */
interface BodyProblem {
  readonly name: string;
  /** Gives the commands with this method the problem. */
  readonly make: (probe: DebuggerProbe, method: string) => void;
  /** The error that the tap reports for a command with this method. */
  readonly error: (method: string) => string;
  /** The cause on the lost event (ticket ER22). */
  readonly cause: LostCause;
}

const bodyProblems: readonly BodyProblem[] = [
  { name: "does not give it in time", make: (probe, method) => probe.hold(method, never), error: (method) => `Error: ${method} did not end in ${timeLimit} ms.`, cause: "timeout" },
  { name: "refuses it", make: (probe, method) => probe.fail(method), error: (method) => `Error: The test made ${method} fail.`, cause: "browser" },
];
/** The commands with which the tap asks for a response body: first for the stream, and then for all of the body. */
const responseBodyCommands = ["Network.streamResourceContent", "Network.getResponseBody"] as const;

/** The kinds of the events, in their order. */
function kinds(events: readonly NetworkEvent[]): string[] {
  return events.map((event) => event.kind);
}

/**
 * Sends a POST with a Blob body to /other from the page. The request event of
 * a Blob has no body, so the tap asks the browser for it. Resolves with the
 * text of the response that the page got.
 */
async function postBlob(harness: NetworkTapHarness, text: string): Promise<string> {
  const response = await harness.runInPage(`fetch("${otherPage}", { method: "POST", body: new Blob([${JSON.stringify(text)}]) }).then((response) => response.text())`);
  assert.equal(typeof response, "string");
  return String(response);
}

/**
 * Opens the start page, with a short time limit for the commands if the test
 * gives no other, and waits until the first account request of the page has
 * ended. Then a problem that the test makes has an effect only on the
 * requests that the test sends.
 */
async function openIdle(t: TestContext, options: NetworkTapOptions = {}): Promise<NetworkTapHarness> {
  const harness = await NetworkTapHarness.open(t, { timeLimit, ...options });
  await harness.reader.waitForEnd(account);
  return harness;
}

/** An answer that the AI product started to send. */
interface StartedAnswer {
  /** The request event of the prompt. */
  readonly prompt: RequestSent;
  /** Lets the AI product send the rest of the answer. */
  readonly sendRest: () => void;
  /** Resolves with the answer stream when the AI product has sent all of it. */
  readonly sent: Promise<string>;
}

/**
 * Sends a prompt from the page, and waits until the reader has the first
 * event of this kind of the prompt request. The AI product sends the rest of
 * the answer when the test lets it.
 */
async function startAnswer(harness: NetworkTapHarness, kind: NetworkEvent["kind"]): Promise<StartedAnswer> {
  const rest = Promise.withResolvers<void>();
  await harness.sendPrompt("Summarize the expense report");
  const sent = harness.site.answer(answer, { rest: rest.promise });
  const [prompt] = await harness.reader.waitForRequests(conversation, 1);
  assert.ok(prompt !== undefined, "The page sent no prompt");
  await Poll.until(`${kind} event of the prompt request`, () => harness.reader.eventsOf(prompt.requestId).find((event) => event.kind === kind));
  return { prompt, sendRest: () => rest.resolve(), sent };
}

/** Sends a second account request from the page. Resolves with the events of the second request when it has ended. */
async function secondAccountRequest(harness: NetworkTapHarness): Promise<RecordedEvent[]> {
  await harness.requestAccount();
  const [, second] = await harness.reader.waitForRequests(account, 2);
  assert.ok(second !== undefined, "The page sent no second account request");
  return harness.reader.waitForEnds(second.requestId, 1);
}

/**
 * After the first stop, lets the AI product send the rest of the answer, and
 * then sends an account request. Checks that the reader gets no event of the
 * prompt request after the stop, and that it reads the account request
 * after the stop.
 */
async function checkReadsAfterStop(harness: NetworkTapHarness, { prompt, sendRest, sent }: StartedAnswer): Promise<void> {
  sendRest();
  await sent;
  await harness.waitForAnswer(answer);
  // The tap gives the events in their order. The page sends this request after the end of the answer.
  await harness.requestAccount();
  const request = await Poll.until("account request after the stop", () =>
    harness.reader.eventsAfterStop(0).find((event) => event.kind === "request" && new URL(event.url).pathname === account),
  );
  assert.deepEqual(kinds(await harness.reader.waitForEnds(request.requestId, 1)), ["request", "response", "data", "finished"]);
  assert.deepEqual(
    harness.reader.eventsAfterStop(0).filter((event) => event.requestId === prompt.requestId),
    [],
  );
}

/**
 * Sends an account request with this query from the page, and waits until
 * the browser has ended it. The query marks the request. Resolves with the
 * ID of the request.
 */
async function endedAccountRequest(harness: NetworkTapHarness, query: string): Promise<string> {
  await harness.runInPage(`fetch("${account}?${query}").then((response) => response.text())`);
  const sent = await harness.probe.waitForEvent(
    `account request with the query ${query}`,
    ({ method, params }) => method === "Network.requestWillBeSent" && JsonObject.from(params)?.object("request")?.string("url")?.endsWith(`?${query}`) === true,
  );
  await harness.probe.waitForEvent(`end of the account request with the query ${query}`, ({ method, requestId }) => method === "Network.loadingFinished" && requestId === sent.requestId);
  return sent.requestId ?? "";
}

/** A POST with a Blob body, whose body command the browser holds. */
interface HeldBlobPost {
  readonly requestId: string;
  /** The text of the response that the page got. */
  readonly response: string;
}

/**
 * Holds `Network.getRequestPostData` until `release` resolves, and sends a
 * POST with a Blob body to /other from the page. Resolves when the browser
 * has ended the request. The tap handles the events in order, so the held
 * command also holds the events of the request after it.
 */
async function postHeldBlob(harness: NetworkTapHarness, release: Promise<void>): Promise<HeldBlobPost> {
  harness.probe.hold("Network.getRequestPostData", release);
  const response = await postBlob(harness, "Zwölf €");
  const asked = await Poll.until("command for the Blob body", () => harness.probe.commands.find(({ method }) => method === "Network.getRequestPostData"));
  const requestId = asked.requestId ?? "";
  await harness.probe.waitForEvent("end of the Blob request", (event) => event.method === "Network.loadingFinished" && event.requestId === requestId);
  return { requestId, response };
}

/** Stops the capture with the time of the clock. Resolves with the time in ms until the reader had the stop. */
async function stopNow(harness: NetworkTapHarness, cause: CaptureStop): Promise<number> {
  const start = performance.now();
  await harness.stop(new Date().toISOString(), cause);
  return performance.now() - start;
}

/** The methods of the commands that the tap sent for this request, in their order. */
function commandsFor(harness: NetworkTapHarness, requestId: string): string[] {
  return harness.probe.commands.filter((command) => command.requestId === requestId).map(({ method }) => method);
}

/** The bodies of a request that a reader reads as bytes. */
const bothBodiesAsBytes: ReadBodies = { requestBody: true, responseBody: true, bytes: true };

/** A page whose reader reads both bodies of each POST to a binary backend as bytes. */
interface BytesPage {
  readonly harness: NetworkTapHarness;
  readonly backend: BinaryBackend;
}

/**
 * Starts a binary backend, and opens the start page with a reader that reads
 * both bodies of each POST to the backend as bytes. Waits until the first
 * account request of the page has ended, as `openIdle()` does.
 */
async function openForBytes(t: TestContext, options: NetworkTapOptions = {}): Promise<BytesPage> {
  const backend = await BinaryBackend.start(t);
  const rpc = `POST ${backend.url}`;
  const harness = await NetworkTapHarness.open(t, { requests: [rpc], bodies: { [rpc]: bothBodiesAsBytes }, ...options });
  await harness.reader.waitForEnd(account);
  return { harness, backend };
}

/** A POST from the page to the binary backend. */
interface BinaryPost {
  /** The code of the body in the page. See `bytesInPage()`. */
  readonly body: string;
  /** The headers of the request, with each name as the page writes it. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The path of the POST. The default is `BinaryBackend.path`. The backend answers each POST in the same way. */
  readonly path?: string;
}

/** The code of a Uint8Array with these bytes in the page. */
function bytesInPage(bytes: Uint8Array): string {
  return `Uint8Array.from(atob("${Buffer.from(bytes).toString("base64")}"), (character) => character.charCodeAt(0))`;
}

/**
 * Sends the POSTs to the binary backend from the page, with `fetch`, one
 * after the other: each POST goes when the page has the response of the POST
 * before it. Thus their request events come in the order of the POSTs. The
 * page reads each answer, but does not wait for its end. Resolves when the
 * page has the response of the last POST.
 */
async function sendFromPage(harness: NetworkTapHarness, backend: BinaryBackend, posts: readonly BinaryPost[]): Promise<void> {
  const sends = posts.map(
    ({ body, headers = {}, path = BinaryBackend.path }) =>
      `void (await fetch(${JSON.stringify(new URL(path, backend.url).href)}, { method: "POST", headers: ${JSON.stringify(headers)}, body: ${body} })).arrayBuffer();`,
  );
  await harness.runInPage(`(async () => { ${sends.join(" ")} })()`);
}

/** Sends the POSTs as `sendFromPage()` does. Resolves with their request events. */
async function postFromPage(harness: NetworkTapHarness, backend: BinaryBackend, posts: readonly BinaryPost[]): Promise<RequestSent[]> {
  await sendFromPage(harness, backend, posts);
  return harness.reader.waitForRequests(BinaryBackend.path, posts.length);
}

/**
 * Holds `Network.getRequestPostData` until `release` resolves, and sends a
 * POST with a gzip body from the page to the binary backend. After the tap
 * removes gzip, the body is 16 MiB of zeros: see `isLargeBody()`. Thus the
 * tap needs some time to remove gzip. Resolves with the ID of the request,
 * when the browser has ended it. The tap handles the events in order, so the
 * held command also holds the events of the request after it.
 */
async function postHeldGzip({ harness, backend }: BytesPage, release: Promise<void>): Promise<string> {
  harness.probe.hold("Network.getRequestPostData", release);
  backend.sendRest();
  await sendFromPage(harness, backend, [{ headers: { "Content-Encoding": "gzip" }, body: bytesInPage(gzipSync(new Uint8Array(gzipLimit))) }]);
  const { requestId = "" } = await Poll.until("command for the gzip body", () => harness.probe.commands.find(({ method }) => method === "Network.getRequestPostData"));
  await harness.probe.waitForEvent("end of the gzip request", (event) => event.method === "Network.loadingFinished" && event.requestId === requestId);
  return requestId;
}

/** True when the request event has the body of `postHeldGzip()`, with gzip removed: 16 MiB of zeros, the limit. */
function isLargeBody(event: NetworkEvent | undefined): boolean {
  return event?.kind === "request" && event.bytes?.length === gzipLimit && event.bytes.every((byte) => byte === 0);
}

/** The bytes of the bytes events, in their order. */
function piecesOf(events: readonly NetworkEvent[]): Uint8Array[] {
  return events.flatMap((event) => (event.kind === "bytes" ? [event.bytes] : []));
}

test("gives the request, response, data and finished events of the first GET /backend-api/me", async (t) => {
  const harness = await NetworkTapHarness.open(t);

  const request = await harness.reader.waitForEnd(account);

  assert.deepEqual(
    request.events.map((event) => event.kind),
    ["request", "response", "data", "finished"],
  );
  const [sent, response] = request.events;
  assert.deepEqual(sent?.kind === "request" && [sent.method, sent.url, sent.body], ["GET", harness.site.page(account).href, undefined]);
  assert.deepEqual(response?.kind === "response" && [response.status, response.contentType], [200, "application/json"]);
  assert.match(RecordingNetworkReader.body(request), /^\{"object":"","id":"ua-TEST\w+","name":"","email":""/);
  assert.deepEqual(harness.errors, []);
});

test("the start page waits until Network.enable ends, so that the tap reads its first request", async (t) => {
  // The browser enables the domain late: when the site has the first request, or after 500 ms.
  const harness = await NetworkTapHarness.open(t, {
    holdEnable: (site) => Promise.race([site.accountRequested(), delay(500)]),
  });

  const request = await harness.reader.waitForEnd(account);

  assert.equal(request.events[0]?.kind, "request");
  assert.deepEqual(harness.attached, [true]);
  assert.deepEqual(harness.errors, []);
});

test("loads the start page also when the Network domain does not start in time, and reports it", async (t) => {
  const harness = await NetworkTapHarness.open(t, { holdEnable: () => new Promise(() => {}), timeLimit: 200 });

  assert.equal(await harness.runInPage("document.title"), TestSite.startPageTitle);
  assert.deepEqual(harness.attached, [false]);
  assert.deepEqual(
    harness.errors.map((error) => String(error)),
    ["Error: Network.enable did not end in 200 ms."],
  );
});

test("gives the body of a request, and its address with no query", async (t) => {
  const harness = await NetworkTapHarness.open(t);

  await harness.sendPrompt("Summarize the expense report");
  await harness.runInPage(`void fetch("${conversation}?model=x", { method: "POST", body: new Blob(['{"text":"Zwölf €"}']) })`);

  const [prompt, blob] = await harness.reader.waitForRequests(conversation, 2);
  assert.match(prompt?.body ?? "", /"content":\{"content_type":"text","parts":\["Summarize the expense report"\]\}/);
  assert.equal(blob?.url, harness.site.page(conversation).href);
  assert.equal(blob?.body, '{"text":"Zwölf €"}');
  // The event of a Blob request has no body. The tap asks for it.
  assert.ok(
    harness.probe.commands.some(({ method, requestId }) => method === "Network.getRequestPostData" && requestId === blob?.requestId),
    "The tap did not ask for the body of the Blob request",
  );
  assert.deepEqual(harness.errors, []);
});

test("reads a streamed answer in full, although the page aborts it after [DONE]", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  await harness.sendPrompt("Summarize the expense report");

  const sent = await harness.site.answer(answer);

  const request = await harness.reader.waitForEnd(conversation);
  assert.equal(RecordingNetworkReader.body(request), sent);
  const end = request.events.at(-1);
  assert.equal(end?.kind === "failed" && end.errorText, "net::ERR_ABORTED");
  assert.deepEqual(harness.errors, []);
});

test("keeps the data that came before it asked for the stream", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  // The tap handles the events in order, so a held command also holds the events after it.
  await harness.reader.waitForEnd(account);
  const askForStream = Promise.withResolvers<void>();
  harness.probe.hold("Network.streamResourceContent", askForStream.promise);
  const sendRest = Promise.withResolvers<void>();
  await harness.sendPrompt("Summarize the expense report");
  const [prompt] = await harness.reader.waitForRequests(conversation, 1);
  assert.ok(prompt !== undefined, "The page sent no prompt");
  const sent = harness.site.answer(answer, { rest: sendRest.promise });

  // The start of the answer stream is in the browser before the tap asks for the stream.
  const early = await harness.probe.waitForEvent(
    "data of the answer",
    ({ method, requestId }) => method === "Network.dataReceived" && requestId === prompt.requestId,
  );
  assert.equal(typeof early.params === "object" && early.params !== null && "data" in early.params, false);
  askForStream.resolve();
  await harness.probe.waitForSettled("Network.streamResourceContent", prompt.requestId);
  sendRest.resolve();

  const request = await harness.reader.waitForEnd(conversation);
  assert.equal(RecordingNetworkReader.body(request), await sent);
  const [, response, first] = request.events;
  assert.ok(response?.kind === "response" && first?.kind === "data", "The first event after the response is not data");
  assert.equal(first.time, response.time);
  assert.deepEqual(harness.errors, []);
});

test("keeps no header and no cookie", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  await harness.signIn();
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);
  await harness.reader.waitForEnd(conversation);

  for (const event of harness.reader.events) {
    for (const field of Object.keys(event)) assert.ok(fieldsOf[event.kind].includes(field), `A ${event.kind} event has ${field}`);
  }
  const events = JSON.stringify(harness.reader.events);
  assert.ok(!events.includes(harness.site.accessToken), "An event has the access token of the page");
  assert.doesNotMatch(events, /eyJ|Bearer|authorization|test-session|no-cache|charset/i);
  assert.match(events, new RegExp(NetworkTapHarness.account));
});

test("gives the time of each event in UTC, with milliseconds, in the order of the events", async (t) => {
  const before = Date.now();
  const harness = await NetworkTapHarness.open(t);
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);
  const request = await harness.reader.waitForEnd(conversation);
  const after = Date.now();

  for (const event of harness.reader.events) {
    assert.match(event.time, utcTime);
    const time = Date.parse(event.time);
    assert.ok(time >= before && time <= after, `${event.time} is not in the time of the test`);
  }
  // The last event is "failed", because the page aborts the request after [DONE].
  const times = request.events.map((event) => event.time);
  assert.deepEqual(times, times.toSorted());
});

test("uses only the Network domain, and asks for bodies only of the requests that the reader reads", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  await harness.runInPage(`fetch("/api/auth/session").then((response) => response.text())`);
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);
  await harness.reader.waitForEnd(conversation);

  const [enable, ...bodies] = harness.probe.commands;
  assert.equal(enable?.method, "Network.enable");
  const readRequests = new Set(harness.reader.events.map((event) => event.requestId));
  for (const { method, requestId } of bodies) {
    assert.match(method, /^Network\./);
    assert.ok(requestId !== undefined && readRequests.has(requestId), `${method} is for a request that the reader does not read`);
  }
  assert.ok(bodies.some(({ method }) => method === "Network.streamResourceContent"));
  assert.deepEqual(
    harness.reader.events.filter((event) => event.kind === "request" && !event.url.includes("/backend-api/")),
    [],
  );
});

test("gives no request body that the reader does not read, and does not ask the browser for it", async (t) => {
  const harness = await NetworkTapHarness.open(t, { bodies: { [`POST ${conversation}`]: { requestBody: false, responseBody: true } } });
  // A marker in the request bodies, as the content of an uploaded file.
  const content = "File content 5f0c1e";

  // The event of the prompt includes its body. The event of a Blob request does not include its body.
  await harness.sendPrompt(content);
  await harness.runInPage(`void fetch("${conversation}", { method: "POST", body: new Blob(['{"text":"${content}"}']) })`);

  const sent = await harness.reader.waitForRequests(conversation, 2);
  for (const request of sent) assert.deepEqual(Object.keys(request).toSorted(), ["kind", "method", "requestId", "time", "url"]);
  assert.doesNotMatch(JSON.stringify(harness.reader.events), new RegExp(content));
  assert.deepEqual(
    harness.probe.commands.filter(({ method }) => method === "Network.getRequestPostData"),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

test("gives no response body that the reader does not read, and does not ask the browser for it, but gives the response and the end", async (t) => {
  const noResponseBody = { requestBody: true, responseBody: false };
  const harness = await NetworkTapHarness.open(t, { bodies: { [`GET ${account}`]: noResponseBody, [`POST ${conversation}`]: noResponseBody } });
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);

  // The account response is small and complete. The answer streams, and the page aborts it after [DONE].
  const requests = [await harness.reader.waitForEnd(account), await harness.reader.waitForEnd(conversation)];

  assert.deepEqual(
    requests.map(({ events }) => events.map((event) => event.kind)),
    [
      ["request", "response", "finished"],
      ["request", "response", "failed"],
    ],
  );
  // The tap gives the request body, because the reader reads it.
  const [prompt] = await harness.reader.waitForRequests(conversation, 1);
  assert.match(prompt?.body ?? "", /Summarize the expense report/);
  assert.deepEqual(
    harness.probe.commands.filter(({ method }) => method === "Network.streamResourceContent" || method === "Network.getResponseBody"),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

test("gives the request, the response and the end of a request that the reader names with no body, and asks the browser for no body", async (t) => {
  const harness = await NetworkTapHarness.open(t, { bodies: { [`POST ${conversation}`]: { requestBody: false, responseBody: false } } });
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);

  // The answer streams, and the page aborts it after [DONE].
  const request = await harness.reader.waitForEnd(conversation);

  assert.deepEqual(
    request.events.map((event) => event.kind),
    ["request", "response", "failed"],
  );
  const [sent, response] = request.events;
  assert.deepEqual(Object.keys(sent ?? {}).toSorted(), ["kind", "method", "requestId", "time", "url"]);
  assert.deepEqual(response?.kind === "response" && [response.status, response.contentType], [200, "text/event-stream"]);
  assert.deepEqual(
    harness.probe.commands.filter(({ requestId }) => requestId === request.requestId),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

test("gives no body of an HTTP error, and does not ask the browser for it, but gives the response and the end", async (t) => {
  // The reader reads both bodies of the prompt. The backend refuses the prompt with HTTP 500 and a short JSON body.
  const harness = await NetworkTapHarness.open(t);
  harness.site.refusePrompts(500);

  await harness.sendPrompt("Summarize the expense report");

  const request = await harness.reader.waitForEnd(conversation);
  // The test does not depend on whether the page reads the body of the error. Thus it takes "finished" or "failed" as the end.
  assert.match(request.events.map((event) => event.kind).join(), /^request,response,(finished|failed)$/);
  const [, response] = request.events;
  assert.deepEqual(response?.kind === "response" && [response.status, response.contentType], [500, "application/json"]);
  assert.deepEqual(
    harness.probe.commands.filter(
      ({ method, requestId }) => requestId === request.requestId && (method === "Network.streamResourceContent" || method === "Network.getResponseBody"),
    ),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

test("ends a request at a redirect with the 3xx response, and gives the request to the new address with the same request ID", async (t) => {
  const harness = await NetworkTapHarness.open(t, { requests: [`GET ${redirect}`] });
  // The location header of the redirect has the new address with its query. No event may have the query.
  const query = "?marker=redirect-4d1c9e";

  await harness.runInPage(`fetch(${JSON.stringify(harness.site.redirectTo(harness.site.page(account + query)).href)}).then((response) => response.text())`);

  const [sent] = await harness.reader.waitForRequests(redirect, 1);
  assert.ok(sent !== undefined, "The page sent no request to the redirect page");
  const events = await harness.reader.waitForEnds(sent.requestId, 2);
  assert.deepEqual(
    events.map((event) => event.kind),
    ["request", "response", "finished", "request", "response", "data", "finished"],
  );
  const [, redirected, end, next, response] = events;
  assert.deepEqual([sent.method, sent.url], ["GET", harness.site.page(redirect).href]);
  assert.deepEqual(redirected?.kind === "response" && [redirected.status, redirected.contentType], [302, ""]);
  assert.deepEqual(next?.kind === "request" && [next.method, next.url], ["GET", harness.site.page(account).href]);
  assert.deepEqual(response?.kind === "response" && [response.status, response.contentType], [200, "application/json"]);
  // The redirect ends the first request at the time of the redirect, which is the time of the request to the new address.
  assert.deepEqual([redirected?.time, end?.time], [next?.time, next?.time]);
  assert.match(RecordingNetworkReader.body({ requestId: sent.requestId, events }), /^\{"object":"","id":"ua-TEST\w+"/);
  for (const event of events) {
    for (const field of Object.keys(event)) assert.ok(fieldsOf[event.kind].includes(field), `A ${event.kind} event has ${field}`);
  }
  assert.doesNotMatch(JSON.stringify(events), /marker/);
  assert.deepEqual(harness.errors, []);
});

test("ends a request at a redirect to an address that the reader does not read, and gives no event of the request to that address", async (t) => {
  const harness = await NetworkTapHarness.open(t, { requests: [`GET ${redirect}`] });

  await harness.runInPage(`fetch(${JSON.stringify(harness.site.redirectTo(harness.site.page("/other")).href)}).then((response) => response.text())`);
  // The tap gives the events in their order. The page sends this request after it has the response of the new address.
  await harness.runInPage(`fetch("${account}").then((response) => response.text())`);
  await harness.reader.waitForRequests(account, 2);

  const [sent] = await harness.reader.waitForRequests(redirect, 1);
  assert.ok(sent !== undefined, "The page sent no request to the redirect page");
  assert.deepEqual(
    harness.reader.eventsOf(sent.requestId).map((event) => event.kind),
    ["request", "response", "finished"],
  );
  // The tap asks for no body of the request to the new address.
  assert.deepEqual(
    harness.probe.commands.filter(({ requestId }) => requestId === sent.requestId),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

test("gives the text frames that the page receives on a WebSocket that the reader reads, in order, at the time of each frame", async (t) => {
  const before = Date.now();
  const harness = await NetworkTapHarness.open(t);
  // A text frame of more than 65535 bytes has a length of 8 bytes in its header.
  const texts = ['[{"type":"message","topic_id":"conversations"}]', answer, "x".repeat(70_000)];

  await harness.site.sendFramesToPage([texts[0] ?? "", Buffer.from([0x80, 0x00, 0xff]), ...texts.slice(1)]);

  const frames = await harness.reader.waitForFrames(texts.length);
  const after = Date.now();
  // The tap ignores the binary frame.
  assert.deepEqual(
    frames.map((frame) => frame.data),
    texts,
  );
  const socketId = frames[0]?.requestId;
  for (const frame of frames) {
    assert.deepEqual(Object.keys(frame).toSorted(), fieldsOf.frame.toSorted());
    assert.equal(frame.requestId, socketId);
    assert.match(frame.time, utcTime);
    const time = Date.parse(frame.time);
    assert.ok(time >= before && time <= after, `${frame.time} is not in the time of the test`);
  }
  const times = frames.map((frame) => frame.time);
  assert.deepEqual(times, times.toSorted());
  // The tap needs no CDP command to read the frames.
  assert.deepEqual(
    harness.probe.commands.filter(({ requestId }) => requestId === socketId),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

test("never gives a frame that the page sends, so no event has the sign-in token of the WebSocket", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  harness.site.sendAnswers("handoff");
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);

  const frames = await harness.reader.waitForFrames(harness.site.framesToPage.length);

  const sentByPage = harness.site.framesFromPage;
  assert.ok(sentByPage[0]?.includes(ChatPage.socketToken), "The first frame of the page has no sign-in token");
  assert.deepEqual(
    sentByPage.map((text) => text.match(/"type":"(\w+)"/)?.[1]),
    ["connect", "subscribe", "presence", "unsubscribe"],
  );
  for (const text of sentByPage) assert.ok(!frames.some((frame) => frame.data.includes(text)), `The reader got the frame ${text}`);
  assert.ok(!JSON.stringify(harness.reader.events).includes(ChatPage.socketToken), "An event has the sign-in token of the WebSocket");
});

test("gives no frame of a WebSocket that the reader does not read", async (t) => {
  const harness = await NetworkTapHarness.open(t, { readsSocket: false });
  harness.site.sendAnswers("handoff");
  await harness.sendPrompt("Summarize the expense report");
  await harness.site.answer(answer);
  await harness.waitForAnswer(answer);

  // The tap gives the events in their order. The page sends this request after it received the frames.
  await harness.runInPage(`fetch("${account}").then((response) => response.text())`);
  await harness.reader.waitForRequests(account, 2);

  assert.ok(harness.site.framesToPage.length > 0, "The site sent no frame");
  assert.deepEqual(harness.reader.frames(), []);
  assert.deepEqual(harness.errors, []);
});

test("gives the answer after a hand-off as the frames that the page receives", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  harness.site.sendAnswers("handoff");
  await harness.sendPrompt("Summarize the expense report");

  const sent = await harness.site.answer(answer);

  const frames = await harness.reader.waitForFrames(harness.site.framesToPage.length);
  assert.deepEqual(
    frames.map((frame) => frame.data),
    harness.site.framesToPage,
  );
  assert.ok(
    frames.some((frame) => frame.data.includes('"catchups"')) && frames.some((frame) => frame.data.includes('"stream-item"')),
    "No frame has the stream items of the answer",
  );
  // The reader also gets the conversation stream, which ends with the hand-off.
  assert.match(sent, /"type":"stream_handoff"/);
  assert.equal(RecordingNetworkReader.body(await harness.reader.waitForEnd(conversation)), sent);
  assert.deepEqual(harness.errors, []);
});

for (const problem of bodyProblems) {
  test(`gives the request with no body and then a lost event when the browser ${problem.name}, and the page gets its response`, async (t) => {
    const harness = await openIdle(t, { requests: [`POST ${otherPage}`] });
    problem.make(harness.probe, "Network.getRequestPostData");

    const response = await postBlob(harness, "File content 5f0c1e");

    const request = await harness.reader.waitForEnd(otherPage);
    assert.deepEqual(kinds(request.events), ["request", "lost", "response", "data", "finished"]);
    const [sent, lost] = request.events;
    assert.deepEqual(Object.keys(sent ?? {}).toSorted(), ["kind", "method", "requestId", "time", "url"]);
    assert.deepEqual(lost, { kind: "lost", requestId: request.requestId, time: sent?.time, body: "request", cause: problem.cause });
    assert.equal(RecordingNetworkReader.body(request), response);
    assert.doesNotMatch(JSON.stringify(harness.reader.events), /5f0c1e/);
    // The tap continues with the other requests.
    await harness.requestAccount();
    await harness.reader.waitForRequests(account, 2);
    assert.deepEqual(harness.errors.map(String), [problem.error("Network.getRequestPostData")]);
  });

  test(`gives a lost event in the place of the response body, and the end of the request, when the browser ${problem.name}`, async (t) => {
    const harness = await openIdle(t);
    for (const method of responseBodyCommands) problem.make(harness.probe, method);

    const events = await secondAccountRequest(harness);

    assert.deepEqual(kinds(events), ["request", "response", "lost", "finished"]);
    const [, response, lost] = events;
    assert.deepEqual(lost, { kind: "lost", requestId: response?.requestId, time: response?.time, body: "response", cause: problem.cause });
    assert.deepEqual(harness.errors.map(String), [problem.error("Network.getResponseBody")]);
  });
}

test("gives the complete response body when the stream does not start in time", async (t) => {
  const harness = await openIdle(t);
  harness.probe.hold("Network.streamResourceContent", never);

  const events = await secondAccountRequest(harness);

  assert.deepEqual(kinds(events), ["request", "response", "data", "finished"]);
  assert.match(RecordingNetworkReader.body({ requestId: "", events }), /^\{"object":"","id":"ua-TEST\w+"/);
  assert.deepEqual(harness.errors, []);
});

test("gives no data of a response whose body is lost, also when the stream starts after the time limit", async (t) => {
  const harness = await openIdle(t);
  const startStream = Promise.withResolvers<void>();
  harness.probe.hold("Network.streamResourceContent", startStream.promise);
  harness.probe.fail("Network.getResponseBody");
  const { prompt, sendRest, sent } = await startAnswer(harness, "lost");

  // The browser starts the stream after the time limit. Then the rest of the answer comes.
  startStream.resolve();
  await harness.probe.waitForSettled("Network.streamResourceContent", prompt.requestId);
  sendRest();
  await sent;
  await harness.waitForAnswer(answer);

  const request = await harness.reader.waitForEnd(conversation);
  assert.deepEqual(kinds(request.events), ["request", "response", "lost", "failed"]);
  assert.deepEqual(harness.errors.map(String), ["Error: The test made Network.getResponseBody fail."]);
});

test("waits for a body command at a quit, and sends the body commands of the requests in the queue, and then gives the stop to the reader after the events that came before it, with the time and the cause of the stop", async (t) => {
  const harness = await NetworkTapHarness.open(t, { requests: [`POST ${otherPage}`] });
  const giveBody = Promise.withResolvers<void>();
  const { requestId, response } = await postHeldBlob(harness, giveBody.promise);
  // The events of this request wait in the queue, after the command for the Blob body.
  const queued = await endedAccountRequest(harness, "queued");

  const time = new Date().toISOString();
  const stopped = harness.stop(time, "quit");
  // At a quit, the stop waits for the body, so that the reader gets the data that the page has.
  await delay(100);
  assert.equal(harness.reader.stops.length, 0, "The tap gave the stop before the body");
  giveBody.resolve();
  await stopped;

  const events = harness.reader.eventsOf(requestId);
  assert.deepEqual(kinds(events), ["request", "response", "data", "finished"]);
  assert.equal(RecordingNetworkReader.body({ requestId, events }), response);
  // The tap stops to listen at a quit, so it gave these events before the stop.
  assert.deepEqual(kinds(harness.reader.eventsOf(queued)), ["request", "response", "data", "finished"]);
  const [stop, ...others] = harness.reader.stops;
  assert.deepEqual([stop?.time, stop?.cause, others], [time, "quit", []]);
  const end = harness.reader.events.findIndex((event) => event.requestId === requestId && event.kind === "finished");
  assert.ok(end !== -1 && end < (stop?.eventsBefore ?? 0), "The reader got the end of the request after the stop");
});

test("does not wait for a request body at a crash: gives no event of its request, no lost event and no error", async (t) => {
  // The default time limit, so that a wait for the body shows.
  const harness = await openIdle(t, { requests: [`POST ${otherPage}`], timeLimit: NetworkTap.timeLimit });
  const { requestId } = await postHeldBlob(harness, never);

  const waited = await stopNow(harness, "crash");

  assert.deepEqual(harness.reader.eventsOf(requestId), []);
  assert.deepEqual(
    harness.reader.stops.map(({ cause }) => cause),
    ["crash"],
  );
  // The tap asks for no other body of the request.
  assert.deepEqual(commandsFor(harness, requestId), ["Network.getRequestPostData"]);
  assert.deepEqual(harness.errors, []);
  assert.ok(waited < NetworkTap.timeLimit / 2, `The stop waited ${Math.round(waited)} ms for the body`);
});

test("does not wait for a response body at a detach: gives only the request and the response, no lost event and no error, and reads the requests after the stop", async (t) => {
  // The default time limit, so that a wait for the body shows.
  const harness = await openIdle(t, { timeLimit: NetworkTap.timeLimit });
  harness.probe.hold("Network.streamResourceContent", never);
  const started = await startAnswer(harness, "response");

  const waited = await stopNow(harness, "detach");
  // The commands that the tap sends after the stop get their result.
  harness.probe.hold("Network.streamResourceContent", Promise.resolve());
  await checkReadsAfterStop(harness, started);

  assert.deepEqual(
    harness.reader.stops.map(({ cause }) => cause),
    ["detach"],
  );
  assert.deepEqual(kinds(harness.reader.eventsOf(started.prompt.requestId)), ["request", "response"]);
  // The tap does not ask for the complete body.
  assert.deepEqual(commandsFor(harness, started.prompt.requestId), ["Network.streamResourceContent"]);
  assert.deepEqual(harness.errors, []);
  assert.ok(waited < NetworkTap.timeLimit / 2, `The stop waited ${Math.round(waited)} ms for the body`);
});

test("sends no body command from a crash until the stop has its turn in the queue: gives only the request and the response of a request in the queue, no lost event and no error", async (t) => {
  // The default time limit, so that a wait for a body shows.
  const harness = await openIdle(t, { timeLimit: NetworkTap.timeLimit });
  harness.probe.hold("Network.streamResourceContent", never);
  const started = await startAnswer(harness, "response");
  // The events of this request wait in the queue, after the command for the answer.
  const queued = await endedAccountRequest(harness, "queued");

  const waited = await stopNow(harness, "crash");
  // The commands that the tap sends after the stop get their result.
  harness.probe.hold("Network.streamResourceContent", Promise.resolve());
  await checkReadsAfterStop(harness, started);

  assert.deepEqual(commandsFor(harness, queued), []);
  assert.deepEqual(kinds(harness.reader.eventsOf(queued)), ["request", "response"]);
  assert.deepEqual(
    harness.reader.eventsAfterStop(0).filter((event) => event.requestId === queued),
    [],
  );
  assert.ok(!harness.reader.events.some((event) => event.kind === "lost"), "The reader got a lost event");
  assert.deepEqual(harness.errors, []);
  assert.ok(waited < NetworkTap.timeLimit / 2, `The stop waited ${Math.round(waited)} ms for a body`);
});

test("forgets the open requests at a stop: gives no more events of them, and reads the requests after the stop", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  const started = await startAnswer(harness, "data");

  await harness.stop(new Date().toISOString(), "detach");

  await checkReadsAfterStop(harness, started);
  assert.deepEqual(harness.errors, []);
});

test("keeps reading a WebSocket at a stop for a detach or a failed Network.enable, because the page keeps it open", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  // The account request of the page load ends first, so that only the frames come after the stops.
  await harness.reader.waitForEnd(account);
  const texts = ['[{"type":"message","topic_id":"first"}]', '[{"type":"message","topic_id":"after-detach"}]', '[{"type":"message","topic_id":"after-enable"}]'];
  await harness.site.sendFramesToPage([texts[0] ?? ""]);
  await harness.reader.waitForFrames(1);

  await stopNow(harness, "detach");
  await harness.site.sendFramesToPage([texts[1] ?? ""]);
  await harness.reader.waitForFrames(2);
  await stopNow(harness, "enable");
  await harness.site.sendFramesToPage([texts[2] ?? ""]);

  const frames = await harness.reader.waitForFrames(3);
  assert.deepEqual(
    frames.map(({ data }) => data),
    texts,
  );
  assert.equal(new Set(frames.map(({ requestId }) => requestId)).size, 1);
  assert.deepEqual(harness.reader.eventsAfterStop(0), frames.slice(1));
  assert.deepEqual(harness.reader.eventsAfterStop(1), frames.slice(2));
  assert.deepEqual(harness.errors, []);
});

test("forgets the WebSockets at a crash stop, because the page loses them", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  // The account request of the page load ends first, so that the account request after the stop is the second one.
  await harness.reader.waitForEnd(account);
  const [first, after] = ['[{"type":"message","topic_id":"first"}]', '[{"type":"message","topic_id":"after-crash"}]'];
  await harness.site.sendFramesToPage([first]);
  await harness.reader.waitForFrames(1);

  await stopNow(harness, "crash");
  // In this test, the page did not crash, so the browser still gives the frames of its WebSocket.
  await harness.site.sendFramesToPage([after]);
  await harness.probe.waitForEvent("frame after the crash stop", ({ method, params }) => method === "Network.webSocketFrameReceived" && JSON.stringify(params).includes("after-crash"));
  // The tap gives the events in their order. The page sends this request after the browser gave the frame.
  await endedAccountRequest(harness, "after=crash");
  await harness.reader.waitForRequests(account, 2);

  assert.deepEqual(
    harness.reader.frames().map(({ data }) => data),
    [first],
  );
  assert.deepEqual(harness.errors, []);
});

test("gives no more events after the stop at quit, and stops to listen to the debugger", async (t) => {
  const harness = await NetworkTapHarness.open(t);
  await harness.reader.waitForEnd(account);
  const listeners = harness.probe.debugger.listenerCount("message");
  const before = harness.reader.events.length;

  await harness.stop(new Date().toISOString(), "quit");
  // The browser still sends the events of this request to the debugger.
  await endedAccountRequest(harness, "after=quit");

  assert.equal(harness.probe.debugger.listenerCount("message"), listeners - 1);
  assert.equal(harness.reader.events.length, before);
  assert.deepEqual(harness.reader.stops.map(({ cause }) => cause), ["quit"]);
});

test("A reader gets the exact bytes of a binary body", async (t) => {
  // Given a reader that asks for the bytes of the bodies of a request
  const { harness, backend } = await openForBytes(t);
  // Bytes that are not UTF-8 text. UTF-8 text, whose text in the request event has other bytes. A Blob, whose request event has no body.
  const [binary, text, blob] = [Uint8Array.of(0x0a, 0x05, 0xff, 0x00, 0x80, 0xfe, 0xc3), Uint8Array.of(0x0a, 0x02, 0xc3, 0xa9), Uint8Array.of(0x12, 0x03, 0xff, 0x00, 0xc0)];

  // When the page sends the request with a binary body
  const sent = await postFromPage(harness, backend, [{ body: bytesInPage(binary) }, { body: bytesInPage(text) }, { body: `new Blob([${bytesInPage(blob)}])` }]);
  // Then the request event has the exact bytes of the request body
  assert.deepEqual(
    sent.map((request) => request.bytes),
    [binary, text, blob],
  );
  // And the server answers with a binary body in two pieces
  for (const { requestId } of sent) await Poll.until(`first piece of the answer to ${requestId}`, () => piecesOf(harness.reader.eventsOf(requestId))[0]);
  backend.sendRest();

  // And the bytes events have the exact bytes of the response body
  for (const { requestId } of sent) {
    const events = await harness.reader.waitForEnds(requestId, 1);
    assert.deepEqual(kinds(events), ["request", "response", "bytes", "bytes", "finished"]);
    const [, response] = events;
    assert.deepEqual(response?.kind === "response" && [response.status, response.contentType], [200, "application/proto"]);
    assert.deepEqual(piecesOf(events), BinaryBackend.answer);
  }
  // And no event has a body as text
  const posts = new Set(sent.map(({ requestId }) => requestId));
  const events = harness.reader.events.filter((event) => posts.has(event.requestId));
  assert.deepEqual(
    events.filter((event) => event.kind === "data" || (event.kind === "request" && "body" in event)),
    [],
  );
  for (const event of events) {
    for (const field of Object.keys(event)) assert.ok(fieldsOf[event.kind].includes(field), `A ${event.kind} event has ${field}`);
  }
  // The tap asks the browser for each request body, also when the request event has the body as text.
  assert.deepEqual(
    sent.map(({ requestId }) => commandsFor(harness, requestId)[0]),
    sent.map(() => "Network.getRequestPostData"),
  );
  assert.deepEqual(harness.errors, []);
});

test("gives the bytes of a request body with the gzip encoding removed, and a lost event in the place of a body with another encoding, with gzip that is not correct, or of more than 16 MiB", async (t) => {
  const { harness, backend } = await openForBytes(t);
  backend.sendRest();
  const bytes = Uint8Array.of(0x0a, 0x03, 0xff, 0xc3, 0xa9);
  const gzip = gzipSync(bytes);

  const sent = await postFromPage(harness, backend, [
    { headers: { "content-encoding": "gzip" }, body: bytesInPage(gzip) },
    { headers: { "Content-ENCODING": "GZIP" }, body: bytesInPage(gzip) },
    { headers: { "Content-Encoding": "identity" }, body: bytesInPage(bytes) },
    // Gzip that is not correct: it has no end.
    { headers: { "Content-Encoding": "gzip" }, body: bytesInPage(gzip.subarray(0, 12)) },
    { headers: { "Content-Encoding": "br" }, body: bytesInPage(bytes) },
    // A small gzip body: about 16 KiB, but 1 byte more than 16 MiB after the tap removes gzip.
    { headers: { "Content-Encoding": "gzip" }, body: bytesInPage(gzipSync(new Uint8Array(gzipLimit + 1))) },
  ]);

  assert.deepEqual(
    sent.map((request) => request.bytes),
    [bytes, bytes, bytes, undefined, undefined, undefined],
  );
  // The cause of each lost body (ticket ER22): gzip that is not correct and another encoding, and then the size.
  const causes = ["encoding", "encoding", "size"] as const;
  for (const [index, request] of sent.slice(3).entries()) {
    const [, lost] = await harness.reader.waitForEnds(request.requestId, 1);
    assert.deepEqual(Object.keys(request).toSorted(), ["kind", "method", "requestId", "time", "url"]);
    assert.deepEqual(lost, { kind: "lost", requestId: request.requestId, time: request.time, body: "request", cause: causes[index] });
  }
  // The test sends the name of the header as the page writes it: CDP gives it so.
  const mixedCase = await harness.probe.waitForEvent("request event of the second POST", ({ method, requestId }) => method === "Network.requestWillBeSent" && requestId === sent[1]?.requestId);
  assert.ok(JsonObject.from(mixedCase.params)?.object("request")?.object("headers")?.has("Content-ENCODING"), "The request event has no header Content-ENCODING");
  assert.deepEqual(harness.errors.map(String), [
    "Error: unexpected end of file",
    "Error: The request body has a content encoding that the tap cannot remove.",
    "RangeError [ERR_BUFFER_TOO_LARGE]: Cannot create a Buffer larger than 16777216 bytes",
  ]);
});

for (const problem of bodyProblems) {
  test(`gives a lost event in the place of each body of a reader that reads bytes, as for text, when the browser ${problem.name}`, async (t) => {
    const { harness, backend } = await openForBytes(t, { timeLimit });
    backend.sendRest();
    for (const method of ["Network.getRequestPostData", ...responseBodyCommands]) problem.make(harness.probe, method);

    const [sent] = await postFromPage(harness, backend, [{ body: bytesInPage(Uint8Array.of(0x0a, 0x01, 0xff)) }]);

    const events = await harness.reader.waitForEnds(sent?.requestId ?? "", 1);
    assert.deepEqual(kinds(events), ["request", "lost", "response", "lost", "finished"]);
    assert.deepEqual(Object.keys(sent ?? {}).toSorted(), ["kind", "method", "requestId", "time", "url"]);
    assert.deepEqual(
      events.flatMap((event) => (event.kind === "lost" ? [[event.body, event.cause]] : [])),
      [
        ["request", problem.cause],
        ["response", problem.cause],
      ],
    );
    assert.deepEqual(harness.errors.map(String), [problem.error("Network.getRequestPostData"), problem.error("Network.getResponseBody")]);
  });
}

// A gap line of a lost body tells the correct cause (ticket ER22). The tap puts the cause of each lost body on the lost
// event, and a reader of the app writes the fixed message of that cause on its not-available gap line. These tests also
// give the events of the tap to the reader of Claude, at the address of the binary backend. That reader reads the
// request body of PerformAction, and both bodies of the stream, as bytes. Only a real timeout names a time. No line of
// the reader has data of the body, also when the error of the browser has it. The tap gives the error of the browser to
// its error callback as it is: the tap does not promise that this error has no data of the body. The console of the app
// must not print the message of an error (ticket ER24).

/** A text in each request body of these tests. No line of the reader has it. */
const bodyText = "Expense note 7c2d9a";
/** An error of the browser that has the text of the body. */
const refusalWithBody = new Error(bodyText);

/**
 * A release for `DebuggerProbe.holdNext()` that rejects with `error`: the
 * probe does not send the command, and the command fails with this error.
 * The probe waits for the release only when the page sends the request.
 */
function refusedWith(error: Error): Promise<void> {
  const refused = Promise.reject(error);
  refused.catch(() => {});
  return refused;
}
const performAction: BinaryPost = { path: `${ClaudeReader.conversationService}/PerformAction`, body: bytesInPage(new TextEncoder().encode(bodyText)) };
/** The stream of a conversation, with the frame that opens it as the request body. The reader reads the conversation ID in it. */
const streamTimeline: BinaryPost = { path: `${ClaudeReader.conversationService}/StreamTimeline`, body: bytesInPage(ClaudeFixtures.body("stream-open.request.frame.json")) };

/** A page whose traffic the reader of Claude also reads, with the lines of that reader. */
interface ClaudePage extends BytesPage {
  readonly sink: RecordingRecordSink;
}

/**
 * Starts a binary backend that sends each answer at once, and opens the start
 * page with the reader of Claude at the address of the backend, as
 * `openIdle()` does.
 */
async function openWithClaude(t: TestContext): Promise<ClaudePage> {
  const backend = await BinaryBackend.start(t);
  backend.sendRest();
  const sink = new RecordingRecordSink();
  const appReader = new ClaudeReader("claude-webapp", new URL(backend.url), sink, new RecordSequence(), new ZlibMessageCompression());
  return { harness: await openIdle(t, { appReader }), backend, sink };
}

/** Sends the POST from the page. Resolves with its events when it has ended. */
async function sendToClaude({ harness, backend }: ClaudePage, post: BinaryPost): Promise<RecordedEvent[]> {
  await sendFromPage(harness, backend, [post]);
  const [sent] = await harness.reader.waitForRequests(post.path ?? BinaryBackend.path, 1);
  return harness.reader.waitForEnds(sent?.requestId ?? "", 1);
}

/** A way in which the tap loses a body of a POST to Claude, and the cause on the lost event. */
interface LostClaudeBody {
  readonly name: string;
  readonly body: "request" | "response";
  readonly cause: LostCause;
  readonly post: BinaryPost;
  /** Makes the browser not give the body, when the body of the POST itself is not the cause. */
  readonly make?: (probe: DebuggerProbe) => void;
  /** The error of the browser that `make` gives, if the test checks it: the tap reports this error as it is. */
  readonly browserError?: Error;
}

const lostClaudeBodies: readonly LostClaudeBody[] = [
  ...bodyProblems.map(({ name, make, cause }): LostClaudeBody => ({ name: `the browser ${name}`, body: "request", cause, post: performAction, make: (probe) => make(probe, "Network.getRequestPostData") })),
  { name: "the browser gives no body", body: "request", cause: "browser", post: performAction, make: (probe) => probe.giveResult("Network.getRequestPostData", {}) },
  {
    name: "the browser refuses it with an error that has the text of the body",
    body: "request",
    cause: "browser",
    post: performAction,
    make: (probe) => probe.holdNext("Network.getRequestPostData", refusedWith(refusalWithBody)),
    browserError: refusalWithBody,
  },
  { name: "it has a content encoding that the tap cannot remove", body: "request", cause: "encoding", post: { ...performAction, headers: { "Content-Encoding": "br" } } },
  {
    name: "it has gzip that is not correct",
    body: "request",
    cause: "encoding",
    post: { ...performAction, headers: { "Content-Encoding": "gzip" }, body: bytesInPage(gzipSync(new TextEncoder().encode(bodyText)).subarray(0, 12)) },
  },
  {
    name: "it is more than 16 MiB with gzip removed",
    body: "request",
    cause: "size",
    post: { ...performAction, headers: { "Content-Encoding": "gzip" }, body: bytesInPage(gzipSync(new Uint8Array(gzipLimit + 1))) },
  },
  ...bodyProblems.map(({ name, make, cause }): LostClaudeBody => ({
    name: `the browser ${name}`,
    body: "response",
    cause,
    post: streamTimeline,
    make: (probe) => {
      for (const method of responseBodyCommands) make(probe, method);
    },
  })),
  {
    name: "the stream does not start in time, and then the browser refuses all of the body",
    body: "response",
    cause: "timeout",
    post: streamTimeline,
    make: (probe) => {
      probe.hold("Network.streamResourceContent", never);
      probe.fail("Network.getResponseBody");
    },
  },
  {
    name: "the browser refuses the stream, and then does not give all of the body in time",
    body: "response",
    cause: "timeout",
    post: streamTimeline,
    make: (probe) => {
      probe.fail("Network.streamResourceContent");
      probe.hold("Network.getResponseBody", never);
    },
  },
];

for (const lost of lostClaudeBodies) {
  test(`A gap line of a lost body tells the correct cause: when ${lost.name}, the ${lost.body} body is lost with the cause ${lost.cause}, and the gap line of the reader has the message of that cause`, async (t) => {
    const page = await openWithClaude(t);
    lost.make?.(page.harness.probe);

    const events = await sendToClaude(page, lost.post);

    assert.deepEqual(
      events.flatMap((event) => (event.kind === "lost" ? [[event.body, event.cause]] : [])),
      [[lost.body, lost.cause]],
    );
    const gaps = page.sink.records.flatMap((record) => (record.type === "gap" ? [[record.reason, record.message]] : []));
    const message = LostBodyMessages[lost.body][lost.cause];
    assert.deepEqual(gaps, [["not-available", message]]);
    assert.equal(/\bseconds?\b/.test(message), lost.cause === "timeout", "Only a timeout names a time");
    assert.doesNotMatch(JSON.stringify(page.sink.records), /7c2d9a/);
    if (lost.browserError !== undefined) assert.deepEqual(page.harness.errors, [lost.browserError]);
  });
}

/** When a stop at a crash comes, while the tap gets the request body of a reader that reads bytes. */
const crashMoments = [
  { name: "while the browser does not give the request body", bodyGiven: false, kinds: [] },
  { name: "while the tap removes gzip from the request body", bodyGiven: true, kinds: ["request", "response"] },
] as const;

for (const moment of crashMoments) {
  test(`does not wait for a body of a reader that reads bytes at a crash ${moment.name}: gives the events of today, ${moment.kinds.join(" and ") || "no event"}, no lost event and no error`, async (t) => {
    // The default time limit, so that a wait for a body shows.
    const page = await openForBytes(t, { timeLimit: NetworkTap.timeLimit });
    const { harness } = page;
    // The response body commands never end. Thus the events do not depend on whether the stop comes while the tap removes gzip, or right after.
    for (const method of responseBodyCommands) harness.probe.hold(method, never);
    const giveBody = Promise.withResolvers<void>();
    const requestId = await postHeldGzip(page, giveBody.promise);
    if (moment.bodyGiven) {
      giveBody.resolve();
      await harness.probe.waitForSettled("Network.getRequestPostData", requestId);
    }

    const waited = await stopNow(harness, "crash");

    const events = harness.reader.eventsOf(requestId);
    assert.deepEqual(kinds(events), moment.kinds);
    assert.equal(isLargeBody(events[0]), moment.bodyGiven, "The request event does not have the body with gzip removed");
    assert.equal(harness.reader.stops[0]?.eventsBefore, harness.reader.events.length, "The reader got an event after the stop");
    assert.deepEqual(harness.errors, []);
    assert.ok(waited < NetworkTap.timeLimit / 2, `The stop waited ${Math.round(waited)} ms for a body`);
  });
}

test("waits at a quit while the tap removes gzip from a request body, and gives the stop after the end of the request", async (t) => {
  const page = await openForBytes(t);
  const { harness } = page;
  const giveBody = Promise.withResolvers<void>();
  const requestId = await postHeldGzip(page, giveBody.promise);

  const stopped = harness.stop(new Date().toISOString(), "quit");
  giveBody.resolve();
  await stopped;

  const events = harness.reader.eventsOf(requestId);
  assert.match(kinds(events).join(), /^request,response,(bytes,)+finished$/);
  assert.ok(isLargeBody(events[0]), "The request event does not have the body with gzip removed");
  assert.deepEqual(Buffer.concat(piecesOf(events)), Buffer.concat(BinaryBackend.answer));
  assert.equal(harness.reader.stops[0]?.eventsBefore, harness.reader.events.length, "The reader got an event after the stop");
  assert.deepEqual(harness.errors, []);
});

test("gives a request body of 0 bytes as no body, also after the tap removes gzip", async (t) => {
  const { harness, backend } = await openForBytes(t);
  backend.sendRest();

  const sent = await postFromPage(harness, backend, [
    { body: "undefined" },
    { body: bytesInPage(new Uint8Array(0)) },
    { headers: { "Content-Encoding": "gzip" }, body: bytesInPage(gzipSync(new Uint8Array(0))) },
  ]);

  for (const request of sent) assert.deepEqual(Object.keys(request).toSorted(), ["kind", "method", "requestId", "time", "url"]);
  // The browser has a body of 0 bytes for the empty body and for the gzip body, so the tap asks for them.
  assert.deepEqual(
    sent.map(({ requestId }) => commandsFor(harness, requestId).includes("Network.getRequestPostData")),
    [false, true, true],
  );
  const events = await Promise.all(sent.map(({ requestId }) => harness.reader.waitForEnds(requestId, 1)));
  assert.deepEqual(
    events.flat().filter((event) => event.kind === "lost"),
    [],
  );
  assert.deepEqual(harness.errors, []);
});

// Each byte of a response body reaches the reader one time (ticket ER18). The tap has one way to give the body of each
// request: the data of the stream, or all of the body from Network.getResponseBody. These tests use a reader that reads
// the bytes of the binary backend, so that they can compare each byte. The probe holds the reply of the browser to the
// stream command after the browser got the command: thus the browser streams the body, but the tap gets the reply late.

/** The time limit of each CDP command in the tests of a late stream reply, in ms: long enough for the steps of the test while the tap waits for a command. */
const lateReplyLimit = 1000;

/** A page whose reader reads the bytes of the binary backend, and whose probe holds the reply of the browser to each stream command. */
interface LateStreamReply extends BytesPage {
  /** Lets the held replies go to the tap. */
  readonly reply: () => void;
}

/** Opens the start page as `openForBytes()` does, with this time limit, and holds the reply of the browser to each stream command until the test lets it go. */
async function openWithLateStreamReply(t: TestContext, limit: number): Promise<LateStreamReply> {
  const page = await openForBytes(t, { timeLimit: limit });
  const replyToStream = Promise.withResolvers<void>();
  page.harness.probe.holdReply("Network.streamResourceContent", replyToStream.promise);
  return { ...page, reply: () => replyToStream.resolve() };
}

/** Sends one POST from the page to the binary backend. Resolves with the ID of the request when the page has the response. */
async function postOneBinary(page: BytesPage): Promise<string> {
  const [sent] = await postFromPage(page.harness, page.backend, [{ body: bytesInPage(Uint8Array.of(0x0a, 0x01, 0xff)) }]);
  assert.ok(sent !== undefined, "The page sent no POST");
  return sent.requestId;
}

/**
 * Lets the binary backend send the rest of the answer in two writes, and
 * waits until the browser has ended the request. The browser must stream the
 * rest: a `Network.dataReceived` event of the request has data. The browser
 * gives data in this event only while it streams the body, so it also
 * streams each later piece. It can give the rest in one event or more.
 */
async function sendStreamedRest({ harness, backend }: BytesPage, requestId: string): Promise<void> {
  backend.sendRestInTwoWrites();
  await harness.probe.waitForEvent(
    "streamed rest of the answer",
    ({ method, params, requestId: id }) => method === "Network.dataReceived" && id === requestId && JsonObject.from(params)?.text("data") !== undefined,
  );
  await harness.probe.waitForEvent("end of the POST", ({ method, requestId: id }) => method === "Network.loadingFinished" && id === requestId);
}

/** Checks that the events of the request have these kinds, and that their bytes are the bytes of the answer, each one time, in order. */
function assertEachByteOnce(events: readonly NetworkEvent[], expected: readonly NetworkEvent["kind"][]): void {
  assert.deepEqual(kinds(events), expected);
  assert.deepEqual(Buffer.concat(piecesOf(events)), Buffer.concat(BinaryBackend.answer));
}

test("Each byte of a response body reaches the reader one time: when the stream command replies after the time limit, and the browser streams the rest after the tap asked for all of the body, the reader gets all of the body, and the tap does not decode or give a streamed piece", async (t) => {
  const page = await openWithLateStreamReply(t, lateReplyLimit);
  const { harness } = page;
  const askForBody = Promise.withResolvers<void>();
  // The browser gets this command when the response is complete. Then it gives all of the body.
  harness.probe.hold("Network.getResponseBody", askForBody.promise);
  const requestId = await postOneBinary(page);

  // After the time limit, the tap asks for all of the body. Then the reply to the stream command comes.
  await Poll.until("command for all of the body", () => (commandsFor(harness, requestId).includes("Network.getResponseBody") ? true : undefined));
  page.reply();
  await harness.probe.waitForSettled("Network.streamResourceContent", requestId);
  // The stream is on, so the browser streams the rest of the answer, and then ends the request.
  await sendStreamedRest(page, requestId);
  askForBody.resolve();

  assertEachByteOnce(await harness.reader.waitForEnds(requestId, 1), ["request", "response", "bytes", "finished"]);
  assert.equal(harness.probe.dataReads(requestId), 0, "The tap read the data of a streamed piece that it drops");
  assert.deepEqual(harness.errors, []);
});

test("Each byte of a response body reaches the reader one time: when the stream command replies late, but in the time limit, the reader gets the data before the stream and then the streamed rest, as today", async (t) => {
  // The default time limit, so that the late reply comes in time.
  const page = await openWithLateStreamReply(t, NetworkTap.timeLimit);
  const { harness } = page;
  const requestId = await postOneBinary(page);

  // While the tap waits for the reply, the browser streams the rest of the answer, and then ends the request.
  await harness.probe.waitForReply("Network.streamResourceContent", requestId);
  await sendStreamedRest(page, requestId);
  page.reply();

  const events = await harness.reader.waitForEnds(requestId, 1);
  const pieces = piecesOf(events);
  assertEachByteOnce(events, ["request", "response", ...pieces.map((): NetworkEvent["kind"] => "bytes"), "finished"]);
  // The reader gets the data before the stream, the first piece of the backend, and then the rest in one streamed piece or more.
  assert.deepEqual(pieces[0], BinaryBackend.answer[0]);
  assert.ok(pieces.length >= 2, "The reader got no streamed piece");
  // The tap reads the data of each streamed piece that it gives. Thus a count of 0 in the other tests is not a fault of the probe.
  assert.ok(harness.probe.dataReads(requestId) > 0, "The probe counted no read of streamed data");
  assert.deepEqual(commandsFor(harness, requestId), ["Network.getRequestPostData", "Network.streamResourceContent"]);
  assert.deepEqual(harness.errors, []);
});

test("Each byte of a response body reaches the reader one time: when the response is already complete, the browser refuses the stream, and the reader gets all of the body", async (t) => {
  const page = await openForBytes(t, { timeLimit: NetworkTap.timeLimit });
  const { harness, backend } = page;
  const askForStream = Promise.withResolvers<void>();
  harness.probe.hold("Network.streamResourceContent", askForStream.promise);
  backend.sendRest();
  const requestId = await postOneBinary(page);

  // The browser gets the stream command after the end of the request.
  await harness.probe.waitForEvent("end of the POST", ({ method, requestId: id }) => method === "Network.loadingFinished" && id === requestId);
  askForStream.resolve();

  assertEachByteOnce(await harness.reader.waitForEnds(requestId, 1), ["request", "response", "bytes", "finished"]);
  assert.deepEqual(commandsFor(harness, requestId), ["Network.getRequestPostData", "Network.streamResourceContent", "Network.getResponseBody"]);
  assert.deepEqual(harness.errors, []);
});

test("Each byte of a response body reaches the reader one time: when the stream command replies after the time limit, and the response is not complete, the browser refuses all of the body, the reader gets a lost event, and the tap does not decode or give a streamed piece", async (t) => {
  const page = await openWithLateStreamReply(t, timeLimit);
  const { harness } = page;
  const requestId = await postOneBinary(page);

  // After the time limit, the tap asks for all of the body. The browser refuses it, because the response is not complete.
  await harness.probe.waitForSettled("Network.getResponseBody", requestId);
  page.reply();
  await harness.probe.waitForSettled("Network.streamResourceContent", requestId);
  await sendStreamedRest(page, requestId);

  const events = await harness.reader.waitForEnds(requestId, 1);
  assert.deepEqual(kinds(events), ["request", "response", "lost", "finished"]);
  const [, response, lost] = events;
  // The stream command did not end in the time limit, so the cause of the lost body is the time limit (ticket ER22).
  assert.deepEqual(lost, { kind: "lost", requestId, time: response?.time, body: "response", cause: "timeout" });
  assert.equal(harness.probe.dataReads(requestId), 0, "The tap read the data of a streamed piece that it drops");
  // The tap reports the error of the browser for all of the body: a refusal, not the time limit. A stream command that failed is not an error.
  assert.equal(harness.errors.length, 1);
  assert.doesNotMatch(String(harness.errors[0]), /did not end/);
});
