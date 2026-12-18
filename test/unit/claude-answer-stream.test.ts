import assert from "node:assert/strict";
import { test } from "node:test";
import { AnswerEvent, type BlockFact, ClaudeAnswerStream, MessageList, StreamEnd, type ThinkingFact, TooLargeEvent, type ToolFact, UnreadableEvent } from "../../src/lucidio-app/capture/claude/claude-answer-stream.ts";
import { ResponseHead } from "../../src/lucidio-app/capture/exchange.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import type { MessageTree, ProtobufTree, UnreadEvent } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";

// The answer stream of Claude (ticket T15 of the plan of more AI products, row 2). The response of StreamTimeline is an
// event stream. Each event has base64 of a frame of the Connect protocol: the flag 0 is a message, the flag 1 is a
// compressed message, and the flag 2 ends the stream. The class gives what the reader needs of each event: a
// conversation with its model (1.1.2.1, 1.1.2.6.2), a message with its kind and its end (1.1.3.1, 1.1.3.3, 1.1.3.7),
// the groups (1.1.4.1, 1.1.4.2), the blocks with the text of a text block (1.1.5.1, 1.1.5.2, 1.1.5.9), a part of a
// text (1.2.1, 1.2.2), or the end of the stream. From ticket T20, it also gives the tool of a tool block: its name
// (1.1.5.40), its input (.16), if it is done (.8), and its output (.13). From ticket T21, it also gives the thinking of a
// thinking block (1.1.5.10.1 = 1): its parts (.12.1) and if it is complete (.4), and a part of the thinking (1.2.6.1). The
// README of the fixtures of Claude gives these field numbers. From ticket T37, an event with more than one message in
// 1.1.3 is a list of the messages of its conversation: the class gives only its conversation and its model.

/** An ID of the samples, from the last 5 characters: c is a conversation, a a prompt message and b an answer message. */
function id(end: string): string {
  return `00000000-0000-4000-8000-0000000${end}`;
}

/** A result of the class for one event. */
type Result = AnswerEvent | MessageList | StreamEnd | UnreadableEvent | TooLargeEvent;

/** The results of the class for the text of this stream, which comes in pieces of `pieceBytes` bytes. */
function read(stream: string, pieceBytes = Number.POSITIVE_INFINITY): Result[] {
  return readBytes(new TextEncoder().encode(stream), pieceBytes);
}

/**
 * The results of the class for these bytes of a response body, which come in pieces of `pieceBytes` bytes. The class
 * reads the body of a response with the media type `contentType` (ticket T37), or an event stream when the test gives
 * no response.
 */
function readBytes(bytes: Uint8Array, pieceBytes = Number.POSITIVE_INFINITY, contentType?: string): Result[] {
  const compression = new ZlibMessageCompression();
  const answerStream = contentType === undefined ? new ClaudeAnswerStream(compression) : new ClaudeAnswerStream(compression, new ResponseHead(200, contentType));
  const results: Result[] = [];
  for (let start = 0; start < bytes.length; start += Math.min(pieceBytes, bytes.length)) {
    results.push(...answerStream.push(bytes.subarray(start, start + pieceBytes)));
  }
  return results;
}

/** The results of the class for the stream sample with this name. */
function readSample(name: string): Result[] {
  return read(ClaudeFixtures.stream(name));
}

/** The results of the class for an event stream with these trees, in the form of the samples. */
function readTrees(...trees: readonly ProtobufTree[]): Result[] {
  return read(ClaudeFixtures.eventsOf(trees).join(""));
}

/** What a result tells, in short lines, so that a test can compare all the results of a stream. */
function summary(result: Result): string[] {
  if (result instanceof TooLargeEvent) return ["too large"];
  if (result instanceof StreamEnd) return ["end of the stream"];
  if (result instanceof UnreadableEvent) return [`cause: ${result.cause}`];
  if (result instanceof MessageList) return ["list", ...conversationSummary(result.conversation)];
  const lines = conversationSummary(result.conversation);
  if (result.message !== undefined) lines.push(`${result.message.kind ?? "(no kind)"} message ${result.message.id}${result.message.end ? ", end" : ""}`);
  for (const group of result.groups) lines.push(`group ${group.id} of ${group.messageId}`);
  for (const block of result.blocks) lines.push(`block ${block.id} of ${block.groupId}${block.text === undefined ? "" : `: ${block.text}`}`);
  const { part } = result;
  if (part?.text !== undefined) lines.push(`part of ${part.blockId}: ${part.text}`);
  if (part?.thinking !== undefined) lines.push(`part of the thinking of ${part.blockId}: ${part.thinking}`);
  return lines;
}

/** The conversation of an event, in a short line, or no line when the event has no conversation. */
function conversationSummary(conversation: AnswerEvent["conversation"]): string[] {
  return conversation === undefined ? [] : [`conversation ${conversation.id} ${conversation.model ?? "(no model)"}`];
}

/** The cause of the one result of a stream with this one event. */
function causeOf(results: readonly Result[]): string {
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
    [{ 1: { 1: { 3: 7 } } }, "Field 1.1.3 is not a message."],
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

/** A tool fact, in one short line: the name, the input, if the block is done, and the output. */
function toolSummary(tool: ToolFact): string {
  const input = tool.input === undefined ? "no input" : `input "${tool.input}"`;
  const { output } = tool;
  const pages = output?.pages?.map((page) => `"${page.title ?? "(no title)"}" at ${page.address ?? "(no address)"}`);
  const outputText =
    output === undefined
      ? "no output"
      : output.text !== undefined
        ? `output "${output.text}"`
        : pages === undefined
          ? "output of another form"
          : `output: ${pages.join(", ") || "no page"}`;
  return `${tool.name}, ${input}, ${tool.done ? "done" : "runs"}, ${outputText}`;
}

/** The tool of each tool block of each event of these results, in short lines: the index of the event, the block ID, and its tool. */
function toolLines(results: readonly Result[]): string[] {
  return results.flatMap((result, index) =>
    result instanceof AnswerEvent ? result.blocks.flatMap((block) => (block.tool === undefined ? [] : [`${index} ${block.id} ${toolSummary(block.tool)}`])) : [],
  );
}

test("for each tool block of the fixtures, the class gives the name in 1.1.5.40 as it is, the input in .16, if the block is done in .8, and the output in .13", () => {
  const lighthouses = '"Lighthouses of the coast" at https://example.com/lighthouses';
  const search = 'search_web, input "history of the lighthouses"';
  const weatherSearch = 'search_web, input "weather in Example Town"';
  const weather = 'lookup_weather, input "Example Town"';
  const tools: readonly (readonly [string, readonly string[]])[] = [
    [
      "answer-web-search.response.events.json",
      [
        "6 blk_0032 search_web, no input, runs, no output",
        `7 blk_0032 ${search}, runs, no output`,
        `8 blk_0032 ${search}, done, no output`,
        `9 blk_0032 ${search}, done, output: ${lighthouses}, "The first lamps" at https://example.org/first-lamps`,
      ],
    ],
    [
      // A tool with no input and no output, with a name of the form mcp__<connector>__<tool>; the weather tool of a
      // connector, with a short name and its own output from its first event; and a web search.
      "answer-thinking-and-tool.response.events.json",
      [
        "7 blk_0022 mcp__fake__prepare, no input, runs, no output",
        "8 blk_0022 mcp__fake__prepare, no input, done, no output",
        "12 blk_0024 lookup_weather, no input, runs, output of another form",
        `13 blk_0024 ${weather}, runs, output of another form`,
        "13 blk_0025 search_web, no input, runs, no output",
        `14 blk_0025 ${weatherSearch}, runs, no output`,
        `15 blk_0025 ${weatherSearch}, done, no output`,
        `16 blk_0024 ${weather}, done, output of another form`,
        `17 blk_0025 ${weatherSearch}, done, output: "Weather in Example Town" at https://example.com/weather, "Rain and wind" at https://example.org/rain`,
      ],
    ],
    [
      // The tool that reads a page: the address in .16, and one page as its output.
      "answer-page-read.response.events.json",
      [
        "4 blk_0030 search_web, no input, runs, no output",
        "5 blk_0032 fetch_page, no input, runs, no output",
        `5 blk_0030 ${search}, runs, no output`,
        '6 blk_0032 fetch_page, input "https://example.com/lighthouses", runs, no output',
        `7 blk_0030 ${search}, done, no output`,
        '8 blk_0032 fetch_page, input "https://example.com/lighthouses", done, no output',
        `10 blk_0032 fetch_page, input "https://example.com/lighthouses", done, output: ${lighthouses}`,
      ],
    ],
    [
      // The tool that ran when the employee stopped the answer.
      "answer-stopped.response.events.json",
      ["4 blk_0010 lookup_weather, no input, runs, output of another form", `8 blk_0010 ${weather}, runs, output of another form`],
    ],
  ];
  for (const [name, lines] of tools) assert.deepEqual(toolLines(readSample(name)), lines, name);
  assert.deepEqual(toolLines(readSample(answerComplete)), [], "A text block is not a tool block");
});

/** An event with one block blk_0032 of the group grp_0032, with these fields added to the block. */
function blockEvent(fields: MessageTree): MessageTree {
  return { 1: { 1: { 5: { 1: "blk_0032", 2: "grp_0032", ...fields } } } };
}

/**
 * For each block, with these fields and the IDs of `blockEvent()`: the class reads the event, and `linesOf` gives these
 * lines. An event that the class cannot read also gives no line: thus the helper also checks that the class read the event.
 */
function assertBlockLines(
  blocks: readonly (readonly [MessageTree, readonly string[]])[],
  linesOf: (results: readonly Result[]) => string[],
): void {
  for (const [fields, lines] of blocks) {
    const results = readTrees(blockEvent(fields));
    assert.ok(results.length === 1 && results[0] instanceof AnswerEvent, `${JSON.stringify(fields)} gives one event that the class can read`);
    assert.deepEqual(linesOf(results), lines, JSON.stringify(fields));
  }
}

test("an empty name, input, title or address counts as absent: a block with no name is not a tool block, and the class reads no other field of the tool for it", () => {
  const blocks: readonly (readonly [MessageTree, readonly string[]])[] = [
    // An empty name, and no name, with correct values in the other fields of the tool.
    [{ 40: "", 16: "weather in Paris", 8: 2 }, []],
    [{ 16: "weather in Paris", 8: 2 }, []],
    // The class reads .16, .8 and .13 only for a block with a name, so a wrong type there is not a cause.
    [{ 40: "", 16: 7, 8: "done", 13: 7 }, []],
    [{ 40: "search_web", 16: "" }, ["0 blk_0032 search_web, no input, runs, no output"]],
    [{ 40: "search_web", 8: 1 }, ["0 blk_0032 search_web, no input, runs, no output"]],
    [{ 40: "search_web", 8: 3 }, ["0 blk_0032 search_web, no input, runs, no output"]],
    [
      { 40: "search_web", 8: 2, 13: { 4: { 1: [{ 1: "", 3: "https://example.com/paris" }, { 1: "Weather in Paris", 3: "" }, { 2: "example.com" }] } } },
      ['0 blk_0032 search_web, no input, done, output: "(no title)" at https://example.com/paris, "Weather in Paris" at (no address), "(no title)" at (no address)'],
    ],
    [{ 40: "search_web", 13: { 4: { 2: 1 } } }, ["0 blk_0032 search_web, no input, runs, output: no page"]],
    [{ 40: "search_web", 13: { bytes: 0 } }, ["0 blk_0032 search_web, no input, runs, output of another form"]],
    [{ 40: "lookup_weather", 13: { 13: { 1: "Example Town" } } }, ["0 blk_0032 lookup_weather, no input, runs, output of another form"]],
  ];
  assertBlockLines(blocks, toolLines);
});

test("the class gives the cause for a field of a tool block that has the wrong type or more than one value", () => {
  const page = (fields: MessageTree): MessageTree => ({ 40: "search_web", 13: { 4: { 1: fields } } });
  const wrongTypes: readonly (readonly [MessageTree, string])[] = [
    [{ 40: 7 }, "Field 1.1.5.40 is not a text."],
    [{ 40: ["search_web", "fetch_page"] }, "Field 1.1.5.40 has more than one value."],
    [{ 40: "search_web", 16: 7 }, "Field 1.1.5.16 is not a text."],
    [{ 40: "search_web", 8: "done" }, "Field 1.1.5.8 is not a number."],
    [{ 40: "search_web", 13: 7 }, "Field 1.1.5.13 is not a message."],
    [{ 40: "search_web", 13: [{ 4: {} }, { 4: {} }] }, "Field 1.1.5.13 has more than one value."],
    [{ 40: "search_web", 13: { 4: 7 } }, "Field 1.1.5.13.4 is not a message."],
    [{ 40: "search_web", 13: { 4: { 1: 7 } } }, "Field 1.1.5.13.4.1 is not a message."],
    [page({ 1: 7, 3: "https://example.com/paris" }), "Field 1.1.5.13.4.1.1 is not a text."],
    [page({ 1: "Weather in Paris", 3: 7 }), "Field 1.1.5.13.4.1.3 is not a text."],
  ];
  for (const [fields, cause] of wrongTypes) assert.equal(causeOf(readTrees(blockEvent(fields))), cause, JSON.stringify(fields));
});

/** A thinking fact, in one short line: if the block is complete, and its parts. */
function thinkingSummary(thinking: ThinkingFact): string {
  const parts = thinking.parts === undefined ? "no parts" : `parts ${JSON.stringify(thinking.parts)}`;
  return `${thinking.complete ? "complete" : "runs"}, ${parts}`;
}

/**
 * The thinking of each event of these results, in short lines: the index of the event, and the thinking of each thinking
 * block and of the part of the thinking.
 */
function thinkingLines(results: readonly Result[]): string[] {
  return results.flatMap((result, index) => {
    if (!(result instanceof AnswerEvent)) return [];
    const blocks = result.blocks.flatMap((block) => (block.thinking === undefined ? [] : [`${index} ${block.id} ${thinkingSummary(block.thinking)}`]));
    const { part } = result;
    return part?.thinking === undefined ? blocks : [...blocks, `${index} part of ${part.blockId}: ${JSON.stringify(part.thinking)}`];
  });
}

test("for each thinking block of the fixtures, the class gives if the block is complete in .4, the parts in .12, and each part of the thinking in 1.2.6.1", () => {
  const thinking: readonly (readonly [string, readonly string[]])[] = [
    [
      // Two thinking blocks. The event that makes each one complete also starts the next block: a tool block, and then
      // the text block of the answer.
      "answer-web-search.response.events.json",
      [
        "4 blk_0031 runs, no parts",
        '5 part of blk_0031: "I search the web for the history."',
        '6 blk_0031 complete, parts ["I search the web for the history."]',
        "10 blk_0033 runs, no parts",
        '11 part of blk_0033: "The results agree on the main dates."',
        '12 part of blk_0033: "I write a short answer."',
        '14 blk_0033 complete, parts ["The results agree on the main dates.","I write a short answer."]',
      ],
    ],
    [
      // The second thinking block never gets text or an end. In event 21, the text block comes before the thinking block.
      "answer-thinking-and-tool.response.events.json",
      [
        "4 blk_0021 runs, no parts",
        '6 part of blk_0021: "I look up the weather first."',
        '7 blk_0021 complete, parts ["I look up the weather first."]',
        "11 blk_0023 runs, no parts",
        "18 blk_0026 runs, no parts",
        '19 part of blk_0026: "I compare the forecast with the web."',
        '20 part of blk_0026: "I write the answer."',
        '21 blk_0026 complete, parts ["I compare the forecast with the web.","I write the answer."]',
      ],
    ],
    [
      "answer-stopped-with-text.response.events.json",
      [
        "4 blk_0071 runs, no parts",
        '5 part of blk_0071: "I give the weather for each day."',
        '6 part of blk_0071: "I start with Monday."',
        '7 blk_0071 complete, parts ["I give the weather for each day.","I start with Monday."]',
      ],
    ],
    [
      // No event that the recorder read makes the block complete. The second part starts with a space.
      "answer-page-read.response.events.json",
      ["11 blk_0033 runs, no parts", '12 part of blk_0033: "I compare the two sources."', '13 part of blk_0033: " Both give the same year."'],
    ],
  ];
  for (const [name, lines] of thinking) assert.deepEqual(thinkingLines(readSample(name)), lines, name);
  assert.deepEqual(thinkingLines(readSample(answerComplete)), [], "A text block is not a thinking block");
});

test("only a block with 1 in .10.1 is a thinking block, the class reads .4 and .12 only for it, and an empty part counts as absent", () => {
  const blocks: readonly (readonly [MessageTree, readonly string[]])[] = [
    // A text block, a block with another kind and a block with no kind, with values of the wrong type in .4 and .12.
    [{ 10: { 1: 2 }, 4: "complete", 12: 7 }, []],
    [{ 10: { 1: 3 }, 4: 1, 12: { 1: "Hidden text" } }, []],
    [{ 4: 1, 12: { 1: "Hidden text" } }, []],
    [{ 10: {}, 4: 1, 12: { 1: "Hidden text" } }, []],
    // .4 is 1 only for a complete block.
    [{ 10: { 1: 1 }, 4: 2 }, ["0 blk_0032 runs, no parts"]],
    [{ 10: { 1: 1 }, 4: 1, 12: [] }, ['0 blk_0032 complete, no parts']],
    // A part with no text, or with an empty text, counts as absent.
    [{ 10: { 1: 1 }, 4: 1, 12: [{ 1: "" }, { 2: 7 }, { 1: "I check the dates." }] }, ['0 blk_0032 complete, parts ["I check the dates."]']],
    [{ 10: { 1: 1 }, 12: [{ 1: "" }] }, ["0 blk_0032 runs, parts []"]],
  ];
  assertBlockLines(blocks, thinkingLines);
  const parts: readonly (readonly [MessageTree, readonly string[]])[] = [
    [{ 1: { 2: { 1: "blk_0032", 6: { 1: "I check the dates." } } } }, ['0 part of blk_0032: "I check the dates."']],
    [{ 1: { 2: { 1: "blk_0032", 6: { 1: "" } } } }, []],
    [{ 1: { 2: { 1: "blk_0032", 6: {} } } }, []],
    [{ 1: { 2: { 1: "", 6: { 1: "I check the dates." } } } }, []],
  ];
  for (const [tree, lines] of parts) {
    const results = readTrees(tree);
    assert.ok(results.length === 1 && results[0] instanceof AnswerEvent, `${JSON.stringify(tree)} gives one event that the class can read`);
    assert.deepEqual(thinkingLines(results), lines, JSON.stringify(tree));
  }
  // A part with the text of a text block and the text of the thinking gives both.
  assert.deepEqual(readTrees({ 1: { 2: { 1: "blk_0032", 2: " more text", 6: { 1: "I check the dates." } } } }).map(summary), [
    ["part of blk_0032:  more text", "part of the thinking of blk_0032: I check the dates."],
  ]);
});

test("the class gives the cause for a field of a thinking block or of a part of the thinking that has the wrong type or more than one value", () => {
  const wrongTypes: readonly (readonly [MessageTree, string])[] = [
    [blockEvent({ 10: 1 }), "Field 1.1.5.10 is not a message."],
    [blockEvent({ 10: [{ 1: 1 }, { 1: 1 }] }), "Field 1.1.5.10 has more than one value."],
    [blockEvent({ 10: { 1: "thinking" } }), "Field 1.1.5.10.1 is not a number."],
    [blockEvent({ 10: { 1: 1 }, 4: "complete" }), "Field 1.1.5.4 is not a number."],
    [blockEvent({ 10: { 1: 1 }, 4: [1, 1] }), "Field 1.1.5.4 has more than one value."],
    [blockEvent({ 10: { 1: 1 }, 12: 7 }), "Field 1.1.5.12 is not a message."],
    [blockEvent({ 10: { 1: 1 }, 12: [{ 1: "I check the dates." }, 7] }), "Field 1.1.5.12 is not a message."],
    [blockEvent({ 10: { 1: 1 }, 12: { 1: 7 } }), "Field 1.1.5.12.1 is not a text."],
    [blockEvent({ 10: { 1: 1 }, 12: { 1: ["I check", " the dates."] } }), "Field 1.1.5.12.1 has more than one value."],
    [{ 1: { 2: { 1: "blk_0032", 6: 7 } } }, "Field 1.2.6 is not a message."],
    [{ 1: { 2: { 1: "blk_0032", 6: [{ 1: "I check" }, { 1: " the dates." }] } } }, "Field 1.2.6 has more than one value."],
    [{ 1: { 2: { 1: "blk_0032", 6: { 1: 7 } } } }, "Field 1.2.6.1 is not a text."],
  ];
  for (const [tree, cause] of wrongTypes) assert.equal(causeOf(readTrees(tree)), cause, JSON.stringify(tree));
});

// Ticket T37, row 2: the list. An event with more than one message in 1.1.3 lists the messages of its conversation (the
// fifth sample, F37 to F40). The class reads only its conversation in 1.1.2: the ID and the model. It reads no message,
// no group, no block and no part of a list. An event with one message is an event of an answer, as before.
const listTitle = "A stream of Claude that lists the messages of a conversation gives no gap line";

/** A list of the conversation c0001 with the model claude-a, with these messages in 1.1.3 and these other fields in 1.1. */
function listEvent(messages: readonly MessageTree[], more: MessageTree = {}): MessageTree {
  return { 1: { 1: { 1: 1, 2: { 1: id("c0001"), 6: { 2: "claude-a" } }, 3: [...messages], ...more } } };
}

test(`${listTitle}: event 0 of each list sample of the fifth sample gives a list with the conversation ID and the model, and no message, group, block or part`, () => {
  const lists: readonly (readonly [string, string, string])[] = [
    ["list-first.response.events.json", "c0005", "claude-a"],
    ["list-second.response.events.json", "c0006", "claude-b"],
    ["list-first-again.response.events.json", "c0005", "claude-a"],
  ];
  for (const [name, conversation, model] of lists) {
    const [first] = readSample(name);
    assert.deepEqual(first, new MessageList({ id: id(conversation), model }), name);
  }
});

test(`${listTitle}: an event with two or more messages in 1.1.3 gives a list, also with no conversation, and an event with one message gives its message, as before`, () => {
  const two: MessageTree[] = [
    { 1: id("a0001"), 3: 1 },
    { 1: id("b0001"), 3: 2, 7: 1 },
  ];
  assert.deepEqual(readTrees(listEvent(two)), [new MessageList({ id: id("c0001"), model: "claude-a" })]);
  assert.deepEqual(readTrees(listEvent([...two, { 1: id("a0002"), 3: 1 }])).map(summary), [["list", `conversation ${id("c0001")} claude-a`]]);
  assert.deepEqual(readTrees({ 1: { 1: { 3: two } } }), [new MessageList(undefined)]);
  assert.deepEqual(readTrees({ 1: { 1: { 2: { 1: id("c0001"), 6: { 2: "" } }, 3: two } } }), [new MessageList({ id: id("c0001") })]);
  assert.deepEqual(readTrees(listEvent([{ 1: id("b0001"), 3: 2, 7: 1 }])).map(summary), [[`conversation ${id("c0001")} claude-a`, `answer message ${id("b0001")}, end`]]);
});

test(`${listTitle}: a list with a wrong type of 1.1.2 or of the model gives the cause, and a wrong type inside a message, a group, a block or a part of a list gives no cause`, () => {
  const two: MessageTree[] = [{ 1: id("a0001") }, { 1: id("b0001") }];
  const wrongTypes: readonly (readonly [MessageTree, string])[] = [
    [{ 1: { 1: { 2: 7, 3: two } } }, "Field 1.1.2 is not a message."],
    [{ 1: { 1: { 2: [{ 1: id("c0001") }, { 1: id("c0002") }], 3: two } } }, "Field 1.1.2 has more than one value."],
    [{ 1: { 1: { 2: { 1: 7 }, 3: two } } }, "Field 1.1.2.1 is not a text."],
    [{ 1: { 1: { 2: { 1: id("c0001"), 6: { 2: 7 } }, 3: two } } }, "Field 1.1.2.6.2 is not a text."],
    [{ 1: { 1: { 2: { 1: id("c0001"), 6: 7 }, 3: two } } }, "Field 1.1.2.6 is not a message."],
  ];
  for (const [tree, cause] of wrongTypes) assert.equal(causeOf(readTrees(tree)), cause, JSON.stringify(tree));
  const list = new MessageList({ id: id("c0001"), model: "claude-a" });
  const wrongInside: readonly MessageTree[] = [
    listEvent([{ 1: 7, 3: "answer", 7: "end" }, { 1: [id("b0001"), id("b0002")] }]),
    listEvent(two, { 4: [{ 1: 7, 2: 7 }, { 1: "grp_0001" }] }),
    listEvent(two, { 5: { 1: "blk_0001", 2: "grp_0001", 9: 7, 10: { 1: "thinking" }, 40: 7 } }),
    { 1: { 1: { 1: 1, 2: { 1: id("c0001"), 6: { 2: "claude-a" } }, 3: two }, 2: { 1: "blk_0001", 2: 7, 6: 7 } } },
  ];
  for (const tree of wrongInside) assert.deepEqual(readTrees(tree), [list], JSON.stringify(tree));
});

// Ticket T37, row 3: the frames. A stream response of the type application/connect+proto has the frames of the Connect
// protocol, one after the other, with no event and no base64 (the fifth sample, F38). The class reads each frame as the
// frame of an event. The media type has no parameter and no capital letter here: the reader test has those cases.
const framesType = "application/connect+proto";
const reloadList = "reload-list.response.frames.json";

test(`${listTitle}: the frames of reload-list give the list, two events with no message, and the end of the stream, also when the bytes come one at a time`, () => {
  const body = ClaudeFixtures.body(reloadList);
  const results = readBytes(body, Number.POSITIVE_INFINITY, framesType);
  assert.deepEqual(results.map(summary), [["list", `conversation ${id("c0005")} claude-a`], [], [], ["end of the stream"]]);
  for (const pieceBytes of [1, 7, 100]) assert.deepEqual(readBytes(body, pieceBytes, framesType), results, `pieces of ${pieceBytes} bytes`);
});

test(`${listTitle}: a frame with a length of more than 4 MiB is an event over the limit of the app, as in an event stream (ticket ER28): it gives the TooLargeEvent, and nothing after it; bytes that are not a complete frame give nothing`, () => {
  const heartbeat = ProtobufBytes.frame(0, MessageTreeBytes.message({ 1: { 6: { 1: 4 } } }));
  // The flag 0, and a length of 4 MiB and one byte. The message does not come.
  const tooLong = new Uint8Array([0, 0x00, 0x40, 0x00, 0x01]);
  const results = readBytes(ProtobufBytes.frames(heartbeat, tooLong, heartbeat, heartbeat), Number.POSITIVE_INFINITY, framesType);
  assert.deepEqual(results.map(summary), [[], ["too large"]]);
  for (const end of [heartbeat.subarray(0, 3), heartbeat.subarray(0, heartbeat.length - 1)]) {
    assert.deepEqual(readBytes(ProtobufBytes.frames(heartbeat, end), 1, framesType).map(summary), [[]], `${end.length} bytes at the end`);
  }
});

test(`${listTitle}: the frames of answer-after-list, one after the other, give the same events as its event stream`, () => {
  const name = "answer-after-list.response.events.json";
  const frames = ProtobufBytes.frames(...ClaudeFixtures.framesOf(ClaudeFixtures.eventTrees(name)));
  const events = readSample(name);
  assert.ok(events.some((result) => result instanceof AnswerEvent && result.message?.end === true), "the event stream has the end of the answer");
  assert.deepEqual(readBytes(frames, Number.POSITIVE_INFINITY, framesType), events);
  assert.deepEqual(readBytes(frames, 1, framesType), events, "one byte at a time");
});

// Ticket T39, row 2: the text of a text block, and the output of a command. A block is a text block in an event when it
// has 2 in .10.1: only a text block has text of the answer in .9. A tool block with a text in .9 and with 3 in .10.1 has
// that text as its output: the output of the tool that runs a command (answer-command, the fourth sample). An output in
// .13 stays as decision 2 after T30 says: for a block with the two forms, the output is the output of .13.
const commandTitle = "The output of a command of Claude is in its tool-response line, and not in the response line";
const answerCommand = "answer-command.response.events.json";

/** The text blocks and the texts of each event of these results, in short lines: the index of the event, the block ID, if it is a text block, and its text. */
function textLines(results: readonly Result[]): string[] {
  return results.flatMap((result, index) => (result instanceof AnswerEvent ? result.blocks.flatMap((block) => textLine(index, block)) : []));
}

/** The line of `textLines()` for one block of the event `index`, or no line for a block that is not a text block and has no text. */
function textLine(index: number, { id, textBlock, text }: BlockFact): string[] {
  if (!textBlock && text === undefined) return [];
  return [`${index} ${id}${textBlock ? " text block" : ""}${text === undefined ? "" : `: ${text}`}`];
}

/** The text in .9 of each block of each event of these trees, in the form of `textLines()` with no "text block". A list of the messages has no block (ticket T37). */
function sampleTexts(trees: readonly (ProtobufTree | UnreadEvent)[]): string[] {
  type Tree = Readonly<Record<string, unknown>>;
  const list = (value: unknown): Tree[] => (value === undefined ? [] : Array.isArray(value) ? (value as Tree[]) : [value as Tree]);
  return trees.flatMap((tree, index) => {
    if ("unread" in tree) return [];
    const message = (typeof tree.compressed === "string" ? tree.message : tree) as Tree;
    const head = list(message["1"])[0]?.["1"] as Tree | undefined;
    if (list(head?.["3"]).length > 1) return [];
    return list(head?.["5"]).flatMap((block) => (typeof block["9"] === "string" ? [`${index} ${String(block["1"])}: ${block["9"]}`] : []));
  });
}

test(`${commandTitle}: the class gives the text of a block only for a block with 2 in .10.1, a text block, also with no text in .9`, () => {
  const blocks: readonly (readonly [MessageTree, readonly string[]])[] = [
    [{ 10: { 1: 2 }, 9: "Hello!" }, ["0 blk_0032 text block: Hello!"]],
    [{ 10: { 1: 2 }, 9: "" }, ["0 blk_0032 text block: "]],
    [{ 10: { 1: 2 } }, ["0 blk_0032 text block"]],
    // A block with no kind, with an empty .10, with the kind of the thinking, of the output of a command, or another kind.
    [{ 9: "Hello!" }, []],
    [{ 10: {}, 9: "Hello!" }, []],
    [{ 10: { 1: 1 }, 9: "Hello!" }, []],
    [{ 10: { 1: 3 }, 9: "Hello!" }, []],
    [{ 10: { 1: 4 }, 9: "Hello!" }, []],
    [{ 40: "run_command", 8: 2, 10: { 1: 3 }, 9: "12 note.md" }, []],
  ];
  assertBlockLines(blocks, textLines);
});

test(`${commandTitle}: in answer-command, only the text blocks give text, and the tool block of the command gives its text in .9 as its output`, () => {
  const results = readSample(answerCommand);
  assert.deepEqual(textLines(results), [
    "4 blk_0097 text block: Count the words of your last answer with a command.",
    "13 blk_0102 text block: Your last answer has 42 words, as the command counted.",
    "14 blk_0102 text block: Your last answer has 42 words, as the command counted.",
    "15 blk_0102 text block: Your last answer has 42 words, as the command counted.",
  ]);
  const command = `run_command, input "printf '%s' "$TEXT" | wc -w"`;
  assert.deepEqual(toolLines(results), ["10 blk_0101 run_command, no input, runs, no output", `11 blk_0101 ${command}, runs, no output`, `12 blk_0101 ${command}, done, output "42"`]);
});

test(`${commandTitle}: only a tool block with 3 in .10.1 and a text in .9 has that text as its output, and an output in .13 comes first`, () => {
  const done = { 40: "run_command", 8: 2 };
  const blocks: readonly (readonly [MessageTree, readonly string[]])[] = [
    [{ ...done, 9: "12 note.md", 10: { 1: 3 } }, ['0 blk_0032 run_command, no input, done, output "12 note.md"']],
    [{ 40: "run_command", 9: "12 note.md", 10: { 1: 3 } }, ['0 blk_0032 run_command, no input, runs, output "12 note.md"']],
    // An empty text is no output. A text with another kind, or with no kind, is no output.
    [{ ...done, 9: "", 10: { 1: 3 } }, ["0 blk_0032 run_command, no input, done, no output"]],
    [{ ...done, 9: "12 note.md", 10: { 1: 2 } }, ["0 blk_0032 run_command, no input, done, no output"]],
    [{ ...done, 9: "12 note.md" }, ["0 blk_0032 run_command, no input, done, no output"]],
    // The two forms: the output of .13, a list of pages or another form.
    [
      { ...done, 9: "12 note.md", 10: { 1: 3 }, 13: { 4: { 1: { 1: "Weather in Paris", 3: "https://example.com/paris" } } } },
      ['0 blk_0032 run_command, no input, done, output: "Weather in Paris" at https://example.com/paris'],
    ],
    [{ ...done, 9: "12 note.md", 10: { 1: 3 }, 13: { 13: { 1: "Example Town" } } }, ["0 blk_0032 run_command, no input, done, output of another form"]],
  ];
  assertBlockLines(blocks, toolLines);
});

// The stream samples before T39: each sample of a stream other than answer-command. Before T39, the class gave the text
// in .9 of each block. The list is fixed on purpose: a sample that comes after T39 can have the output of a command in
// .9, and then the text of before is not its text. The test of answer-command above checks the exact text of the
// output of a command.
const samplesBeforeT39 = [
  "after-list.response.events.json",
  "answer-after-break.response.events.json",
  "answer-after-list.response.events.json",
  "answer-after-load.response.events.json",
  "answer-after-model-change.response.events.json",
  "answer-after-network-change.response.events.json",
  "answer-after-reload.response.events.json",
  "answer-complete.response.events.json",
  "answer-page-read.response.events.json",
  "answer-read-page-done.response.events.json",
  "answer-reopened-conversation.response.events.json",
  "answer-stopped-with-text.response.events.json",
  "answer-stopped.response.events.json",
  "answer-thinking-and-tool.response.events.json",
  "answer-thinking-first.response.events.json",
  "answer-thinking-second.response.events.json",
  "answer-two-files.response.events.json",
  "answer-web-search.response.events.json",
  "conversation-opened.response.events.json",
  "list-first-again.response.events.json",
  "list-first.response.events.json",
  "list-second.response.events.json",
];

test(`${commandTitle}: each stream sample before T39 gives the same text as before: the text in .9 of each block that has one`, () => {
  for (const name of samplesBeforeT39) {
    assert.deepEqual(
      textLines(readSample(name)).map((line) => line.replace(" text block", "")),
      sampleTexts(ClaudeFixtures.eventTrees(name)),
      name,
    );
  }
});
