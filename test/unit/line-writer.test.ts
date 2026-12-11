import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { LineWriter } from "../../src/lucidio-app/capture/line-writer.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

// The fields that a LineWriter gives each line. The reader gives it the ID of
// its product, as a value (plan of more AI products, "The parts").

test("a LineWriter with the product claude-webapp writes it on each line", () => {
  const sink = new RecordingRecordSink();
  const sequence = new RecordSequence();
  const lines = new LineWriter(sink, sequence, "claude-webapp");
  lines.setUser("alex@example.com");

  for (const text of ["first", "second"]) lines.write({ ...lines.stamp("2026-12-10T10:00:00.000Z"), type: "prompt", threadId: "thread-1", text });

  assert.deepEqual(
    sink.records.map(({ product, seq, user }) => ({ product, seq, user })),
    [
      { product: "claude-webapp", seq: 1, user: "alex@example.com" },
      { product: "claude-webapp", seq: 2, user: "alex@example.com" },
    ],
  );
});
