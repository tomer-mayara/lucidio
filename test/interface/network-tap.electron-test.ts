import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { NetworkEvent } from "../../src/lucidio-app/capture/network-event.ts";
import { NetworkTapHarness } from "../fixtures/network-tap-harness.ts";
import { RecordingNetworkReader } from "../fixtures/recording-network-reader.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { TestSite } from "../fixtures/test-site/test-site.ts";

const conversation = ChatBackend.conversationPath;
const account = ChatBackend.accountPath;
const answer = "Expenses rose by 4 percent.";

/** The fields that each event kind can have. An event has no other field, thus no header. */
const fieldsOf: Readonly<Record<NetworkEvent["kind"], readonly string[]>> = {
  request: ["kind", "requestId", "time", "method", "url", "body"],
  response: ["kind", "requestId", "time", "status", "contentType"],
  data: ["kind", "requestId", "time", "data"],
  finished: ["kind", "requestId", "time"],
  failed: ["kind", "requestId", "time", "errorText"],
};

test("reads the requests of the first page load, because it attaches before the page loads", async (t) => {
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

test("loads the start page only when the Network domain is on, so that it reads the first requests", async (t) => {
  // The browser enables the domain late: when the site has the first request, or after 500 ms.
  const harness = await NetworkTapHarness.open(t, {
    holdEnable: (site) => Promise.race([site.accountRequested(), delay(500)]),
  });

  const request = await harness.reader.waitForEnd(account);

  assert.equal(request.events[0]?.kind, "request");
  assert.deepEqual(harness.errors, []);
});

test("loads the start page also when the Network domain does not start in time, and reports it", async (t) => {
  const harness = await NetworkTapHarness.open(t, { holdEnable: () => new Promise(() => {}), enableTimeLimit: 200 });

  assert.equal(await harness.runInPage("document.title"), TestSite.startPageTitle);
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
  const sent = harness.site.answer(answer, { rest: sendRest.promise });

  // The first part of the answer is in the browser before the tap asks for the stream.
  const early = await harness.probe.waitForEvent(
    "data of the answer",
    ({ method, requestId }) => method === "Network.dataReceived" && requestId === prompt?.requestId,
  );
  assert.equal(typeof early.params === "object" && early.params !== null && "data" in early.params, false);
  askForStream.resolve();
  await harness.probe.waitForSettled("Network.streamResourceContent");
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
  assert.doesNotMatch(events, new RegExp(`${ChatPage.accessToken}|Bearer|authorization|test-session|no-cache|charset`, "i"));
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
    assert.match(event.time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const time = Date.parse(event.time);
    assert.ok(time >= before && time <= after, `${event.time} is not in the time of the test`);
  }
  const times = request.events.filter((event) => event.kind !== "failed").map((event) => event.time);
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
