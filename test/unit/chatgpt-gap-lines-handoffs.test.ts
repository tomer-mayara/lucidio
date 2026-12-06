import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";

// The unreadable-response gap lines of the reader for answers after a hand-off (plan, rule 13): a stream item that it
// cannot read, a hand-off with no topic, and a topic that does not come in 60 seconds.

const {
  after,
  answer,
  answerMessage,
  appendText,
  base,
  conversationEndpoint,
  encoding,
  followUp,
  gap,
  handOff,
  handoffEvents,
  handoffFrames,
  handoffIndex,
  heartbeat,
  messages,
  newChat,
  newThread,
  streamItem,
  threadId,
  topicDone,
  unknownPath,
  unreadableResponses,
} = ChatGptGapLines;
const { handoffTopic } = ChatGptReaderHarness;
const { data } = ChatGptStreamEvents;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

test("a stream item with a delta encoding other than v1 after a hand-off gives the gap line at the time of its frame, and no other line of the answer", () => {
  const harness = harnesses.create();
  handOff(harness);
  const changed = streamItem("item-encoding-v2", encoding("v2"));

  const [received] = harness.receiveFrames([changed, ...handoffFrames]);

  assert.deepEqual(harness.sink.types(), ["prompt", "gap"]);
  assert.deepEqual(harness.sink.records[1], gap(received, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId }));
});

test("a stream item of the topic with another event whose data is a JSON text, for example a keep-alive, is not a gap: the reader still reads the answer", () => {
  const harness = harnesses.create();
  handOff(harness);
  const [subscribeReply = "", ...others] = handoffFrames;
  const items = [streamItem("item-ping", 'event: ping\ndata: "ping"\n\n'), streamItem("item-text", 'data: "v2"\n\n')];

  harness.receiveFrames([subscribeReply, ...items, ...others]);

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
  const response = harness.sink.records[2];
  assert.deepEqual(response?.type === "response" && [response.text, response.complete], ["OK", true]);
});

test("a stream_handoff with no subscribe_ws_topic option, or with no topic_id in it, gives an unreadable-response gap line at the time of the hand-off", () => {
  const handoffs = [
    { type: "stream_handoff", conversation_id: threadId, options: [{ type: "resume_sse_endpoint", topic_id: handoffTopic }] },
    { type: "stream_handoff", conversation_id: threadId, options: [{ type: "subscribe_ws_topic" }, { type: "resume_sse_endpoint", topic_id: handoffTopic }] },
    { type: "stream_handoff", conversation_id: threadId },
  ];
  for (const handoff of handoffs) {
    const harness = harnesses.create();
    const handedOff = handOff(harness, handoffEvents.with(handoffIndex, data(handoff)));

    // The page can get the answer on the topic, but the reader does not know the topic.
    harness.receiveFrames(handoffFrames);

    assert.deepEqual(harness.sink.types(), ["prompt", "gap"], JSON.stringify(handoff));
    assert.deepEqual(harness.sink.records[1], gap(handedOff, 2, "unreadable-response", messages.noTopic, conversationEndpoint, { threadId }));
  }
});

test("with no stream item and no done on the topic of a hand-off in 60 seconds, the first event after that gives an unreadable-response gap line with the time of the hand-off and the next seq, and the reader still reads the topic when it comes", () => {
  const harness = harnesses.create();
  const handedOff = handOff(harness);
  // A heartbeat is not a stream item, and an event at the limit is not after it. A next prompt takes seq 2.
  harness.feed.waitUntil(after(handedOff, 30_000));
  harness.receiveFrames([heartbeat]);
  harness.sendPrompt("r2", followUp);
  harness.feed.waitUntil(after(handedOff, 60_000));
  harness.feed.request("x1", "POST", unknownPath);
  assert.deepEqual(harness.sink.types(), ["prompt", "prompt"]);

  harness.feed.waitUntil(after(handedOff, 60_001));
  harness.feed.response("x1", 204, "");

  assert.deepEqual(harness.sink.records.slice(2), [gap(handedOff, 3, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId })]);
  // As the log structure says: if the answer comes later, the log also has its response line.
  harness.receiveFrames(handoffFrames);
  assert.deepEqual(harness.sink.types(), ["prompt", "prompt", "gap", "thinking", "response"]);
  const response = harness.sink.records[4];
  assert.deepEqual(response?.type === "response" && [response.seq, response.text, response.complete], [5, "OK", true]);
});

test("a stream item in 60 seconds after the hand-off gives no gap line, also when the rest of the topic comes later", () => {
  const harness = harnesses.create();
  const handedOff = handOff(harness);
  const [subscribeReply = "", ...others] = handoffFrames;
  harness.feed.waitUntil(after(handedOff, 59_990));
  harness.receiveFrames([subscribeReply]);

  harness.feed.waitUntil(after(handedOff, 600_000));
  harness.receiveFrames(others);

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
});

test("a stream item with no stream_item_id or no encoded_item does not stop the limit: with no stream item that the reader can read in 60 seconds, the first event after that gives the gap line", () => {
  const items = [
    { type: "stream-item", encoded_item: answerMessage("OK") },
    { type: "stream-item", stream_item_id: "item-no-text" },
    { type: "stream-item", stream_item_id: "item-text-not-a-string", encoded_item: 7 },
  ];
  for (const item of items) {
    const harness = harnesses.create();
    const handedOff = handOff(harness);
    harness.feed.waitUntil(after(handedOff, 10_000));
    harness.receiveFrames([ChatGptReaderHarness.topicFrame(handoffTopic, item)]);

    harness.feed.waitUntil(after(handedOff, 60_001));
    harness.receiveFrames([heartbeat]);

    assert.deepEqual(harness.sink.records.slice(1), [gap(handedOff, 2, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId })], JSON.stringify(item));
  }
});

test("done on the topic in 60 seconds with no answer gives only the gap line of an answer with no content, at the time of the done", () => {
  const harness = harnesses.create();
  const handedOff = handOff(harness);
  harness.feed.waitUntil(after(handedOff, 10_000));

  const [done] = harness.receiveFrames([topicDone]);
  harness.feed.waitUntil(after(handedOff, 120_000));
  harness.receiveFrames([heartbeat]);

  assert.deepEqual(unreadableResponses(harness), [gap(done, 2, "unreadable-response", messages.noContent, conversationEndpoint, { threadId })]);
});

test("the gap line of a late topic waits for the thread ID, and takes its seq when the reader writes it", () => {
  const harness = harnesses.create();
  // A new conversation whose hand-off has no conversation ID. The request does not end.
  const handoff = data({ type: "stream_handoff", options: [{ type: "subscribe_ws_topic", topic_id: handoffTopic }] });
  const [, handedOff = ""] = answer(harness, [encoding("v1"), handoff], newChat);
  harness.feed.waitUntil(after(handedOff, 60_010));
  harness.receiveFrames([heartbeat]);
  harness.sendPrompt("r2", followUp);
  assert.deepEqual(harness.sink.types(), ["prompt"]);

  harness.feed.failed("r1", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.types(), ["prompt", "prompt", "gap"]);
  assert.deepEqual(harness.sink.records[2], gap(handedOff, 3, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId: newThread }));
});

test("a late topic that comes in a form that the reader cannot read keeps the gap line of the late topic as the only gap line, and the response line keeps its seq, with the text so far, not complete", () => {
  const harness = harnesses.create();
  // The text of the answer starts before the hand-off.
  const handoff = data({ type: "stream_handoff", conversation_id: threadId, options: [{ type: "subscribe_ws_topic", topic_id: handoffTopic }] });
  const [, firstText, handedOff = ""] = answer(harness, [encoding("v1"), answerMessage("O"), handoff]);
  harness.feed.failed("r1", "net::ERR_ABORTED");
  harness.feed.waitUntil(after(handedOff, 60_001));

  harness.receiveFrames([streamItem("item-encoding-v2", encoding("v2") + appendText("K")), topicDone]);

  assert.deepEqual(harness.sink.records.slice(1), [
    gap(handedOff, 3, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId }),
    { ...base, time: firstText, seq: 2, type: "response", threadId, text: "O", complete: false },
  ]);
});
