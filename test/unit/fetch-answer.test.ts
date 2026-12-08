import assert from "node:assert/strict";
import { test } from "node:test";
import { FetchAnswer } from "../../src/lucidio-app/audit-log/log-transport.ts";

/** The most bytes of a body of a 200 that the transport reads. */
const mostBodyBytes = 64 * 1024;

/** A body that gives `bytes` in parts of `partSize` bytes, and tells if a reader cancelled it. */
function streamOf(bytes: Uint8Array, partSize: number): { readonly stream: ReadableStream<Uint8Array>; readonly cancelled: () => boolean } {
  let cancelled = false;
  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + partSize));
      offset += partSize;
    },
    cancel() {
      cancelled = true;
    },
  });
  return { stream, cancelled: () => cancelled };
}

/** The UTF-8 bytes of a text of `byteCount` bytes, with characters of 2 bytes, and a last space when `byteCount` is odd. */
function textOfBytes(byteCount: number): string {
  return "é".repeat(Math.floor(byteCount / 2)) + " ".repeat(byteCount % 2);
}

test("an answer that is not 200: gives the status and the Retry-After, does not read the body, and cancels it", async () => {
  const { stream, cancelled } = streamOf(new TextEncoder().encode("<html>a large error page</html>"), 8);

  const answer = await FetchAnswer.read(new Response(stream, { status: 429, headers: { "Retry-After": "7" } }));

  assert.deepEqual(answer, { status: 429, retryAfter: "7", body: "" });
  assert.equal(cancelled(), true, "The body was not cancelled");
});

test("a 200: reads a body of up to 64 KiB, also when a part cuts a character in two", async () => {
  const text = textOfBytes(mostBodyBytes);
  const { stream } = streamOf(new TextEncoder().encode(text), 1001);

  const answer = await FetchAnswer.read(new Response(stream, { status: 200 }));

  assert.deepEqual(answer, { status: 200, retryAfter: undefined, body: text });
});

test("a 200 with no body gives an empty body", async () => {
  assert.deepEqual(await FetchAnswer.read(new Response(null, { status: 200 })), { status: 200, retryAfter: undefined, body: "" });
});

test("a 200 with a body of more than 64 KiB is not an OTLP answer: the read rejects, and cancels the body", async () => {
  const { stream, cancelled } = streamOf(new TextEncoder().encode(textOfBytes(mostBodyBytes + 1)), 4096);

  await assert.rejects(FetchAnswer.read(new Response(stream, { status: 200 })), /65536 bytes/);
  assert.equal(cancelled(), true, "The body was not cancelled");
});
