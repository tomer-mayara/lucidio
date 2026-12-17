import assert from "node:assert/strict";
import { test } from "node:test";
import { ProtobufFrame, ProtobufFrameCutter, ProtobufMessage } from "../../src/lucidio-app/capture/protobuf-message.ts";

// The fields of a protobuf message, from its bytes (plan of more AI products,
// rule 15, ticket T28). The bytes are written here in hex, so that the test
// does not use the code that it checks. All values are test values.

/** The bytes of these hex digits. Spaces are for the person who reads the test. */
function hex(digits: string): Uint8Array {
  const clean = digits.replaceAll(" ", "");
  return Uint8Array.from({ length: clean.length / 2 }, (_, index) => Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16));
}

/** The message of these bytes. Fails the test when the bytes are not a correct message. */
function message(bytes: Uint8Array): ProtobufMessage {
  const read = ProtobufMessage.read(bytes);
  assert.ok(read instanceof ProtobufMessage, `not a message: ${"cause" in read ? read.cause : ""}`);
  return read;
}

test("reads each field of a message in its order: a varint, a 64-bit value, a value with a length and a 32-bit value", () => {
  const read = message(hex("08 96 01   11 01 02 03 04 05 06 07 08   1a 03 61 62 63   25 0a 0b 0c 0d"));

  assert.deepEqual(read.fields, [
    { number: 1, wireType: "varint", varint: 150n },
    { number: 2, wireType: "fixed64", bytes: hex("01 02 03 04 05 06 07 08") },
    { number: 3, wireType: "length", bytes: hex("61 62 63") },
    { number: 4, wireType: "fixed32", bytes: hex("0a 0b 0c 0d") },
  ]);
});

test("the bytes of a value are a part of the bytes of the message, so their offset gives the place of the value", () => {
  const bytes = hex("08 96 01   1a 03 61 62 63   11 01 02 03 04 05 06 07 08");
  const [, text, fixed64] = message(bytes).fields;
  assert.ok(text?.wireType === "length" && fixed64?.wireType === "fixed64");

  for (const [value, offset] of [
    [text.bytes, 5],
    [fixed64.bytes, 9],
  ] as const) {
    assert.equal(value.buffer, bytes.buffer);
    assert.equal(value.byteOffset - bytes.byteOffset, offset);
  }
});

test("gives a field by its number, with each value of a field that occurs more than one time, in the order of the message", () => {
  const read = message(hex("08 01   10 02   08 03"));

  assert.deepEqual(read.field(1), [
    { number: 1, wireType: "varint", varint: 1n },
    { number: 1, wireType: "varint", varint: 3n },
  ]);
  assert.deepEqual(read.field(2), [{ number: 2, wireType: "varint", varint: 2n }]);
  assert.deepEqual(read.field(5), []);
});

test("gives a varint as a bigint, so a varint of 10 bytes is exact", () => {
  const read = message(hex("08 ff ff ff ff ff ff ff ff ff 01"));

  assert.deepEqual(read.field(1), [{ number: 1, wireType: "varint", varint: 18_446_744_073_709_551_615n }]);
});

test("a message of 0 bytes is a correct message with no field", () => {
  assert.deepEqual(message(new Uint8Array(0)).fields, []);
});

test("a correct message has the field numbers from 1 to 536870911, a tag of 5 bytes or fewer, and a varint of 10 bytes or fewer and 64 bits or fewer", () => {
  // The largest field number, with wire type 0, is the tag f8 ff ff ff 0f.
  assert.deepEqual(message(hex("f8 ff ff ff 0f 00")).fields, [{ number: 536_870_911, wireType: "varint", varint: 0n }]);
  // A tag of 5 bytes, for field 1, with wire type 0.
  assert.deepEqual(message(hex("88 80 80 80 00 01")).fields, [{ number: 1, wireType: "varint", varint: 1n }]);
});

test("bytes that are not a correct message give a cause and no field", () => {
  const cases: readonly { readonly name: string; readonly bytes: string; readonly cause: string }[] = [
    { name: "field number 0", bytes: "00 00", cause: "field number not from 1 to 536870911" },
    { name: "field number 536870912", bytes: "80 80 80 80 10 00", cause: "field number not from 1 to 536870911" },
    { name: "wire type 3", bytes: "0b", cause: "wire type not 0, 1, 2 or 5" },
    { name: "wire type 4", bytes: "0c", cause: "wire type not 0, 1, 2 or 5" },
    { name: "wire type 6", bytes: "0e 00", cause: "wire type not 0, 1, 2 or 5" },
    { name: "wire type 7", bytes: "0f 00", cause: "wire type not 0, 1, 2 or 5" },
    { name: "a tag of 6 bytes", bytes: "88 80 80 80 80 00 01", cause: "tag longer than 5 bytes" },
    { name: "a varint of 11 bytes", bytes: "08 ff ff ff ff ff ff ff ff ff ff 01", cause: "varint longer than 10 bytes" },
    { name: "a tag that the bytes cut", bytes: "08 01 88", cause: "value past the end" },
    { name: "a varint that the bytes cut", bytes: "08 ff", cause: "value past the end" },
    { name: "a 64-bit value that the bytes cut", bytes: "09 01 02 03 04 05 06 07", cause: "value past the end" },
    { name: "a 32-bit value that the bytes cut", bytes: "0d 01 02 03", cause: "value past the end" },
    { name: "a value with a length that the bytes cut", bytes: "0a 05 61 62 63 64", cause: "value past the end" },
    { name: "a length of 2^64 - 1", bytes: "0a ff ff ff ff ff ff ff ff ff 01 61", cause: "value past the end" },
    { name: "a varint of 10 bytes larger than 64 bits", bytes: "08 ff ff ff ff ff ff ff ff ff 7f", cause: "varint larger than 64 bits" },
    { name: "a varint of 2^64", bytes: "08 80 80 80 80 80 80 80 80 80 02", cause: "varint larger than 64 bits" },
    { name: "a length of 10 bytes larger than 64 bits", bytes: "0a ff ff ff ff ff ff ff ff ff 7f 61", cause: "varint larger than 64 bits" },
    { name: "a frame", bytes: "00 00 00 00 02 08 01", cause: "field number not from 1 to 536870911" },
    { name: "a frame with the flag 1", bytes: "01 00 00 00 02 08 01", cause: "field number not from 1 to 536870911" },
    { name: "bytes that start with zeros", bytes: "00 08 01", cause: "field number not from 1 to 536870911" },
  ];
  for (const { name, bytes, cause } of cases) {
    const read = ProtobufMessage.read(hex(bytes));
    assert.ok(!(read instanceof ProtobufMessage), name);
    assert.deepEqual(read, { cause }, name);
  }
});

test("a value with a length is text when its bytes are UTF-8 text with no control character other than a tab and the end of a line", () => {
  const texts: readonly { readonly bytes: string; readonly text: string }[] = [
    { bytes: "48 65 6c 6c 6f", text: "Hello" },
    { bytes: "63 61 66 c3 a9", text: "café" },
    { bytes: "61 09 62 0a 63 0d 0a", text: "a\tb\nc\r\n" },
    // The byte order mark stays, so that the text has each byte of the value.
    { bytes: "ef bb bf 41", text: "\uFEFFA" },
    { bytes: "", text: "" },
  ];
  for (const { bytes, text } of texts) assert.equal(ProtobufMessage.text(hex(bytes)), text, bytes);

  const notText = ["ff", "63 61 66 c3", "c0 80", "ed a0 80", "61 00 62", "01", "1b 5b 6d", "0b", "0c", "7f", "c2 80", "c2 9f"];
  for (const bytes of notText) assert.equal(ProtobufMessage.text(hex(bytes)), undefined, bytes);
});

test("a value with a length is a message when all of its bytes parse as a message, and the text en-US has the two readings", () => {
  const enUs = hex("65 6e 2d 55 53");

  assert.equal(ProtobufMessage.text(enUs), "en-US");
  assert.deepEqual(message(enUs).fields, [{ number: 12, wireType: "fixed32", bytes: hex("6e 2d 55 53") }]);
  assert.deepEqual(ProtobufMessage.read(hex("48 65 6c 6c 6f")), { cause: "wire type not 0, 1, 2 or 5" }, "the text Hello is not a message");
});

test("ProtobufFrame gives the flag and the message of a frame: 1 flag byte, 4 bytes of length and the message", () => {
  const cases: readonly { readonly bytes: string; readonly flag: number; readonly message: string }[] = [
    { bytes: "00 00 00 00 02 08 01", flag: 0, message: "08 01" },
    { bytes: "02 00 00 00 02 7b 7d", flag: 2, message: "7b 7d" },
    { bytes: "01 00 00 00 00", flag: 1, message: "" },
  ];
  for (const { bytes, flag, message: expected } of cases) {
    const frame = ProtobufFrame.read(hex(bytes));
    assert.ok(frame instanceof ProtobufFrame, bytes);
    assert.deepEqual({ flag: frame.flag, message: frame.message }, { flag, message: hex(expected) }, bytes);
  }
});

test("ProtobufFrame tells if its message is compressed and if the frame ends a stream, from the first and the second bit of the flag, and if the flag has another bit (ticket T29)", () => {
  const cases: readonly { readonly flag: number; readonly compressed: boolean; readonly endsStream: boolean; readonly unknownFlag: boolean }[] = [
    { flag: 0, compressed: false, endsStream: false, unknownFlag: false },
    { flag: 1, compressed: true, endsStream: false, unknownFlag: false },
    { flag: 2, compressed: false, endsStream: true, unknownFlag: false },
    { flag: 3, compressed: true, endsStream: true, unknownFlag: false },
    { flag: 4, compressed: false, endsStream: false, unknownFlag: true },
    { flag: 0x81, compressed: true, endsStream: false, unknownFlag: true },
  ];
  for (const { flag, ...expected } of cases) {
    const frame = ProtobufFrame.read(Uint8Array.of(flag, 0x00, 0x00, 0x00, 0x00));
    assert.ok(frame instanceof ProtobufFrame, String(flag));
    assert.deepEqual({ compressed: frame.compressed, endsStream: frame.endsStream, unknownFlag: frame.unknownFlag }, expected, String(flag));
  }
});

test("a frame whose length is not the count of its bytes, or with fewer than 5 bytes, gives a cause", () => {
  const cases: readonly { readonly bytes: string; readonly cause: string }[] = [
    { bytes: "00 00 00 00 03 08 01", cause: "frame length not the count of its bytes" },
    { bytes: "00 00 00 00 01 08 01", cause: "frame length not the count of its bytes" },
    { bytes: "00 ff ff ff ff 08 01", cause: "frame length not the count of its bytes" },
    { bytes: "00 00 00 00", cause: "frame shorter than 5 bytes" },
    { bytes: "", cause: "frame shorter than 5 bytes" },
  ];
  for (const { bytes, cause } of cases) assert.deepEqual(ProtobufFrame.read(hex(bytes)), { cause }, bytes);
});

// The frames of a body of the type application/connect+proto, from the pieces of its bytes (plan of more AI products,
// rule 15, ticket T40).

/** The bytes of each frame that the cutter gives for these pieces, as hex digits, and the count of the bytes that are not a complete frame. */
function cut(...pieces: readonly string[]): { readonly frames: string[]; readonly incompleteBytes: number } {
  const cutter = new ProtobufFrameCutter();
  const frames = pieces.flatMap((piece) => cutter.push(hex(piece)));
  return { frames: frames.map((frame) => Array.from(frame, (byte) => byte.toString(16).padStart(2, "0")).join(" ")), incompleteBytes: cutter.incompleteBytes };
}

test("ProtobufFrameCutter cuts one piece into its frames, with the flag and the length of each frame: one frame, two frames, and a frame with a message of 0 bytes", () => {
  assert.deepEqual(cut("00 00 00 00 02 08 01"), { frames: ["00 00 00 00 02 08 01"], incompleteBytes: 0 });
  assert.deepEqual(cut("00 00 00 00 02 08 01 02 00 00 00 02 7b 7d"), { frames: ["00 00 00 00 02 08 01", "02 00 00 00 02 7b 7d"], incompleteBytes: 0 });
  assert.deepEqual(cut("01 00 00 00 00"), { frames: ["01 00 00 00 00"], incompleteBytes: 0 });
});

test("ProtobufFrameCutter reads no flag: it gives a frame with each flag", () => {
  assert.deepEqual(cut("ff 00 00 00 01 0b 05 00 00 00 00"), { frames: ["ff 00 00 00 01 0b", "05 00 00 00 00"], incompleteBytes: 0 });
});

test("ProtobufFrameCutter gives a frame in two pieces when the cut is in the first 5 bytes of the frame, or in its message", () => {
  const body = "00 00 00 00 02 08 01 00 00 00 00 03 10 96 01".split(" ");
  // Each cut: before the first byte, in the 5 first bytes of the two frames, in the two messages, and after the last byte.
  for (let at = 0; at <= body.length; at += 1) {
    const pieces = [body.slice(0, at).join(" "), body.slice(at).join(" ")];
    assert.deepEqual(cut(...pieces), { frames: ["00 00 00 00 02 08 01", "00 00 00 00 03 10 96 01"], incompleteBytes: 0 }, `cut at ${at}`);
  }

  const cutter = new ProtobufFrameCutter();
  assert.deepEqual(cutter.push(hex("00 00 00")), [], "the first 3 bytes of a frame");
  assert.deepEqual(cutter.push(hex("00 02 08")), [], "the length and a part of the message");
  assert.deepEqual(cutter.push(hex("01 00")), [hex("00 00 00 00 02 08 01")], "the end of the message, and the first byte of the next frame");
});

test("at the end of the body, ProtobufFrameCutter gives the count of the bytes that are not a complete frame", () => {
  assert.deepEqual(cut(""), { frames: [], incompleteBytes: 0 });
  assert.deepEqual(cut("00 00"), { frames: [], incompleteBytes: 2 });
  assert.deepEqual(cut("00 00 00 00 02 08 01 00 00 00", "00 05 08 01"), { frames: ["00 00 00 00 02 08 01"], incompleteBytes: 7 });
});

test("ProtobufFrameCutter keeps at most 4 MiB of the message of a frame that is not complete: a frame with a longer length stops it, and it gives no later frame", () => {
  const mebibytes4 = 4 * 1_048_576;
  const longest = new ProtobufFrameCutter();
  assert.deepEqual(longest.push(hex("00 00 40 00 00")), []);
  const [frame] = longest.push(new Uint8Array(mebibytes4));
  assert.deepEqual({ frameBytes: frame?.length, stopped: longest.stopped }, { frameBytes: mebibytes4 + 5, stopped: false });

  const cutter = new ProtobufFrameCutter();
  assert.deepEqual(cutter.push(hex("00 00 00 00 02 08 01 00 00 40 00 01 08")), [hex("00 00 00 00 02 08 01")]);
  assert.equal(cutter.stopped, true);
  assert.deepEqual(cutter.push(hex("00 00 00 00 02 08 01")), [], "a correct frame after the stop");
  assert.equal(cutter.incompleteBytes, 0, "the cutter keeps no byte after the stop");
});

test("The recorder has a limit of memory: after each piece, ProtobufFrameCutter keeps only the bytes after the last complete frame, in buffers of their size, also when a piece is a part of a larger buffer", () => {
  const mebibyte = 1_048_576;
  // 32 frames of 1 MiB with a message of zeros, and the first byte of the next frame, in one buffer of 33,554,433 bytes.
  const piece = new Uint8Array(32 * mebibyte + 1);
  for (let start = 0; start < 32 * mebibyte; start += mebibyte) piece.set(hex("00 00 0f ff fb"), start);
  const cutter = new ProtobufFrameCutter();

  assert.equal(cutter.push(piece).length, 32);
  assert.deepEqual({ incompleteBytes: cutter.incompleteBytes, bufferBytes: cutter.bufferBytes }, { incompleteBytes: 1, bufferBytes: 1 }, "1 byte of the next frame");

  // The next 2 bytes of the frame, as a part of a buffer of 1 MiB.
  const larger = new Uint8Array(mebibyte);
  larger.set(hex("00 00 00 64"));
  assert.deepEqual(cutter.push(larger.subarray(0, 2)), []);
  assert.deepEqual({ incompleteBytes: cutter.incompleteBytes, bufferBytes: cutter.bufferBytes }, { incompleteBytes: 3, bufferBytes: 3 }, "3 bytes of the next frame");

  // The rest of the first 5 bytes, and 50 bytes of the message of 100 bytes.
  assert.deepEqual(cutter.push(larger.subarray(2, 54)), []);
  assert.deepEqual({ incompleteBytes: cutter.incompleteBytes, bufferBytes: cutter.bufferBytes }, { incompleteBytes: 55, bufferBytes: 55 }, "55 bytes of the next frame");

  const [frame] = cutter.push(larger.subarray(54, 104));
  assert.deepEqual(frame, hex(`00 00 00 00 64 ${"00 ".repeat(100).trim()}`));
  assert.deepEqual({ incompleteBytes: cutter.incompleteBytes, bufferBytes: cutter.bufferBytes }, { incompleteBytes: 0, bufferBytes: 0 }, "no byte after the frame");
});
