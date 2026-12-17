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
const { after, answerMessage, appendText, base, changedRequest, conversationEndpoint, encoding, followUp, heartbeat, newChat, streamComplete } = ChatGptGapLines;
const { data, delta } = ChatGptStreamEvents;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

/** The number of threads that a test finishes. */
const count = 50;
/** A fake conversation ID for each thread. */
const threads = Array.from({ length: count }, (_, index) => `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`);
/** A fake thread for one more answer. */
const otherThread = "77777777-7777-4777-8777-999999999999";

/** The topic of the hand-off of the answer of a turn in the thread. */
const topicOf = (threadId: string, turn = 0) => `conversation-turn-${threadId}-${turn}`;

/**
 * The last stream item of an answer that the employee stopped, as in
 * conversation-handoff-stopped.frames.json: finish_details of the type
 * interrupted, and no message_stream_complete.
 */
const interrupted = delta({
  p: "",
  o: "patch",
  v: [
    { p: "/message/status", o: "replace", v: "finished_successfully" },
    { p: "/message/metadata", o: "append", v: { finish_details: { type: "interrupted", reason: "client_stopped" }, is_complete: true } },
  ],
});

/** The event that adds an answer message with this text, with no conversation ID. */
const answerWithNoThread = (text: string) =>
  delta({ p: "", o: "add", v: { message: { author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [text] } } } });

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

/** Sends the hand-off of the answer to the topic. Then the page aborts the request, as it does after [DONE]. */
function handOff(harness: ChatGptReaderHarness, requestId: string, topic: string): void {
  harness.feed.data(requestId, data({ type: "stream_handoff", options: [{ type: "subscribe_ws_topic", topic_id: topic }] }));
  harness.feed.failed(requestId, "net::ERR_ABORTED");
}

/** A frame of the topic, with a stream item that has this ID and these events of the answer stream. */
function itemFrame(topic: string, events: string, id = "item-1"): string {
  return ChatGptReaderHarness.topicFrame(topic, { type: "stream-item", encoded_item: events, stream_item_id: id });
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

/** Checks that the reader keeps no answer and no topic, and that a later stop of each thread gives no line. */
function keepsNothing(harness: ChatGptReaderHarness): void {
  assert.equal(harness.answers.size, 0);
  assert.equal(harness.topics.size, 0);
  assert.deepEqual(stopEach(harness, threads).lines, []);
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
    handOff(harness, requestId, topicOf(threadId));
    harness.receiveFrames([itemFrame(topicOf(threadId), streamComplete), ChatGptReaderHarness.topicFrame(topicOf(threadId), { type: "done" })]);
  });

  keepsNothing(harness);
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
    handOff(harness, `r${index}`, topicOf(threadId));
    harness.receiveFrames([itemFrame(topicOf(threadId), appendText(" so far"))]);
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

  keepsNothing(harness);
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
    if (index % 2 === 1) handOff(harness, `r${index}`, topicOf(threadId));
  });
  assert.equal(harness.answers.size, count + 1);

  harness.feed.captureStopped("detach");

  assert.equal(harness.answers.size, 1);
  assert.equal(harness.topics.size, 0);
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

test(`${ticket}: in the Stop flow of conversation-handoff-stopped.frames.json, with no done and no reload, the last stream item frees the topic of the answer. The answer gives its partial response line and one user-stopped error line, as before, with the stop request before or after that item`, () => {
  const thread = "11111111-1111-4111-8111-111111111112";
  const frames = ChatGptFixtures.frames("conversation-handoff-stopped.frames.json");
  // The last stream item has finish_details of the type interrupted. Only the reply to the unsubscribe command comes after it.
  const last = frames.findIndex((frame) => frame.includes("interrupted"));
  assert.ok(last > 0, "The fixture has no interrupted item");
  for (const stop of ["before", "after"] as const) {
    const harness = harnesses.create();
    harness.sendHandoff("r1", "conversation-handoff-stopped.response.sse");
    harness.receiveFrames(frames.slice(0, last));
    if (stop === "before") harness.sendStop("s1", thread);
    assert.equal(harness.topics.size, 1, stop);

    harness.receiveFrames(frames.slice(last));
    if (stop === "after") harness.sendStop("s1", thread);

    assert.equal(harness.topics.size, 0, stop);
    assert.equal(harness.answers.size, 0, stop);
    const types = harness.sink.types();
    assert.deepEqual(types.slice(-2), stop === "before" ? ["error", "response"] : ["response", "error"], stop);
    assert.equal(types.filter((type) => type === "response").length, 1, stop);
    assert.deepEqual(
      harness.sink.records.filter((record) => record.type === "error").map((record) => record.type === "error" && record.category),
      ["user-stopped"],
      stop,
    );
  }
});

test(`${ticket}: after 50 turns of one thread, each on its own WebSocket topic, that the employee stopped, with no done and no reload, the reader keeps no topic and no answer. Each turn gives its partial response line and one user-stopped error line, as before, with the stop request before or after the last stream item`, () => {
  const [threadId = ""] = threads;
  for (const stop of ["before", "after"] as const) {
    const harness = harnesses.create();
    const times: string[] = [];
    for (let turn = 0; turn < count; turn += 1) {
      const topic = topicOf(threadId, turn);
      startAnswer(harness, `r${turn}`, threadId);
      handOff(harness, `r${turn}`, topic);
      harness.receiveFrames([itemFrame(topic, appendText(" so far"), "text")]);
      if (stop === "before") times.push(harness.sendStop(`s${turn}`, threadId));
      harness.receiveFrames([itemFrame(topic, interrupted, "last")]);
      if (stop === "after") times.push(harness.sendStop(`s${turn}`, threadId));
    }

    assert.equal(harness.topics.size, 0, stop);
    assert.equal(harness.answers.size, 0, stop);
    const prompt = ["prompt", threadId];
    const response = ["response", threadId, "Answer so far", false];
    const error = ["error", threadId];
    const turnLines = stop === "before" ? [prompt, error, response] : [prompt, response, error];
    assert.deepEqual(summary(harness), Array.from({ length: count }, () => turnLines).flat(), stop);
    const errors = harness.sink.records.filter((record) => record.type === "error").map((record) => ({ ...record, seq: 0 }));
    assert.deepEqual(errors, userStopped({ lines: [], times }, Array<string>(count).fill(threadId)), stop);
  }
});

test(`${ticket}: after 50 new chats whose requests fail before the conversation ID comes, the reader keeps no answer, also after a stop of the capture. Their lines keep the thread new: and the message ID, as before`, () => {
  const harness = harnesses.create();
  const messageIds = Array.from({ length: count }, (_, index) => `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`);
  messageIds.forEach((id, index) => {
    harness.feed.request(`r${index}`, "POST", ChatBackend.conversationPath, changedRequest(newChat, { message: { id } }));
    harness.feed.response(`r${index}`, 500, "application/json");
  });
  assert.equal(harness.answers.size, 0);

  harness.feed.captureStopped("detach");

  assert.equal(harness.answers.size, 0);
  assert.deepEqual(summary(harness), [...messageIds.flatMap((id) => [["prompt", `new:${id}`], ["error", `new:${id}`]]), ["gap", undefined]]);
});

test(`${ticket}: a new chat whose answer completes before its conversation ID comes, in a later title_generation event, keeps no answer after its request ends, and a stop of the thread gives no line, as before. An answer that ended with no completion before the ID came keeps its item, and a stop gives its user-stopped error line, as before`, () => {
  const titled = data({ type: "title_generation", title: "Fake title", conversation_id: otherThread });

  const completes = harnesses.create();
  completes.sendPrompt("r1", newChat);
  completes.feed.response("r1");
  completes.stream("r1", [encoding("v1"), answerWithNoThread("Answer"), data({ type: "message_stream_complete" }), titled]);
  completes.feed.finished("r1");
  // The size comes before the stop: a false item would give a user-stopped error line.
  assert.deepEqual([completes.answers.size, stopEach(completes, [otherThread]).lines], [0, []]);
  assert.deepEqual(summary(completes), [
    ["prompt", otherThread],
    ["response", otherThread, "Answer", true],
  ]);

  const stopped = harnesses.create();
  stopped.sendPrompt("r1", newChat);
  stopped.feed.response("r1");
  stopped.stream("r1", [encoding("v1"), answerWithNoThread("Answer"), interrupted, titled]);
  stopped.feed.finished("r1");
  assert.equal(stopped.answers.size, 1);
  const stop = stopEach(stopped, [otherThread]);
  assert.deepEqual(stop.lines, userStopped(stop, [otherThread]));
  assert.equal(stopped.answers.size, 0);
  assert.deepEqual(summary(stopped), [
    ["prompt", otherThread],
    ["response", otherThread, "Answer", false],
    ["error", otherThread],
  ]);
});
