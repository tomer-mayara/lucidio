import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import type { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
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

test(`${title}: an event over the limit after the end of the answer stops the reading of the response, and gives no line`, () => {
  const harness = harnesses.create();
  answer(harness, [encoding("v1"), answerMessage("Once upon"), streamComplete]);

  sendOverLimit(harness);
  harness.feed.finished("r1");

  assert.deepEqual(typesAndCompletions(harness), ["prompt", true]);
});
