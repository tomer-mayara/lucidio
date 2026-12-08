import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";

test("gives 1 at the first call, and one more at each call after it", () => {
  const sequence = new RecordSequence();

  assert.deepEqual([sequence.next(), sequence.next(), sequence.next()], [1, 2, 3]);
});

test("a new counter, as at each start of the app, starts at 1 again", () => {
  const earlier = new RecordSequence();
  earlier.next();
  earlier.next();

  assert.equal(new RecordSequence().next(), 1);
});

test("two parts that share one counter get each seq once, in the order of their calls", () => {
  const sequence = new RecordSequence();
  const reader: number[] = [];
  const eventLog: number[] = [];

  reader.push(sequence.next());
  eventLog.push(sequence.next());
  reader.push(sequence.next(), sequence.next());
  eventLog.push(sequence.next());

  assert.deepEqual({ reader, eventLog }, { reader: [1, 3, 4], eventLog: [2, 5] });
});
