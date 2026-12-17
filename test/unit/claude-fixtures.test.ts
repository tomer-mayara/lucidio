import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type ProtobufField, ProtobufFrame, ProtobufFrameCutter, ProtobufMessage } from "../../src/lucidio-app/capture/protobuf-message.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import type { MessageTree, ProtobufTree, UnreadEvent, ValueTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures, type CompressedEvent } from "../fixtures/claude/claude-fixtures.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// Scenario: The samples of Claude have fake values only (ticket T06 of the plan of more AI products).
//   Given the files of the folder of the fixtures of Claude
//   When the check reads each file
// The samples come from the second to the fifth traffic sample of Claude (G1b, G1c, G2c and G2d). Each value in them is
// fake. The README of the folder tells the facts, and which sample comes from which recording.

/** The folder of the fixtures of Claude. */
const folder = RepositoryFolder.path("test", "fixtures", "claude");

/**
 * The name of a sample: what it is, `request` or `response`, and the form of its body. A protobuf sample ends in
 * `.message.json` (one message), `.frame.json` (a message in a frame), `.events.json` (an event stream) or
 * `.frames.json` (a response of the type `application/connect+proto`: frames, one after the other). Another sample is
 * the JSON body itself.
 */
const sampleName = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:request|response)\.(?:(?:message|frame|events|frames)\.)?json$/;

/** A protobuf sample whose body is a list: an event stream, or the frames of a response of the type `application/connect+proto`. */
const listSample = /\.(?:events|frames)\.json$/;

/** The largest field number of protobuf. */
const maxFieldNumber = 536_870_911;

/** The names of the compressions of a compressed message (rule 15). */
const compressionNames: readonly string[] = ["gzip", "zstd", "br"];

/** The sample files of the folder, in the order of their names: each file but the README and the code. */
function sampleNames(): string[] {
  assert.ok(existsSync(folder), "test/fixtures/claude/ does not exist");
  const names = readdirSync(folder)
    .filter((name) => name !== "README.md" && !name.endsWith(".ts"))
    .sort();
  assert.notEqual(names.length, 0, "test/fixtures/claude/ has no sample");
  return names;
}

/** Each file that the check reads: the samples and the README. */
function checkedNames(): string[] {
  return [...sampleNames(), "README.md"];
}

function fileText(name: string): string {
  return readFileSync(join(folder, name), "utf8");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when the object has exactly these keys. */
function hasKeys(value: Record<string, unknown>, ...keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

/**
 * Checks the form of a tree of rule 15 (see `MessageTree` and `ValueTree` in `traffic-line.ts`). Each method gives
 * the first problem, with the path of its field, or undefined.
 */
class TreeForm {
  static message(value: unknown, path: string): string | undefined {
    if (!isObject(value)) return `${path} is not a message`;
    const keys = Object.keys(value);
    if (keys.length === 0) return `${path} is an empty message: a value of 0 bytes is { "bytes": 0 }`;
    for (const key of keys) {
      const field = path === "" ? key : `${path}.${key}`;
      if (!/^[1-9]\d*$/.test(key) || Number(key) > maxFieldNumber) return `${field} is not a field number`;
      const problem = TreeForm.field(value[key], field);
      if (problem !== undefined) return problem;
    }
    return undefined;
  }

  /**
   * An event of a stream, or a frame of a response of the type `application/connect+proto`: a message, a compressed
   * message, or an item that the recorder did not read. Only such an item can be a compressed message: a frame with
   * the flag 1 comes only in a stream.
   */
  static event(value: unknown, path: string): string | undefined {
    if (isObject(value) && "unread" in value) {
      const ok = hasKeys(value, "unread", "bytes") && typeof value.unread === "string" && TreeForm.isCount(value.bytes);
      return ok ? undefined : `${path} is not { "unread": …, "bytes": … }`;
    }
    if (isObject(value) && "compressed" in value) {
      const ok = hasKeys(value, "compressed", "message") && typeof value.compressed === "string" && compressionNames.includes(value.compressed);
      return ok ? TreeForm.message(value.message, `${path}(compressed)`) : `${path} is not { "compressed": "gzip", "zstd" or "br", "message": … }`;
    }
    return TreeForm.message(value, path);
  }

  /** A field: one value, or a list of two values or more. */
  private static field(value: unknown, path: string): string | undefined {
    if (!Array.isArray(value)) return TreeForm.value(value, path);
    if (value.length < 2) return `${path} is a list of fewer than two values`;
    for (const [index, item] of value.entries()) {
      const problem = TreeForm.value(item, `${path}[${index}]`);
      if (problem !== undefined) return problem;
    }
    return undefined;
  }

  private static value(value: unknown, path: string): string | undefined {
    if (typeof value === "number") return TreeForm.isCount(value) ? undefined : `${path} is not a varint of a safe size`;
    if (typeof value === "string") return undefined;
    if (!isObject(value)) return `${path} is not a value of a tree`;
    if ("varint" in value) return hasKeys(value, "varint") && TreeForm.isLargeVarint(value.varint) ? undefined : `${path} is not a large varint`;
    if ("fixed32" in value) return TreeForm.isHex(value, "fixed32", 8) ? undefined : `${path} is not a 32-bit value`;
    if ("fixed64" in value) return TreeForm.isHex(value, "fixed64", 16) ? undefined : `${path} is not a 64-bit value`;
    if ("bytes" in value) return hasKeys(value, "bytes") && TreeForm.isCount(value.bytes) ? undefined : `${path} is not a count of bytes`;
    if ("text" in value || "message" in value) {
      if (!hasKeys(value, "text", "message") || typeof value.text !== "string") return `${path} is not two readings`;
      return TreeForm.message(value.message, `${path}(message)`);
    }
    return TreeForm.message(value, path);
  }

  private static isCount(value: unknown): boolean {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  }

  private static isLargeVarint(value: unknown): boolean {
    if (typeof value !== "string" || !/^\d+$/.test(value)) return false;
    const varint = BigInt(value);
    return varint > BigInt(Number.MAX_SAFE_INTEGER) && varint < 2n ** 64n;
  }

  private static isHex(value: Record<string, unknown>, key: string, digits: number): boolean {
    const hex = value[key];
    return hasKeys(value, key) && typeof hex === "string" && new RegExp(`^[0-9a-f]{${digits}}$`).test(hex);
  }
}

test("each JSON file and each stream file has a correct form", () => {
  for (const name of sampleNames()) {
    assert.match(name, sampleName, `${name} has no name of a sample`);
    const sample: unknown = JSON.parse(fileText(name));
    if (listSample.test(name)) {
      assert.ok(Array.isArray(sample) && sample.length > 0, `${name} is not a list of events or of frames`);
    } else {
      assert.ok(isObject(sample), `${name} is not a JSON object`);
    }
  }
});

test("each email is at example.com or example.org", () => {
  for (const name of checkedNames()) {
    for (const [email, domain] of fileText(name).matchAll(/[\w.%+-]+@([\w-]+(?:\.[\w-]+)+)/g)) {
      assert.ok(domain === "example.com" || domain === "example.org", `${name} has the email ${email}`);
    }
  }
});

test("no file has a request header, a cookie or a token", () => {
  const forbidden: readonly (readonly [string, RegExp])[] = [
    ["a header or a cookie as a JSON field", /"(?:authorization|cookie|set-cookie|x-api-key|anthropic-[\w-]+)"\s*:/i],
    ["a header line or a cookie line", /^(?:authorization|cookie|set-cookie|x-api-key):/im],
    ["a bearer token", /\bbearer\s+[\w.~+/-]+/i],
    ["a JSON web token", /\beyJ[\w-]+\.[\w-]+\.[\w-]+/],
    ["a key of Anthropic", /\bsk-ant-/i],
    ["a session key", /sessionkey/i],
    ["a run of 20 letters and digits or more, as in a token or in base64", /(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{20,}/],
  ];
  for (const name of checkedNames()) {
    const text = fileText(name);
    for (const [what, pattern] of forbidden) assert.doesNotMatch(text, pattern, `${name} has ${what}`);
  }
});

test("each protobuf sample is a tree in the form of rule 15", () => {
  for (const name of sampleNames().filter((sample) => /\.(?:message|frame|events|frames)\.json$/.test(sample))) {
    const sample: unknown = JSON.parse(fileText(name));
    const problems = Array.isArray(sample) ? sample.map((event, index) => TreeForm.event(event, `event ${index}: `)) : [TreeForm.message(sample, "")];
    assert.deepEqual(
      problems.filter((problem) => problem !== undefined),
      [],
      name,
    );
  }
});

test("the check of the form accepts a compressed message only as an event of a stream", () => {
  const compressed = { compressed: "gzip", message: { "1": "Hello" } };
  for (const name of compressionNames) assert.equal(TreeForm.event({ ...compressed, compressed: name }, ""), undefined, name);
  assert.notEqual(TreeForm.event({ ...compressed, compressed: "deflate" }, ""), undefined, "a compression that the protocol does not list");
  assert.notEqual(TreeForm.event({ ...compressed, bytes: 5 }, ""), undefined, "one more key");
  assert.notEqual(TreeForm.event({ compressed: "gzip", message: {} }, ""), undefined, "an empty message");
  assert.notEqual(TreeForm.message(compressed, ""), undefined, "a sample of one message");
  assert.notEqual(TreeForm.event({ "1": compressed }, ""), undefined, "a value of a field");
});

test("the README names each file, and the fact that it shows", () => {
  const readme = fileText("README.md");
  const rows = readme.split("\n").filter((line) => line.startsWith("|"));
  const names = sampleNames();
  for (const name of names) {
    const row = rows.find((line) => line.includes(`\`${name}\``));
    assert.ok(row !== undefined, `The README has no row for ${name}`);
    const facts = row
      .split("|")
      .map((cell) => cell.trim())
      .filter((cell) => cell !== "" && !cell.includes(`\`${name}\``));
    assert.ok(
      facts.some((cell) => cell.split(" ").length >= 4),
      `The README names ${name}, but not the fact that it shows`,
    );
  }
  for (const [, named] of readme.matchAll(/`([a-z0-9-]+\.(?:request|response)\.(?:(?:message|frame|events|frames)\.)?json)`/g)) {
    assert.ok(named !== undefined && names.includes(named), `The README names ${named}, which is not in the folder`);
  }
});

// The loader of the samples (row 2 of ticket T06). For a protobuf sample, it gives the bytes that the page sends or
// receives. Each form of a value in a tree has one meaning (T28), so the test knows the bytes of each value, and
// `ProtobufMessage` must read the bytes back to the same fields.

/** The protobuf samples with this end of the name. */
function protobufNames(end: ".message.json" | ".frame.json" | ".events.json" | ".frames.json"): string[] {
  const names = sampleNames().filter((name) => name.endsWith(end));
  assert.notEqual(names.length, 0, `No sample ends with ${end}`);
  return names;
}

/** The bytes of these hex digits. Spaces are for the person who reads the test. */
function hex(digits: string): Uint8Array {
  return new Uint8Array(Buffer.from(digits.replaceAll(" ", ""), "hex"));
}

function readMessage(bytes: Uint8Array, at: string): ProtobufMessage {
  const read = ProtobufMessage.read(bytes);
  assert.ok(read instanceof ProtobufMessage, `${at} is not a message: ${"cause" in read ? read.cause : ""}`);
  return read;
}

function readFrame(bytes: Uint8Array, at: string): ProtobufFrame {
  const read = ProtobufFrame.read(bytes);
  assert.ok(read instanceof ProtobufFrame, `${at} is not a frame: ${"cause" in read ? read.cause : ""}`);
  return read;
}

function isUnread(event: ProtobufTree | UnreadEvent): event is UnreadEvent {
  return "unread" in event;
}

function isCompressed(event: ProtobufTree | UnreadEvent): event is CompressedEvent {
  return "compressed" in event;
}

/** Checks that the message has the fields of the tree and no other field, in the order of the field numbers. */
function assertSameFields(message: ProtobufMessage, tree: MessageTree, at: string): void {
  const numbers = Object.keys(tree).map(Number);
  assert.deepEqual([...new Set(message.fields.map((field) => field.number))], numbers, `${at}: the field numbers`);
  for (const number of numbers) {
    const value = tree[number];
    const values: readonly ValueTree[] = value === undefined ? [] : Array.isArray(value) ? value : [value];
    const fields = message.field(number);
    assert.equal(fields.length, values.length, `${at}.${number}: the count of values`);
    values.forEach((item, index) => assertSameValue(fields[index], item, `${at}.${number}`));
  }
}

/** Checks one value of a field against its form in the tree. */
function assertSameValue(field: ProtobufField | undefined, value: ValueTree, at: string): void {
  assert.ok(field !== undefined, `${at}: no field`);
  const { number } = field;
  if (typeof value === "number") return assert.deepEqual(field, { number, wireType: "varint", varint: BigInt(value) }, at);
  if (typeof value === "string") {
    assert.equal(field.wireType === "length" ? ProtobufMessage.text(field.bytes) : undefined, value, at);
    return;
  }
  if ("varint" in value && typeof value.varint === "string") return assert.deepEqual(field, { number, wireType: "varint", varint: BigInt(value.varint) }, at);
  if ("fixed32" in value && typeof value.fixed32 === "string") return assert.deepEqual(field, { number, wireType: "fixed32", bytes: hex(value.fixed32) }, at);
  if ("fixed64" in value && typeof value.fixed64 === "string") return assert.deepEqual(field, { number, wireType: "fixed64", bytes: hex(value.fixed64) }, at);
  assert.equal(field.wireType, "length", at);
  if (field.wireType !== "length") return;
  if ("bytes" in value && typeof value.bytes === "number") return assert.equal(field.bytes.length, value.bytes, at);
  assert.ok(!("text" in value && "message" in value), `${at} has two readings`);
  assertSameFields(readMessage(field.bytes, at), value as MessageTree, at);
}

/** The frame of one event of a stream: a `data` line with base64 of the frame, and the empty line at its end. */
function eventFrame(event: string | undefined, at: string): ProtobufFrame {
  const data = event === undefined ? undefined : /^data: ([A-Za-z0-9+/]+=*)\n\n$/.exec(event)?.[1];
  assert.ok(data !== undefined, `${at} is not one data line`);
  return readFrame(new Uint8Array(Buffer.from(data, "base64")), at);
}

/** Checks that a frame has the flag 1, and that its message has the fields of the tree after the removal of the compression that the tree names. */
function assertCompressedFrame(frame: ProtobufFrame, tree: CompressedEvent, at: string): void {
  assert.equal(frame.flag, 1, `${at}: the flag`);
  const removed = new ZlibMessageCompression().remove(frame.message);
  assert.ok("compression" in removed, `${at}: no compression gives bytes`);
  assert.equal(removed.compression, tree.compressed, `${at}: the compression`);
  assertSameFields(readMessage(removed.bytes, at), tree.message, at);
}

/**
 * Checks a frame of a stream against its item in the sample: a message in a frame with the flag 0, a compressed
 * message in a frame with the flag 1, or a frame that the recorder did not read, with its flag and its count of bytes.
 */
function assertFrameOfTree(frame: ProtobufFrame | undefined, tree: ProtobufTree | UnreadEvent, at: string): void {
  assert.ok(frame !== undefined, `${at}: no frame`);
  if (isUnread(tree)) {
    assert.equal(`frame flag ${frame.flag}`, tree.unread, at);
    assert.equal(frame.message.length, tree.bytes, at);
  } else if (isCompressed(tree)) {
    assertCompressedFrame(frame, tree, at);
  } else {
    assert.equal(frame.flag, 0, at);
    assertSameFields(readMessage(frame.message, at), tree, at);
  }
}

/**
 * The frames of a body of the type `application/connect+proto`, as the class of the app cuts them (ticket T40). The
 * body must be only complete frames.
 */
function connectFrames(body: Uint8Array, at: string): ProtobufFrame[] {
  const cutter = new ProtobufFrameCutter();
  const frames = cutter.push(body).map((bytes, index) => readFrame(bytes, `${at}, frame ${index}`));
  assert.equal(cutter.stopped, false, `${at}: a frame has a length of more than 4 MiB`);
  assert.equal(cutter.incompleteBytes, 0, `${at}: the body ends with bytes that are not a complete frame`);
  return frames;
}

/** The trees of a stream sample: one for each event of an event stream, or one for each frame of a response of the type `application/connect+proto`. */
function streamTrees(name: string): (ProtobufTree | UnreadEvent)[] {
  return name.endsWith(".frames.json") ? ClaudeFixtures.frameTrees(name) : ClaudeFixtures.eventTrees(name);
}

/**
 * Checks each item of a stream sample against its frame in the body that the loader gives, in their order, and gives
 * the items. For an event stream, each event is one `data` line with base64 of a frame. For a response of the type
 * `application/connect+proto`, the body is the frames, one after the other, with nothing between them.
 */
function assertStreamItems(name: string): (ProtobufTree | UnreadEvent)[] {
  const trees = streamTrees(name);
  const frames = name.endsWith(".frames.json")
    ? connectFrames(ClaudeFixtures.body(name), name)
    : ClaudeFixtures.events(name).map((event, index) => eventFrame(event, `${name}, event ${index}`));
  assert.equal(frames.length, trees.length, `${name}: the count of the events or of the frames`);
  trees.forEach((tree, index) => assertFrameOfTree(frames[index], tree, `${name}, item ${index}`));
  return trees;
}

test("the loader gives the text of each sample by its name", () => {
  for (const name of sampleNames()) assert.equal(ClaudeFixtures.text(name), fileText(name), name);
});

test("the bytes of a tree have each form of a value, in the order of the field numbers", () => {
  const bytes = MessageTreeBytes.message({
    "1": 150,
    "2": { fixed64: "0102030405060708" },
    "3": "abc",
    "4": { fixed32: "0a0b0c0d" },
    "5": { varint: "18446744073709551615" },
    "6": { "1": 1 },
    "7": { bytes: 2 },
    "8": [1, 2],
  });

  assert.deepEqual(
    bytes,
    hex("08 96 01   11 01 02 03 04 05 06 07 08   1a 03 61 62 63   25 0a 0b 0c 0d   28 ff ff ff ff ff ff ff ff ff 01   32 02 08 01   3a 02 00 00   40 01 40 02"),
  );
});

test("the loader refuses a value with two readings, because a sample has one reading of each value", () => {
  assert.throws(() => MessageTreeBytes.message({ "1": { text: "a", message: { "1": 1 } } }), /two readings/);
});

test("for each sample of one message, ProtobufMessage reads the bytes of the loader back to the same fields", () => {
  for (const name of protobufNames(".message.json")) {
    assertSameFields(readMessage(ClaudeFixtures.body(name), name), ClaudeFixtures.tree(name), name);
  }
});

test("for each sample of a frame, the loader gives a frame with the flag 0, and its message has the same fields", () => {
  for (const name of protobufNames(".frame.json")) {
    const frame = readFrame(ClaudeFixtures.body(name), name);
    assert.equal(frame.flag, 0, name);
    assertSameFields(readMessage(frame.message, name), ClaudeFixtures.tree(name), name);
  }
});

test("for each stream sample, the loader gives each event as a data line with base64 of a frame, with the same fields", () => {
  for (const name of protobufNames(".events.json")) {
    const trees = ClaudeFixtures.eventTrees(name);
    const events = ClaudeFixtures.events(name);
    assert.equal(events.length, trees.length, name);
    assert.equal(ClaudeFixtures.stream(name), events.join(""), name);
    for (const [index, event] of events.entries()) {
      const at = `${name}, event ${index}`;
      const tree = trees[index];
      assert.ok(tree !== undefined, at);
      assertFrameOfTree(eventFrame(event, at), tree, at);
    }
  }
});

test("for each sample of a response of the type application/connect+proto, the loader gives its frames one after the other, with the same fields", () => {
  for (const name of protobufNames(".frames.json")) assertStreamItems(name);
});

// Scenario: A sample of a compressed message gives a compressed frame (ticket T30 of the plan of more AI products).
//   Given a stream sample with an event that names the compression "gzip"
//   When the loader gives the events of the stream
//   Then the frame of that event has the flag 1
//   And the message of the frame has the fields of the tree, after the removal of gzip
// The third sample of Claude (G1c) has only gzip.
test("a sample of a compressed message gives a compressed frame", () => {
  const name = "answer-complete.response.events.json";
  const trees = ClaudeFixtures.eventTrees(name);
  const index = trees.findIndex((tree) => isCompressed(tree) && tree.compressed === "gzip");
  const tree = trees[index];
  assert.ok(tree !== undefined && isCompressed(tree), `${name} has no event that names the compression "gzip"`);

  const at = `${name}, event ${index}`;
  assertCompressedFrame(eventFrame(ClaudeFixtures.events(name)[index], at), tree, at);
});

// Scenario: The samples of the fourth sample have each event of their streams (ticket T35 of the plan of more AI
// products).
//   Given the stream samples of the fourth sample
//   When the loader gives the events of each stream
//   Then each event has a tree
//   And one event of a stream of the opened conversation has more than one message
// The fourth sample of Claude (G2c) has no event with more than one message, so this test does not have the last step.
// At the load of the page, the page opened the stream of the conversation with a response of the media type
// `application/connect+proto`, and the recorder kept only its size. The README tells it.

/** The stream samples of the fourth sample (G2c), in the order of its steps. */
const fourthSampleStreams: readonly string[] = [
  "answer-thinking-first.response.events.json",
  "answer-thinking-second.response.events.json",
  "answer-read-page-done.response.events.json",
  "answer-two-files.response.events.json",
  "answer-after-load.response.events.json",
  "answer-after-break.response.events.json",
  "answer-command.response.events.json",
];

test("the samples of the fourth sample have each event of their streams", () => {
  for (const name of fourthSampleStreams) {
    const trees = ClaudeFixtures.eventTrees(name);
    const events = ClaudeFixtures.events(name);
    assert.equal(events.length, trees.length, name);
    for (const [index, tree] of trees.entries()) {
      const at = `${name}, event ${index}`;
      const frame = eventFrame(events[index], at);
      if (isUnread(tree)) {
        // The end of a stream: a frame with the flag 2 has no message, and the recorder does not read it.
        assert.equal(tree.unread, "frame flag 2", `${at} has no tree`);
        assert.equal(index, trees.length - 1, `${at}: only the last event of a stream can be its end`);
        assert.equal(frame.flag, 2, at);
      } else {
        assert.ok(frame.flag === 0 || frame.flag === 1, `${at}: the flag ${frame.flag}`);
      }
    }
  }
});

// Scenario: The samples of the fifth sample have each message of their streams (ticket T41 of the plan of more AI
// products).
//   Given the stream samples of the fifth sample
//   When the loader gives the body of each stream
//   Then each event and each frame that the recorder read has a tree
//   And a sample of the type "application/connect+proto" gives the bytes of its frames, one after the other
// The fifth sample of Claude (G2d) has seven samples of an event stream, and one sample of a response of the type
// `application/connect+proto` (`.frames.json`). The class of the app that cuts such a body into frames (ticket T40)
// reads the body of the loader back to the frames of the sample. The README tells the facts.

/** The stream samples of the fifth sample (G2d), in the order of its steps. */
const fifthSampleStreams: readonly string[] = [
  "list-first.response.events.json",
  "after-list.response.events.json",
  "list-second.response.events.json",
  "list-first-again.response.events.json",
  "answer-after-list.response.events.json",
  "reload-list.response.frames.json",
  "answer-after-reload.response.events.json",
  "answer-after-network-change.response.events.json",
];

test("the samples of the fifth sample have each message of their streams", () => {
  assert.ok(
    fifthSampleStreams.some((name) => name.endsWith(".frames.json")),
    'No sample of the fifth sample has the type "application/connect+proto"',
  );
  for (const name of fifthSampleStreams) {
    // Each item of the sample is a frame of the body of the loader, in the same order (assertStreamItems). Only the
    // end of a stream has no tree: the message of a frame with the flag 2 is JSON, and the recorder does not read it.
    const trees = assertStreamItems(name);
    for (const [index, tree] of trees.entries()) {
      if (!isUnread(tree)) continue;
      assert.equal(tree.unread, "frame flag 2", `${name}, item ${index} has no tree`);
      assert.equal(index, trees.length - 1, `${name}, item ${index}: only the last item of a stream can be its end`);
    }
  }
});

/** The tree of the message of an item of a stream sample, after the removal of a compression. Undefined for an item that the recorder did not read. */
function messageOf(item: ProtobufTree | UnreadEvent): MessageTree | undefined {
  if (isUnread(item)) return undefined;
  return isCompressed(item) ? item.message : item;
}

/** The field at this path of a message tree, for example ["1", "1", "3"]. A list stays a list. */
function fieldAt(tree: MessageTree | undefined, path: readonly string[]): ValueTree | readonly ValueTree[] | undefined {
  let value: ValueTree | readonly ValueTree[] | undefined = tree;
  for (const key of path) {
    if (value === undefined || typeof value !== "object" || Array.isArray(value)) return undefined;
    value = (value as MessageTree)[key];
  }
  return value;
}

// The README of the fixtures, "The fifth sample (G2d)": when the page opens a conversation, the stream lists each
// message of the conversation in one event. That event has 1 in `1.1.1`. No other event of the fifth sample has more
// than one message, or `1.1.1`.
test("in the fifth sample, a stream that lists the messages of a conversation has them in one event, with 1 in 1.1.1", () => {
  const lists = ["list-first.response.events.json", "list-second.response.events.json", "list-first-again.response.events.json", "reload-list.response.frames.json"];
  for (const name of fifthSampleStreams) {
    const listing = streamTrees(name)
      .map(messageOf)
      .map((tree, index) => ({ index, messages: fieldAt(tree, ["1", "1", "3"]), marker: fieldAt(tree, ["1", "1", "1"]) }))
      .filter(({ messages, marker }) => (Array.isArray(messages) && messages.length > 1) || marker !== undefined);
    if (!lists.includes(name)) {
      assert.deepEqual(listing, [], `${name} lists messages`);
      continue;
    }
    assert.equal(listing.length, 1, `${name}: the count of the events that list messages`);
    const [list] = listing;
    assert.ok(list !== undefined && Array.isArray(list.messages) && list.messages.length > 1, `${name}: the list has fewer than two messages`);
    assert.equal(list.marker, 1, `${name}: 1.1.1 of the list`);
  }
});
