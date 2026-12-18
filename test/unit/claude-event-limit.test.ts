import assert from "node:assert/strict";
import { test } from "node:test";
import type { MessageTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";
import { EventLimitPieces, type OverLimit } from "../fixtures/event-limit-pieces.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import type { NetworkEventFeed } from "../fixtures/network-event-feed.ts";

// The ticket "An event with no end and a long WebSocket text frame have a limit of memory" (ER28), for the reader of
// Claude. The parser of the answer stream has the limit of ticket ER25: 4 Mi characters for the lines of one event.
// When an event of the stream goes over the limit, the reader stops reading the stream (owner's decision of
// 17 December 2026). The open answer of the conversation ends as at the end of its stream: its response line has the
// text so far and is not complete. Then one unreadable-response gap line comes. The stream stays open, so the next
// answers of the conversation can come in it, but it is no longer a readable stream of the conversation. When no
// readable stream of the conversation is left, each later prompt of the conversation gets its own gap line, until a new
// stream request of the conversation (owner's decision of 17 December 2026, as for the lost stream of ticket T19). The
// README of the fixtures of Claude gives the paths and the samples. All values here are fake.

const { limit, tooLarge } = EventLimitPieces;
const title = "An event with no end and a long WebSocket text frame have a limit of memory";
const actionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
const streamPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/StreamTimeline";
const streamEndpoint = `POST ${ClaudeReaderHarness.product.origin}${streamPath}`;
/** The conversation of the first prompt, and its answer in answer-complete. */
const conversation1 = "00000000-0000-4000-8000-0000000c0001";
const answerTrees = ClaudeFixtures.eventTrees("answer-complete.response.events.json");
const answerEvents = ClaudeFixtures.eventsOf(answerTrees);
/** The index of the first event of the answer message, of its first text ("Hello!"), of the next part of its text, and of the event that ends it. */
const answerMessageEvent = 14;
const firstTextEvent = 15;
const partEvent = 16;
const endEvent = 20;
/** The event that ends the answer, with no block in `1.1.5`: the block of the end event has all the text of the answer. */
const endWithNoBlock = ((): string => {
  const tree = structuredClone(answerTrees[endEvent]) as unknown as { message: { 1: { 1: Record<string, unknown> } } };
  delete tree.message[1][1]["5"];
  return ClaudeFixtures.eventsOf([tree as unknown as MessageTree])[0] ?? "";
})();
/** The answer of prompt-after-model-change, and the index of its first text ("Guten Tag!"). */
const answerAfterModelChange = ClaudeFixtures.events("answer-after-model-change.response.events.json");
const firstTextAfterModelChange = 10;
const fields = { formatVersion: 2, product: "claude-webapp", source: "browser", user: "unknown" } as const;
/** The message of the gap line of a prompt after an event over the limit stopped the stream of its conversation. */
const stoppedStream = "An earlier event of the answer stream was larger than 4 MiB. The app cannot read this answer.";
const encoder = new TextEncoder();

/** The page sends the action with this body, and Claude answers it. Gives the time of the request. */
function sendBody(feed: NetworkEventFeed, requestId: string, body: Uint8Array): string {
  const time = feed.requestBytes(requestId, "POST", actionPath, body);
  feed.response(requestId, 200, "application/proto");
  feed.finished(requestId);
  return time;
}

/** The page sends the action of the sample with this name, and Claude answers it. Gives the time of the request. */
function sendAction(feed: NetworkEventFeed, requestId: string, name: string): string {
  return sendBody(feed, requestId, ClaudeFixtures.body(name));
}

/** A prompt of the conversation of prompt-next, with the IDs of its prompt message and answer message that end in `number`, and this text. */
function promptOfConversation1(number: string, text: string): Uint8Array {
  const tree = structuredClone(ClaudeFixtures.tree("prompt-next.request.message.json")) as unknown as Record<string, Record<string, unknown>>;
  Object.assign(tree["2"] ?? {}, { 1: `00000000-0000-4000-8000-0000000a${number}`, 2: `00000000-0000-4000-8000-0000000b${number}`, 3: text });
  return MessageTreeBytes.message(tree as unknown as MessageTree);
}

/** The page opens a stream with the frame of this sample, and the event stream starts. */
function openStream(feed: NetworkEventFeed, requestId: string, frame = "stream-open.request.frame.json"): void {
  feed.requestBytes(requestId, "POST", streamPath, ClaudeFixtures.body(frame));
  feed.response(requestId, 200, "text/event-stream");
}

/** Claude sends these events in the stream, one piece for each event. Gives the time of each event. */
function send(feed: NetworkEventFeed, requestId: string, events: readonly string[]): string[] {
  return events.map((event) => feed.bytes(requestId, encoder.encode(event)));
}

/**
 * An event that adds "x" characters to the text of the answer in answer-complete, as its part event does. A comment
 * line before the data line makes the count of the characters of the lines of the event exactly `characters`: the
 * data line is base64, so its length is a multiple of 4. Gives the event and the text that it adds.
 */
function partOfSize(characters: number): { readonly event: string; readonly text: string } {
  const text = "x".repeat(Math.floor(((characters - 256) * 3) / 4));
  const tree = structuredClone(answerTrees[partEvent]) as unknown as { 1: { 2: Record<string, unknown> } };
  tree[1][2][2] = text;
  const [data = ""] = ClaudeFixtures.eventsOf([tree as unknown as MessageTree]);
  const comment = characters - EventLimitPieces.lineCharacters(data);
  if (comment < 1) throw new Error("The data line is too long for the event.");
  return { event: `:${"c".repeat(comment - 1)}\n${data}`, text };
}

/** Claude sends an event with one character more than the limit in the stream `s1`, in three pieces (see `EventLimitPieces`). */
function sendOverLimit(harness: ClaudeReaderHarness): OverLimit {
  return EventLimitPieces.sendOverLimit(
    partOfSize(limit + 1).event,
    (piece) => harness.feed.bytes("s1", encoder.encode(piece)),
    () => harness.sink.records.length,
  );
}

/** The page sends the first prompt, and opens the stream `s1`. Claude sends the events of answer-complete up to the event at `end`. Gives the time of each event. */
function startAnswer(harness: ClaudeReaderHarness, end: number): string[] {
  sendAction(harness.feed, "p1", "prompt-new-conversation.request.message.json");
  openStream(harness.feed, "s1");
  return send(harness.feed, "s1", answerEvents.slice(0, end));
}

function responseLine(time: string, seq: number, text: string, complete: boolean): object {
  return { ...fields, time, seq, type: "response", threadId: conversation1, text, complete };
}

function tooLargeGap(time: string, seq: number, message = tooLarge): object {
  return { ...fields, time, seq, type: "gap", reason: "unreadable-response", message, threadId: conversation1, endpoint: streamEndpoint };
}

/** For each line, its type, or the completion of a response line. */
function typesAndCompletions(harness: ClaudeReaderHarness): unknown[] {
  return harness.sink.records.map((record) => (record.type === "response" ? record.complete : record.type));
}

test(`${title}: an event of the answer stream of Claude with 4 Mi characters in its lines gives the same lines as with no limit`, () => {
  const harness = new ClaudeReaderHarness();
  const { event, text } = partOfSize(limit);
  assert.equal(EventLimitPieces.lineCharacters(event), limit);

  const firstText = startAnswer(harness, firstTextEvent + 1)[firstTextEvent] ?? "";
  send(harness.feed, "s1", [event, endWithNoBlock]);

  assert.deepEqual(harness.sink.records.slice(1), [responseLine(firstText, 2, `Hello!${text}`, true)]);
});

test(`${title}: an event of the answer stream of Claude with one more character stops the reading of the stream when its lines pass the limit, before the event ends; the open answer gets its response line with the text so far, not complete, and then one unreadable-response gap line; the reader reads no later event of the stream`, () => {
  const harness = new ClaudeReaderHarness();
  const firstText = startAnswer(harness, firstTextEvent + 1)[firstTextEvent] ?? "";

  const { linesAfter, over } = sendOverLimit(harness);
  send(harness.feed, "s1", answerEvents.slice(partEvent));
  harness.feed.finished("s1");

  assert.deepEqual(linesAfter, [1, 3, 3], "the lines come at the character over the limit, and no line comes after it");
  assert.deepEqual(harness.sink.records.slice(1), [responseLine(firstText, 2, "Hello!", false), tooLargeGap(over, 3)]);
});

test(`${title}: after an answer of Claude that went over the limit, a new stream request of the conversation, and then the next prompt and its answer get their lines as usual`, () => {
  const harness = new ClaudeReaderHarness();
  startAnswer(harness, firstTextEvent + 1);
  sendOverLimit(harness);
  harness.feed.finished("s1");

  openStream(harness.feed, "s2", "stream-resume.request.frame.json");
  sendAction(harness.feed, "p2", "prompt-after-model-change.request.message.json");
  send(harness.feed, "s2", answerAfterModelChange);

  assert.deepEqual(typesAndCompletions(harness), ["prompt", false, "gap", "prompt", true]);
});

test(`${title}: when an older stream of a Claude conversation goes over the limit while a newer stream of the conversation is open, the newer stream stays readable: the next prompt and its complete answer in the newer stream get their lines as usual, with no gap line of a stopped stream, also when the older stream closes first`, () => {
  for (const older of ["closes", "stays open"] as const) {
    const harness = new ClaudeReaderHarness();
    startAnswer(harness, firstTextEvent + 1);
    openStream(harness.feed, "s2", "stream-resume.request.frame.json");
    sendOverLimit(harness);
    if (older === "closes") harness.feed.finished("s1");

    sendAction(harness.feed, "p2", "prompt-after-model-change.request.message.json");
    send(harness.feed, "s2", answerAfterModelChange);

    assert.deepEqual(typesAndCompletions(harness), ["prompt", false, "gap", "prompt", true], older);
  }
});

test(`${title}: when the last readable stream of a Claude conversation closes while a stream that went over the limit is still open, the answer that started in it ends at once with its response line, not complete; a later prompt then gets the gap line of the stopped stream, and the later end of the stopped stream writes nothing more`, () => {
  const harness = new ClaudeReaderHarness();
  startAnswer(harness, firstTextEvent + 1);
  sendOverLimit(harness);
  // The page keeps the stopped stream s1 open, and opens a replacement stream.
  openStream(harness.feed, "s2", "stream-resume.request.frame.json");
  sendAction(harness.feed, "p2", "prompt-after-model-change.request.message.json");
  const firstText = send(harness.feed, "s2", answerAfterModelChange.slice(0, firstTextAfterModelChange + 1))[firstTextAfterModelChange] ?? "";

  // The replacement closes with no completion event.
  harness.feed.finished("s2");

  assert.deepEqual(typesAndCompletions(harness), ["prompt", false, "gap", "prompt", false]);
  assert.deepEqual(harness.sink.records[4], responseLine(firstText, 5, "Guten Tag!", false));

  // Only the stopped stream is open, so the answer of a later prompt can come only in it.
  const third = sendBody(harness.feed, "p3", promptOfConversation1("0003", "Third"));
  harness.feed.finished("s1");

  assert.deepEqual(typesAndCompletions(harness), ["prompt", false, "gap", "prompt", false, "prompt", "gap"]);
  assert.deepEqual(harness.sink.records[6], tooLargeGap(third, 7, stoppedStream));
});

test(`${title}: an event over the limit before the first event of the answer message of Claude ends the answer with only the gap line, so the next prompt gives no second gap line; a stream with no open answer also gives the gap line`, () => {
  const notStarted = new ClaudeReaderHarness();
  // The events before the answer message: the conversation, and the prompt in the stream.
  startAnswer(notStarted, answerMessageEvent);
  const { over } = sendOverLimit(notStarted);
  // A new stream request, so that the next prompt gets no gap line of the stopped stream.
  openStream(notStarted.feed, "s2", "stream-resume.request.frame.json");
  sendAction(notStarted.feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(notStarted.sink.types(), ["prompt", "gap", "prompt"]);
  assert.deepEqual(notStarted.sink.records[1], tooLargeGap(over, 2));

  const noAnswer = new ClaudeReaderHarness();
  openStream(noAnswer.feed, "s1");
  const { over: overWithNoAnswer } = sendOverLimit(noAnswer);
  noAnswer.feed.finished("s1");

  assert.deepEqual(noAnswer.sink.records, [tooLargeGap(overWithNoAnswer, 1)]);
});

test(`${title}: after an event over the limit stops a stream of Claude, each later prompt of the conversation gets its prompt line and then its own unreadable-response gap line, until a new stream request of the conversation; the answer after that request gets its lines as usual, and the seq values stay in order`, () => {
  const harness = new ClaudeReaderHarness();
  startAnswer(harness, firstTextEvent + 1);
  sendOverLimit(harness);

  // The page keeps the stream, and the next answers come in it, but the reader reads no more event of it.
  const second = sendAction(harness.feed, "p2", "prompt-next.request.message.json");
  send(harness.feed, "s1", answerEvents);
  const third = sendBody(harness.feed, "p3", promptOfConversation1("0003", "Third"));
  send(harness.feed, "s1", answerEvents);
  // The page opens a new stream of the conversation.
  openStream(harness.feed, "s2", "stream-resume.request.frame.json");
  sendAction(harness.feed, "p4", "prompt-after-model-change.request.message.json");
  send(harness.feed, "s2", ClaudeFixtures.events("answer-after-model-change.response.events.json"));

  assert.deepEqual(typesAndCompletions(harness), ["prompt", false, "gap", "prompt", "gap", "prompt", "gap", "prompt", true]);
  assert.deepEqual(harness.sink.records[4], tooLargeGap(second, 5, stoppedStream));
  assert.deepEqual(harness.sink.records[6], tooLargeGap(third, 7, stoppedStream));
  assert.deepEqual(
    harness.sink.records.map((record) => record.seq),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
});

test(`${title}: when the capture stops while a stream of Claude that went over the limit is open, the newer cause gives the text: the next prompt gets the not-available gap line of a lost stream (ticket T19)`, () => {
  const harness = new ClaudeReaderHarness();
  startAnswer(harness, firstTextEvent + 1);
  sendOverLimit(harness);
  harness.feed.captureStopped("detach");

  const second = sendAction(harness.feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(harness.sink.types(), ["prompt", "response", "gap", "gap", "prompt", "gap"]);
  assert.deepEqual(harness.sink.records[5], {
    ...fields,
    time: second,
    seq: 6,
    type: "gap",
    reason: "not-available",
    message: "The answer stream of the conversation was open when the app stopped reading. The app cannot read this answer.",
    threadId: conversation1,
    endpoint: streamEndpoint,
  });
});

test("A stream of Claude that lists the messages of a conversation gives no gap line: a frame of more than 4 MiB in a response of the type application/connect+proto is an event over the limit of ticket ER28: the open answer gets its response line, not complete, then one unreadable-response gap line, and the next prompt in that stream gets the gap line of the stopped stream", () => {
  const harness = new ClaudeReaderHarness();
  sendAction(harness.feed, "p1", "prompt-new-conversation.request.message.json");
  harness.feed.requestBytes("s1", "POST", streamPath, ClaudeFixtures.body("stream-open.request.frame.json"));
  harness.feed.response("s1", 200, "application/connect+proto");
  const answerFrames = ClaudeFixtures.framesOf(answerTrees);
  const firstText = answerFrames.slice(0, firstTextEvent + 1).map((frame) => harness.feed.bytes("s1", frame))[firstTextEvent] ?? "";

  // The flag 0, and a length of 4 MiB and one byte. The reader reads no later frame of the stream.
  const over = harness.feed.bytes("s1", new Uint8Array([0, 0x00, 0x40, 0x00, 0x01]));
  for (const frame of answerFrames.slice(partEvent)) harness.feed.bytes("s1", frame);
  const second = sendAction(harness.feed, "p2", "prompt-next.request.message.json");

  assert.deepEqual(harness.sink.records.slice(1), [
    responseLine(firstText, 2, "Hello!", false),
    tooLargeGap(over, 3),
    harness.sink.records[3],
    tooLargeGap(second, 5, stoppedStream),
  ]);
  assert.deepEqual(harness.sink.types(), ["prompt", "response", "gap", "prompt", "gap"]);
});
