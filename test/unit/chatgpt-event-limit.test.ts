import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { EventLimitPieces, type OverLimit } from "../fixtures/event-limit-pieces.ts";

// The ticket "An event with no end and a long WebSocket text frame have a limit of memory" (ER28), for the reader of
// ChatGPT. The parser of the answer stream has the limit of ticket ER25: 4 Mi characters for the lines of one event.
// When an event of an answer goes over the limit, the reader stops reading the response (owner's decision of
// 17 December 2026). The answer is cut off: its response line has the text so far and is not complete, and it gets
// one unreadable-response gap line. All values here are fake.

const {
  answer,
  answerMessage,
  appendText,
  base,
  completeAnswer,
  conversationEndpoint,
  encoding,
  followUp,
  gap,
  handOff,
  handoffFrames,
  newChat,
  newChatPrompt,
  newThread,
  streamComplete,
  streamItem,
  threadId,
} = ChatGptGapLines;
const { limit, tooLarge } = EventLimitPieces;

const title = "An event with no end and a long WebSocket text frame have a limit of memory";
/** The index of the frame of conversation-handoff.frames.json that appends the text "OK" of the answer. */
const okFrame = 12;
/**
 * The frames of the Stop flow after a hand-off: the last stream item has finish_details of the type interrupted, and
 * then only the reply to the unsubscribe command comes, with no done.
 */
const stoppedFrames = ChatGptFixtures.frames("conversation-handoff-stopped.frames.json");
const stoppedTopic = "conversation-turn-33333333-3333-4333-8333-333333333302";
const interruptedFrame = stoppedFrames.findIndex((frame) => frame.includes("interrupted"));

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

/** The count of "x" characters that `appendOfSize()` appends for an event with this count of characters in its lines. */
function appendedCharacters(characters: number): number {
  return characters - EventLimitPieces.lineCharacters(appendText(""));
}

/** The event that appends "x" characters to the text of the answer, with this count of characters in its lines. */
function appendOfSize(characters: number): string {
  return appendText("x".repeat(appendedCharacters(characters)));
}

/** The response line of the answer in the thread `threadId`. */
function response(time: string, seq: number, text: string, complete: boolean): object {
  return { ...base, time, seq, type: "response", threadId, text, complete };
}

/** For each line, its type, or the completion of a response line. */
function typesAndCompletions(harness: ChatGptReaderHarness): unknown[] {
  return harness.sink.records.map((record) => (record.type === "response" ? record.complete : record.type));
}

/** The event of the conversation stream that hands the answer off to this WebSocket topic. */
function handOffTo(topic: string): string {
  return ChatGptStreamEvents.data({ type: "stream_handoff", conversation_id: threadId, options: [{ type: "subscribe_ws_topic", topic_id: topic }] });
}

/** Sends an event of the answer stream of the request `r1` with one character more than the limit, in three pieces (see `EventLimitPieces`). */
function sendOverLimit(harness: ChatGptReaderHarness): OverLimit {
  return EventLimitPieces.sendOverLimit(
    appendOfSize(limit + 1),
    (piece) => harness.feed.data("r1", piece),
    () => harness.sink.records.length,
  );
}

test(`${title}: an event of the answer stream with 4 Mi characters in its lines gives the same lines as with no limit`, () => {
  const harness = harnesses.create();
  const event = appendOfSize(limit);
  assert.equal(EventLimitPieces.lineCharacters(event), limit);

  const [, firstText = ""] = answer(harness, [encoding("v1"), answerMessage("Once"), event, streamComplete]);
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records.slice(1), [response(firstText, 2, `Once${"x".repeat(appendedCharacters(limit))}`, true)]);
});

test(`${title}: an event with one more character stops the reading of the response when its lines pass the limit, before the event ends; the answer gets one unreadable-response gap line and its response line with the text so far, not complete; the reader reads no later event of the response`, () => {
  const harness = harnesses.create();
  const [, firstText = ""] = answer(harness, [encoding("v1"), answerMessage("Once upon")]);

  const { linesAfter, over } = sendOverLimit(harness);
  harness.stream("r1", [appendText(" a time"), streamComplete]);
  harness.feed.finished("r1");

  assert.deepEqual(linesAfter, [1, 3, 3], "the lines come at the character over the limit, and no line comes after it");
  assert.deepEqual(harness.sink.records.slice(1), [
    gap(over, 3, "unreadable-response", tooLarge, conversationEndpoint, { threadId }),
    response(firstText, 2, "Once upon", false),
  ]);
});

test(`${title}: after an answer that went over the limit, the next prompt and its answer get their lines as usual`, () => {
  const harness = harnesses.create();
  answer(harness, [encoding("v1"), answerMessage("Once upon")]);
  sendOverLimit(harness);
  harness.feed.finished("r1");

  harness.sendPrompt("r2", followUp);
  harness.feed.response("r2");
  harness.stream("r2", completeAnswer);
  harness.feed.finished("r2");

  assert.deepEqual(typesAndCompletions(harness), ["prompt", "gap", false, "prompt", true]);
});

test(`${title}: as for a cut-off answer, an answer with no answer message gets only the gap line, and a new conversation whose ID did not come gets the thread new: and the message ID`, () => {
  const harness = harnesses.create();
  const sent = harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");
  harness.stream("r1", [encoding("v1")]);

  const { over } = sendOverLimit(harness);
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records, [
    { ...newChatPrompt, time: sent, seq: 1, threadId: newThread },
    gap(over, 2, "unreadable-response", tooLarge, conversationEndpoint, { threadId: newThread }),
  ]);
});

test(`${title}: after a hand-off, a stream item with an event over the limit stops the reading of the answer in the same way, and the reader reads no later stream item and no done of the topic`, () => {
  const harness = harnesses.create();
  handOff(harness);
  const okTime = harness.receiveFrames(handoffFrames.slice(0, okFrame + 1))[okFrame] ?? "";

  const [over = ""] = harness.receiveFrames([streamItem("item-long", appendOfSize(limit + 1))]);
  harness.receiveFrames(handoffFrames.slice(okFrame + 1));

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "gap", "response"]);
  assert.deepEqual(harness.sink.records.slice(2), [gap(over, 4, "unreadable-response", tooLarge, conversationEndpoint, { threadId }), response(okTime, 3, "OK", false)]);
});

test(`${title}: in the Stop flow of conversation-handoff-stopped.frames.json, with no done, a stream item over the limit frees the topic of the answer and its wait; an event over the limit in the conversation stream after the hand-off does the same`, () => {
  const onTopic = harnesses.create();
  onTopic.sendHandoff("r1", "conversation-handoff-stopped.response.sse");
  onTopic.receiveFrames(stoppedFrames.slice(0, interruptedFrame));
  assert.equal(onTopic.topics.size, 1);

  onTopic.receiveFrames([ChatGptReaderHarness.topicFrame(stoppedTopic, { type: "stream-item", encoded_item: appendOfSize(limit + 1), stream_item_id: "item-long" })]);
  assert.equal(onTopic.topics.size, 0);
  // The interrupted item and the reply to the unsubscribe command come, and no done.
  onTopic.receiveFrames(stoppedFrames.slice(interruptedFrame));

  assert.equal(onTopic.topics.size, 0);
  assert.equal(onTopic.answers.size, 0);
  assert.deepEqual(typesAndCompletions(onTopic).slice(-2), ["gap", false]);

  // The page aborts the request after the hand-off, so no stream item comes on the topic.
  const inStream = harnesses.create();
  answer(inStream, [encoding("v1"), answerMessage("Once upon"), handOffTo(stoppedTopic)]);
  sendOverLimit(inStream);
  inStream.feed.failed("r1", "net::ERR_ABORTED");

  assert.equal(inStream.topics.size, 0);
  assert.deepEqual(typesAndCompletions(inStream), ["prompt", "gap", false]);
});

test(`${title}: after 5 turns of one thread, each on its own WebSocket topic, that the employee stopped after a stream item over the limit, with no done, the reader keeps no topic and no answer`, () => {
  const harness = harnesses.create();
  for (let turn = 0; turn < 5; turn += 1) {
    const requestId = `r${turn}`;
    const topic = `conversation-turn-33333333-3333-4333-8333-00000000000${turn}`;
    harness.sendPrompt(requestId, followUp);
    harness.feed.response(requestId);
    harness.stream(requestId, [encoding("v1"), answerMessage("Once upon"), handOffTo(topic)]);
    harness.feed.failed(requestId, "net::ERR_ABORTED");
    harness.receiveFrames([
      ChatGptReaderHarness.topicFrame(topic, { type: "stream-item", encoded_item: appendOfSize(limit + 1), stream_item_id: "item-long" }),
      (stoppedFrames[interruptedFrame] ?? "").replaceAll(stoppedTopic, topic),
    ]);
  }

  assert.equal(harness.topics.size, 0);
  assert.equal(harness.answers.size, 0);
  assert.deepEqual(typesAndCompletions(harness), Array.from({ length: 5 }, () => ["prompt", "gap", false]).flat());
});

test(`${title}: an event over the limit after the end of the answer stops the reading of the response, and gives no line`, () => {
  const harness = harnesses.create();
  answer(harness, [encoding("v1"), answerMessage("Once upon"), streamComplete]);

  sendOverLimit(harness);
  harness.feed.finished("r1");

  assert.deepEqual(typesAndCompletions(harness), ["prompt", true]);
});
