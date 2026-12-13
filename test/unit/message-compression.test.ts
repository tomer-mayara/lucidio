import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import { ConnectCompressions } from "../fixtures/connect-compressions.ts";

// The class removes the compression of the message of a frame with the flag 1 (plan of more AI products, rule 15, ticket
// T29). The test compresses each message with node:zlib. The test runs in Node.js and in Bun. All values are test values.

const compression = new ZlibMessageCompression();
const message = new TextEncoder().encode("a test message with a test text ".repeat(8));
const fourMebibytes = 4 * 1_048_576;
const compressions = ConnectCompressions.all;

test("removes gzip, zstd and brotli from the bytes of a message, and names the compression: gzip, zstd or br", () => {
  for (const { name, compress } of compressions) {
    assert.deepEqual(compression.remove(compress(message)), { compression: name, bytes: message }, name);
  }
});

test("the bytes of a message have their own memory, so they hold no bytes of another message", () => {
  // In Node.js and Electron, node:zlib can give a small message as a view of memory that it shares with other messages.
  for (const { name, compress } of compressions) {
    const removed = compression.remove(compress(message));
    assert.ok("bytes" in removed, name);
    assert.deepEqual({ offset: removed.bytes.byteOffset, memory: removed.bytes.buffer.byteLength }, { offset: 0, memory: message.length }, name);
  }
});

test("a message of exactly 4 MiB after the removal is not too large", () => {
  const large = new Uint8Array(fourMebibytes).fill(0x61);
  for (const { name, compress } of compressions) {
    const removed = compression.remove(compress(large));
    assert.ok("bytes" in removed, name);
    assert.deepEqual([removed.compression, removed.bytes.length], [name, fourMebibytes], name);
  }
});

test("a message of more than 4 MiB after the removal gives a cause, and the class does not try the next compression", () => {
  const tooLarge = new Uint8Array(fourMebibytes + 1).fill(0x61);
  for (const { name, compress } of compressions) {
    // The next compression would give the cause of bytes with none of the three compressions.
    assert.deepEqual(compression.remove(compress(tooLarge)), { cause: "message larger than 4 MiB" }, name);
  }
});

test("bytes with none of the three compressions give a cause: a message with no compression, a part of a gzip header, a gzip message with a byte changed, and 0 bytes", () => {
  const changed = gzipSync(message);
  changed[changed.length - 5] = (changed.at(-5) ?? 0) ^ 0xff;
  const cases = [
    { name: "a message with no compression", bytes: Uint8Array.of(0x0a, 0x05, 0x48, 0x65, 0x6c, 0x6c, 0x6f) },
    { name: "a part of a gzip header", bytes: Uint8Array.of(0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00) },
    { name: "a gzip message with a byte of its check value changed", bytes: changed },
    // Bun gives a message of 0 bytes for 0 bytes of zstd, and Node.js gives an error. The class gives the same cause in the two.
    { name: "0 bytes", bytes: new Uint8Array(0) },
  ];
  for (const { name, bytes } of cases) {
    assert.deepEqual(compression.remove(bytes), { cause: "bytes not gzip, zstd or br" }, name);
  }
});
