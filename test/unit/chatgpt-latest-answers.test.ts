import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// Ticket ER17. A stop request of the page names only the thread of the answer. Thus the reader keeps the latest answer
// of each thread for a stop. A complete or cut-off answer ignores a stop, so the reader forgets it when it ends. An
// answer that ended with no completion keeps only what its user-stopped error line needs, until the stop comes, or until
// a new answer of the thread replaces it. The lines of the log do not change.

const ticket = "A finished ChatGPT answer does not stay in memory";
const { after, answerMessage, appendText, base, conversationEndpoint, encoding, followUp, heartbeat, streamComplete } = ChatGptGapLines;
const { data } = ChatGptStreamEvents;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

/** The number of threads that a test finishes. */
const count = 50;
/** A fake conversation ID for each thread. */
const threads = Array.from({ length: count }, (_, index) => `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`);
/** A fake thread for one more answer. */
const otherThread = "77777777-7777-4777-8777-999999999999";

/** The topic of the hand-off of the answer in the thread. */
const topicOf = (threadId: string) => `conversation-turn-${threadId}`;

/** Sends a prompt in the thread, and the start of its answer, with this text. The request does not end. */
function startAnswer(harness: ChatGptReaderHarness, requestId: string, threadId: string, text = "Answer"): void {
  startTurn(harness, requestId, threadId);
  harness.stream(requestId, [encoding("v1"), answerMessage(text)]);
}

/** Sends a prompt in the thread, and the response with no event yet. The request does not end. */
function startTurn(harness: ChatGptReaderHarness, requestId: string, threadId: string): void {
  harness.feed.request(requestId, "POST", ChatBackend.conversationPath, ChatGptFixtures.changed(followUp, { conversation_id: threadId }));
  harness.feed.response(requestId);
}

/** Sends the end of a complete answer in the conversation stream, and the end of its request. */
function complete(harness: ChatGptReaderHarness, requestId: string): void {
  harness.stream(requestId, [streamComplete]);
  harness.feed.finished(requestId);
}

/** Sends the hand-off of the answer to the topic of its thread. Then the page aborts the request, as it does after [DONE]. */
function handOff(harness: ChatGptReaderHarness, requestId: string, threadId: string): void {
  harness.feed.data(requestId, data({ type: "stream_handoff", options: [{ type: "subscribe_ws_topic", topic_id: topicOf(threadId) }] }));
  harness.feed.failed(requestId, "net::ERR_ABORTED");
}

/** A frame of the topic of the thread, with a stream item that has these events of the answer stream. */
function itemFrame(threadId: string, events: string): string {
  return ChatGptReaderHarness.topicFrame(topicOf(threadId), { type: "stream-item", encoded_item: events, stream_item_id: `item-${threadId}` });
}

/** The lines that stop requests wrote, each with the seq 0, and the time of each stop request. */
interface Stops {
  readonly lines: readonly CaptureRecord[];
  readonly times: readonly string[];
}

/** Sends a stop request for each thread. */
function stopEach(harness: ChatGptReaderHarness, ids: readonly string[]): Stops {
  const written = harness.sink.records.length;
  const times = ids.map((threadId, index) => harness.sendStop(`s${index}`, threadId));
  return { lines: harness.sink.records.slice(written).map((record) => ({ ...record, seq: 0 })), times };
}

/** The user-stopped error line of each stop, in the thread of the stop, with the seq 0. */
function userStopped({ times }: Stops, ids: readonly string[]): object[] {
  return ids.map((threadId, index) => ({ ...base, time: times[index], seq: 0, type: "error", threadId, category: "user-stopped", endpoint: conversationEndpoint }));
}

/** The type of each line, its thread, and, for a response line, its text and `complete`, in the order in which the reader wrote them. */
function summary(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.records.map((record) => {
    const thread = "threadId" in record ? record.threadId : undefined;
    return record.type === "response" ? [record.type, thread, record.text, record.complete] : [record.type, thread];
  });
}

test(`${ticket}: after 50 threads whose answers are complete, in the conversation stream or on the topic of a hand-off, the reader keeps no answer, and a later stop of each thread gives no line, as before`, () => {
  const harness = harnesses.create();
  threads.forEach((threadId, index) => {
    const requestId = `r${index}`;
    startAnswer(harness, requestId, threadId);
    if (index % 2 === 0) {
      complete(harness, requestId);
      return;
    }
    handOff(harness, requestId, threadId);
    harness.receiveFrames([itemFrame(threadId, streamComplete), ChatGptReaderHarness.topicFrame(topicOf(threadId), { type: "done" })]);
  });

  assert.equal(harness.answers.size, 0);
  assert.deepEqual(stopEach(harness, threads).lines, []);
  assert.deepEqual(
    summary(harness),
    threads.flatMap((threadId) => [
      ["prompt", threadId],
      ["response", threadId, "Answer", true],
    ]),
  );
});

test(`${ticket}: after 50 threads whose answers ended with no completion, the reader keeps one item for each thread; the stop of each thread gives its user-stopped error line, as before, and the reader then keeps nothing`, () => {
  const harness = harnesses.create();
  threads.forEach((threadId, index) => {
    startAnswer(harness, `r${index}`, threadId);
    // As ChatGPT's Stop button: the page aborts the answer stream, and then sends the stop request.
    harness.feed.failed(`r${index}`, "net::ERR_ABORTED");
  });
  assert.equal(harness.answers.size, count);
  const ended = summary(harness);

  const stops = stopEach(harness, threads);

  assert.deepEqual(stops.lines, userStopped(stops, threads));
  assert.equal(harness.answers.size, 0);
  // A second stop gives no second line.
  assert.deepEqual(stopEach(harness, threads).lines, []);
  assert.deepEqual(
    ended,
    threads.flatMap((threadId) => [
      ["prompt", threadId],
      ["response", threadId, "Answer", false],
    ]),
  );
});

test(`${ticket}: after 50 threads whose answers on a WebSocket topic are cut off at a reload, the reader keeps no answer, and a later stop of each thread gives no line, as before. The end of a request after its hand-off does not free its answer, so a stop still acts on it`, () => {
  const harness = harnesses.create();
  threads.forEach((threadId, index) => {
    startAnswer(harness, `r${index}`, threadId);
    handOff(harness, `r${index}`, threadId);
    harness.receiveFrames([itemFrame(threadId, appendText(" so far"))]);
  });
  assert.equal(harness.answers.size, count);
  const [first = ""] = threads;
  const stop = stopEach(harness, [first]);
  assert.deepEqual(stop.lines, userStopped(stop, [first]));
  assert.equal(harness.answers.size, count - 1);
  const replaced = harness.feed.documentReplaced();

  // The new page does not subscribe to the topics again. The next event after 60 seconds cuts each answer off.
  harness.feed.waitUntil(after(replaced, 60_001));
  harness.receiveFrames([heartbeat]);

  assert.equal(harness.answers.size, 0);
  assert.deepEqual(stopEach(harness, threads).lines, []);
  assert.deepEqual(summary(harness), [
    ...threads.map((threadId) => ["prompt", threadId]),
    ["error", first],
    ...threads.map((threadId) => ["response", threadId, "Answer so far", false]),
  ]);
});

test(`${ticket}: a stop of the capture cuts off each answer that runs, in the conversation stream or on a topic, and the reader keeps none of them; an answer that ended with no completion before the stop keeps its item, and a later stop gives its user-stopped error line, as before`, () => {
  const harness = harnesses.create();
  startAnswer(harness, "aborted", otherThread);
  harness.feed.failed("aborted", "net::ERR_ABORTED");
  threads.forEach((threadId, index) => {
    startAnswer(harness, `r${index}`, threadId);
    if (index % 2 === 1) handOff(harness, `r${index}`, threadId);
  });
  assert.equal(harness.answers.size, count + 1);

  harness.feed.captureStopped("detach");

  assert.equal(harness.answers.size, 1);
  const responses = harness.sink.records.filter((record) => record.type === "response").map((record) => [record.threadId, record.complete]);
  assert.deepEqual(responses.toSorted(), [[otherThread, false], ...threads.map((threadId) => [threadId, false])].toSorted());
  assert.deepEqual(stopEach(harness, threads).lines, []);
  const stop = stopEach(harness, [otherThread]);
  assert.deepEqual(stop.lines, userStopped(stop, [otherThread]));
  assert.equal(harness.answers.size, 0);
});

test(`${ticket}: with two turns in one thread, a stop acts on the newer turn, and the end of the older turn does not free the newer turn or come back as the latest answer`, () => {
  const [threadId = ""] = threads;

  // The older turn completes while the newer turn runs. The stop acts on the newer turn, which then ends with no
  // content and gets no gap line, because it was stopped. A second stop gives no line.
  const olderCompletes = harnesses.create();
  startAnswer(olderCompletes, "r1", threadId, "One");
  startTurn(olderCompletes, "r2", threadId);
  complete(olderCompletes, "r1");
  assert.equal(olderCompletes.answers.size, 1);
  const stop = stopEach(olderCompletes, [threadId]);
  olderCompletes.feed.finished("r2");
  assert.deepEqual(stopEach(olderCompletes, [threadId]).lines, []);
  assert.deepEqual(stop.lines, userStopped(stop, [threadId]));
  assert.deepEqual(summary(olderCompletes), [
    ["prompt", threadId],
    ["prompt", threadId],
    ["response", threadId, "One", true],
    ["error", threadId],
  ]);
  assert.equal(olderCompletes.answers.size, 0);

  // The older turn ends with no completion, and then a newer turn of the thread completes: a stop gives no line.
  const newerCompletes = harnesses.create();
  startAnswer(newerCompletes, "r1", threadId, "One");
  newerCompletes.feed.failed("r1", "net::ERR_ABORTED");
  startAnswer(newerCompletes, "r2", threadId, "Two");
  complete(newerCompletes, "r2");
  assert.equal(newerCompletes.answers.size, 0);
  assert.deepEqual(stopEach(newerCompletes, [threadId]).lines, []);

  // The newer turn completes first, and then the older turn ends with no completion: a stop gives no line.
  const olderEndsLast = harnesses.create();
  startAnswer(olderEndsLast, "r1", threadId, "One");
  startAnswer(olderEndsLast, "r2", threadId, "Two");
  complete(olderEndsLast, "r2");
  olderEndsLast.feed.failed("r1", "net::ERR_ABORTED");
  assert.equal(olderEndsLast.answers.size, 0);
  assert.deepEqual(stopEach(olderEndsLast, [threadId]).lines, []);
  assert.deepEqual(summary(olderEndsLast), [
    ["prompt", threadId],
    ["prompt", threadId],
    ["response", threadId, "Two", true],
    ["response", threadId, "One", false],
  ]);
});
