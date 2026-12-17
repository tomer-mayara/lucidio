import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { AccountOrder } from "../../src/lucidio-app/capture/account-order.ts";
import { LineWriter } from "../../src/lucidio-app/capture/line-writer.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

// The order of the account requests and the confirmed sign-outs tells each change of the user (ticket ER07). The reader
// of ChatGPT then cancels its own requests that wait (see `ProductRequests.accountChanged()`).

test("A line of delayed work names the user who started the work: a confirmed sign-out tells a change of the account only when the user changes", () => {
  const lines = new LineWriter(new RecordingRecordSink(), new RecordSequence(), "claude-webapp");
  let changes = 0;
  const order = new AccountOrder(lines, () => {
    changes += 1;
  });

  // The user is "unknown" before the first account response, so a sign-out changes nothing. The first account of the
  // page is not a change of the account (owner's decision of 17 December 2026).
  order.signedOut();
  order.request()("alex@example.org");
  assert.equal(changes, 0);
  order.signedOut();
  assert.equal(changes, 1);
  order.signedOut();
  assert.equal(changes, 1);
  assert.equal(lines.actor().user, "unknown");
  // After a sign-out, a sign-in is a change, also of the same account: an account was known on the page before.
  order.request()("alex@example.org");
  assert.equal(changes, 2);
});
