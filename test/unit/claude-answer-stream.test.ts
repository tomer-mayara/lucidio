import assert from "node:assert/strict";
import { test } from "node:test";
import { AnswerEvent, ClaudeAnswerStream, StreamEnd, UnreadableEvent } from "../../src/lucidio-app/capture/claude/claude-answer-stream.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import type { MessageTree, ProtobufTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";

// The answer stream of Claude (ticket T15 of the plan of more AI products, row 2). The response of StreamTimeline is an
// event stream. Each event has base64 of a frame of the Connect protocol: the flag 0 is a message, the flag 1 is a
// compressed message, and the flag 2 ends the stream. The class gives what the reader needs of each event: a
// conversation with its model (1.1.2.1, 1.1.2.6.2), a message with its kind and its end (1.1.3.1, 1.1.3.3, 1.1.3.7),
// the groups (1.1.4.1, 1.1.4.2), the blocks with the text of a text block (1.1.5.1, 1.1.5.2, 1.1.5.9), a part of a
// text (1.2.1, 1.2.2), or the end of the stream. The README of the fixtures of Claude gives these field numbers.

/** An ID of the samples, from the last 5 characters: c is a conversation, a a prompt message and b an answer message. */
function id(end: string): string {
  return `00000000-0000-4000-8000-0000000${end}`;
}

/** The results of the class for the text of this stream, which comes in pieces of `pieceBytes` bytes. */
function read(stream: string, pieceBytes = Number.POSITIVE_INFINITY): (AnswerEvent | StreamEnd | UnreadableEvent)[] {
  const answerStream = new ClaudeAnswerStream(new ZlibMessageCompression());
  const bytes = new TextEncoder().encode(stream);
  const results: (AnswerEvent | StreamEnd | UnreadableEvent)[] = [];
  for (let start = 0; start < bytes.length; start += Math.min(pieceBytes, bytes.length)) {
    results.push(...answerStream.push(bytes.subarray(start, start + pieceBytes)));
  }
  return results;
}

/** The results of the class for the stream sample with this name. */
function readSample(name: string): (AnswerEvent | StreamEnd | UnreadableEvent)[] {
  return read(ClaudeFixtures.stream(name));
}

/** The results of the class for an event stream with these trees, in the form of the samples. */
function readTrees(...trees: readonly ProtobufTree[]): (AnswerEvent | StreamEnd | UnreadableEvent)[] {
  return read(ClaudeFixtures.eventsOf(trees).join(""));
}

/** What a result tells, in short lines, so that a test can compare all the results of a stream. */
function summary(result: AnswerEvent | StreamEnd | UnreadableEvent): string[] {
  if (result instanceof StreamEnd) return ["end of the stream"];
  if (result instanceof UnreadableEvent) return [`cause: ${result.cause}`];
  const lines: string[] = [];
  if (result.conversation !== undefined) lines.push(`conversation ${result.conversation.id} ${result.conversation.model ?? "(no model)"}`);
  if (result.message !== undefined) lines.push(`${result.message.kind ?? "(no kind)"} message ${result.message.id}${result.message.end ? ", end" : ""}`);
  for (const group of result.groups) lines.push(`group ${group.id} of ${group.messageId}`);
  for (const block of result.blocks) lines.push(`block ${block.id} of ${block.groupId}${block.text === undefined ? "" : `: ${block.text}`}`);
  if (result.part !== undefined) lines.push(`part of ${result.part.blockId}: ${result.part.text}`);
  return lines;
}

/** The cause of the one result of a stream with this one event. */
function causeOf(results: readonly (AnswerEvent | StreamEnd | UnreadableEvent)[]): string {
  assert.equal(results.length, 1);
  const [result] = results;
  assert.ok(result instanceof UnreadableEvent, `The class read the event: ${JSON.stringify(result)}`);
  return result.cause;
}

/** The text of one event of a stream, with the data of `bytes` in base64. */
function eventWithBytes(bytes: Uint8Array): string {
  return `data: ${ProtobufBytes.base64(bytes)}\n\n`;
}

/** A conversation event of the conversation c0001 with the model claude-a, with `more` added to its conversation 1.1.2. */
function conversationEvent(more: MessageTree = {}): MessageTree {
  return { 1: { 1: { 2: { 1: id("c0001"), 6: { 2: "claude-a" }, ...more } } } };
}

const answerComplete = "answer-complete.response.events.json";
const promptText = "Say hello in one short sentence.";

test("the class gives what the reader needs of each event of the stream of a complete answer", () => {
  const conversation = `conversation ${id("c0001")} claude-a`;
  assert.deepEqual(readSample(answerComplete).map(summary), [
    [],
    [conversation],
    [conversation],
    [conversation],
    [],
    [conversation],
    [],
    [conversation],
    [],
    [],
    [conversation, `prompt message ${id("a0001")}`, `group grp_0001 of ${id("a0001")}`, `block blk_0001 of grp_0001: ${promptText}`],
    [conversation],
    [],
    [conversation],
    [conversation, `answer message ${id("b0001")}`],
    [`group grp_0002 of ${id("b0001")}`, "block blk_0002 of grp_0002: Hello!"],
    ["part of blk_0002:  How can I"],
    ["part of blk_0002:  help you today?"],
    ["block blk_0002 of grp_0002: Hello! How can I help you today?"],
    [],
    [conversation, `answer message ${id("b0001")}, end`, `group grp_0002 of ${id("b0001")}`, "block blk_0002 of grp_0002: Hello! How can I help you today?"],
    [],
    ["end of the stream"],
  ]);
});

test("the class gives one result for each event of each stream sample, also when the stream comes in small pieces", () => {
  for (const name of [
    answerComplete,
    "answer-after-model-change.response.events.json",
    "answer-page-read.response.events.json",
    "answer-reopened-conversation.response.events.json",
    "answer-stopped-with-text.response.events.json",
    "answer-stopped.response.events.json",
    "answer-thinking-and-tool.response.events.json",
    "answer-web-search.response.events.json",
    "conversation-opened.response.events.json",
  ]) {
    const results = readSample(name);
    assert.equal(results.length, ClaudeFixtures.eventTrees(name).length, name);
    for (const pieceBytes of [1, 7, 100]) assert.deepEqual(read(ClaudeFixtures.stream(name), pieceBytes), results, `${name} in pieces of ${pieceBytes} bytes`);
  }
});

test("each answer of the third sample has its model, its end, and all its text in the last text of its text block", () => {
  const answers: readonly (readonly [string, string, string, string])[] = [
    [answerComplete, "claude-a", "b0001", "Hello! How can I help you today?"],
    ["answer-after-model-change.response.events.json", "claude-b", "b0010", "Guten Tag! Wie kann ich Ihnen heute helfen?"],
    [
      "answer-stopped-with-text.response.events.json",
      "claude-b",
      "b0004",
      "Here is the weather in Example Town for each day of this week. On Monday, the sky is grey and the wind is light. On Tuesday, rain comes in the morning. On Wednesday, the sun",
    ],
    [
      "answer-thinking-and-tool.response.events.json",
      "claude-b",
      "b0005",
      "Today in Example Town, the sky is grey with some rain. The wind is light. It is 10 degrees now. In the afternoon, it stays near 10 degrees. Rain stops in the evening. Tomorrow is dry. Take a coat if you go out. The web agrees with the forecast.",
    ],
    [
      "answer-web-search.response.events.json",
      "claude-b",
      "b0006",
      "The first lighthouses were fires on hills. Later, towers held oil lamps. Then came lenses that made the light strong. Today, most lights work with no keeper. Many old towers are now museums. You can visit some of them in the summer.",
    ],
  ];
  for (const [name, model, answer, text] of answers) {
    const events = readSample(name).filter((result) => result instanceof AnswerEvent);
    const models = new Set(events.flatMap((event) => (event.conversation?.model === undefined ? [] : [event.conversation.model])));
    assert.deepEqual([...models], [model], name);
    const ends = events.filter((event) => event.message?.end === true).map((event) => event.message);
    assert.deepEqual(ends, [{ id: id(answer), kind: "answer", end: true }], name);
    const groups = new Set(events.flatMap((event) => event.groups.filter((group) => group.messageId === id(answer)).map((group) => group.id)));
    const texts = events.flatMap((event) => event.blocks.filter((block) => groups.has(block.groupId) && block.text !== undefined).map((block) => block.text));
    assert.equal(texts.at(-1), text, name);
  }
});

test("the class removes the compression of a compressed frame: gzip, zstd and br", () => {
  // Event 20 of the complete answer is compressed with gzip in the sample. The same event with zstd or br gives the same facts.
  const trees = ClaudeFixtures.eventTrees(answerComplete);
  const end = trees[20];
  assert.ok(end !== undefined && "compressed" in end && end.compressed === "gzip");
  const facts = summary(readSample(answerComplete)[20] ?? new StreamEnd());
  assert.ok(facts.includes(`answer message ${id("b0001")}, end`));
  for (const compressed of ["zstd", "br"]) {
    const [result] = readTrees({ ...end, compressed } as ProtobufTree);
    assert.deepEqual(result === undefined ? [] : summary(result), facts, compressed);
  }
});

test("the class gives the cause for each compressed frame of the second sample that the recorder did not read, and reads the other events", () => {
  // The fixtures make such a frame with as many zero bytes as the sample tells. No compression gives a message from them.
  const noCompression = "cause: No compression gives the message of the frame: bytes not gzip, zstd or br.";
  const unreadEvents: readonly (readonly [string, readonly number[]])[] = [
    ["answer-stopped.response.events.json", [3, 9]],
    ["answer-page-read.response.events.json", [2, 3, 9, 14, 15]],
    ["conversation-opened.response.events.json", [1]],
    ["answer-reopened-conversation.response.events.json", [4, 13]],
  ];
  for (const [name, indexes] of unreadEvents) {
    const results = readSample(name).map(summary);
    const causes = results.flatMap((lines, index) => (lines.some((line) => line.startsWith("cause: ")) ? [index] : []));
    assert.deepEqual(causes, indexes, name);
    for (const index of indexes) assert.deepEqual(results[index], [noCompression], `${name}, event ${index}`);
  }
  const opened = readSample("conversation-opened.response.events.json").map(summary);
  assert.deepEqual(opened.slice(2), [[`conversation ${id("c0001")} claude-a`], [`conversation ${id("c0001")} claude-a`], [], [], ["end of the stream"]]);
  const reopened = readSample("answer-reopened-conversation.response.events.json").map(summary);
  assert.deepEqual(reopened.slice(5, 9), [
    [`conversation ${id("c0001")} claude-a`],
    [`conversation ${id("c0001")} claude-a`],
    [`answer message ${id("b0009")}`],
    [`group grp_0040 of ${id("b0009")}`, "block blk_0040 of grp_0040: A banana"],
  ]);
});

test("a frame with the flag 2 or 3 ends the stream, and the class does not read its bytes", () => {
  for (const flag of [2, 3]) {
    const [result] = read(eventWithBytes(ProtobufBytes.frame(flag, new Uint8Array([0xff, 0x00, 0x07]))));
    assert.ok(result instanceof StreamEnd, `flag ${flag}`);
  }
});

test("the class gives the cause for an event that it cannot read, and the cause has no part of the event", () => {
  const notAMessage = new Uint8Array([0x00, 0x01, 0x02]);
  assert.equal(causeOf(read("data: not*base64!\n\n")), "The data of the event is not base64.");
  assert.equal(causeOf(read(eventWithBytes(new Uint8Array([0, 0, 0])))), "The data of the event is not a frame: frame shorter than 5 bytes.");
  assert.equal(causeOf(read(eventWithBytes(ProtobufBytes.frame(1, new Uint8Array([1, 2, 3]))))), "No compression gives the message of the frame: bytes not gzip, zstd or br.");
  assert.equal(causeOf(read(eventWithBytes(ProtobufBytes.frame(0, notAMessage)))), "The message of the frame is not a protobuf message: field number not from 1 to 536870911.");
  assert.equal(causeOf(read(eventWithBytes(ProtobufBytes.frame(4, notAMessage)))), "The frame has a flag that the Connect protocol does not name.");
  const wrongTypes: readonly (readonly [MessageTree, string])[] = [
    [{ 1: "text" }, "Field 1 is not a message."],
    [{ 1: { 1: 7 } }, "Field 1.1 is not a message."],
    [conversationEvent({ 1: 7 }), "Field 1.1.2.1 is not a text."],
    [conversationEvent({ 6: { 2: 7 } }), "Field 1.1.2.6.2 is not a text."],
    [conversationEvent({ 6: [{ 2: "claude-a" }, { 2: "claude-b" }] }), "Field 1.1.2.6 has more than one value."],
    [{ 1: { 1: { 3: { 1: id("b0001"), 3: "answer" } } } }, "Field 1.1.3.3 is not a number."],
    [{ 1: { 1: { 3: { 1: id("b0001"), 3: 2, 7: "end" } } } }, "Field 1.1.3.7 is not a number."],
    [{ 1: { 1: { 3: [{ 1: id("b0001") }, { 1: id("b0002") }] } } }, "Field 1.1.3 has more than one value."],
    [{ 1: { 1: { 4: { 1: "grp_0002", 2: 7 } } } }, "Field 1.1.4.2 is not a text."],
    [{ 1: { 1: { 4: [{ 1: "grp_0002", 2: id("b0001") }, 7] } } }, "Field 1.1.4 is not a message."],
    [{ 1: { 1: { 5: { 1: "blk_0002", 2: "grp_0002", 9: 7 } } } }, "Field 1.1.5.9 is not a text."],
    [{ 1: { 2: { 1: "blk_0002", 2: 7 } } }, "Field 1.2.2 is not a text."],
  ];
  for (const [tree, cause] of wrongTypes) assert.equal(causeOf(readTrees(tree)), cause, JSON.stringify(tree));
});

test("the class never reads the fields 1.1.2.42 and 1.1.2.43 of a conversation event: they had a device of the person", () => {
  const facts = readTrees(conversationEvent()).map(summary);
  assert.deepEqual(facts, [[`conversation ${id("c0001")} claude-a`]]);
  for (const device of [{ 42: "Device name", 43: { 1: "connected" } }, { 42: 7, 43: { bytes: 3 } }, { 42: [{ bytes: 2 }, 5], 43: [7, "text"] }] as const) {
    assert.deepEqual(readTrees(conversationEvent(device as MessageTree)).map(summary), facts, JSON.stringify(device));
  }
});

test("an event with only fields that the class does not read gives no fact, and an empty ID or model counts as absent", () => {
  assert.deepEqual(readTrees({ 1: { 6: { 1: 3 } } }, { 4: { 1: 1, 2: "a" } }).map(summary), [[], []]);
  assert.deepEqual(readTrees(conversationEvent({ 6: { 2: "" } })).map(summary), [[`conversation ${id("c0001")} (no model)`]]);
  const noIds: MessageTree = { 1: { 1: { 2: { 1: "", 6: { 2: "claude-a" } }, 3: { 1: "", 3: 2, 7: 1 }, 4: { 1: "grp_0002" }, 5: { 2: "grp_0002", 9: "Hello!" } } } };
  assert.deepEqual(readTrees(noIds, { 1: { 2: { 2: " more text" } } }).map(summary), [[], []]);
});
