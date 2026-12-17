import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { AccountOrder } from "../../src/lucidio-app/capture/account-order.ts";
import { LineWriter } from "../../src/lucidio-app/capture/line-writer.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

// The order of the account requests and the confirmed sign-outs tells each change of the user (ticket ER07). The reader
// of ChatGPT then cancels its own requests that wait (see `ProductRequests.accountChanged()`).

/** A new order of the account requests, and a count of the changes of the account that it tells. */
function countedOrder() {
  const lines = new LineWriter(new RecordingRecordSink(), new RecordSequence(), "claude-webapp");
  const counted = { lines, changes: 0, order: new AccountOrder(lines, () => (counted.changes += 1)) };
  return counted;
}

test("A line of delayed work names the user who started the work: a confirmed sign-out always tells a change of the account, also when the user is already unknown", () => {
  const counted = countedOrder();
  const { order, lines } = counted;

  // The first account of the page is not a change of the account (owner's decision of 17 December 2026).
  order.request()("alex@example.org");
  assert.equal(counted.changes, 0);
  order.signedOut();
  assert.equal(counted.changes, 1);
  // The review of PR 124: a sign-out is a change also when the user is "unknown".
  order.signedOut();
  assert.equal(counted.changes, 2);
  assert.equal(lines.actor().user, "unknown");
  // After a sign-out, a sign-in is a change, also of the same account: an account was known on the page before.
  order.request()("alex@example.org");
  assert.equal(counted.changes, 3);
});

test("A line of delayed work names the user who started the work: a sign-out before the first account of the page is a change, and so is the first sign-in after it", () => {
  const counted = countedOrder();

  counted.order.signedOut();
  assert.equal(counted.changes, 1);
  counted.order.request()("alex@example.org");
  assert.equal(counted.changes, 2);
});
