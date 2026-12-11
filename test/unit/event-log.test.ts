import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { EventLog } from "../../src/lucidio-app/audit-log/event-log.ts";

const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "alex@example.com", time: "2026-12-01T14:05:12.031Z" } as const;
const threadId = "11111111-1111-4111-8111-111111111111";
const prompt: CaptureRecord = { ...base, seq: 1, type: "prompt", threadId, text: "Compare these files" };
const response: CaptureRecord = { ...base, seq: 2, type: "response", threadId, text: "12 rows.", complete: true };

/**
 * An event log whose place is a list. It holds each line until close(), as a
 * log that sends lines in batches. release() waits one turn of the event
 * loop, not only a microtask, so a caller that does not wait for it sees no
 * sent lines.
 */
class BatchEventLog extends EventLog {
  readonly held: CaptureRecord[] = [];
  readonly sent: CaptureRecord[] = [];
  releases = 0;

  protected send(record: CaptureRecord): void {
    this.held.push(record);
  }

  protected async release(): Promise<void> {
    this.releases += 1;
    await nextTurn();
    this.sent.push(...this.held.splice(0));
  }
}

test("an event log sends the lines in the order that it gets them", async () => {
  const log = new BatchEventLog();

  log.write(prompt);
  log.write(response);
  await log.close();

  assert.deepEqual(log.sent, [prompt, response]);
});

test("an event log refuses a line as soon as close starts, and calls release once", async () => {
  const log = new BatchEventLog();
  log.write(prompt);
  const closed = log.close();

  assert.throws(() => log.write(response), /The event log is closed\./);
  await closed;
  await log.close();
  assert.deepEqual(log.sent, [prompt]);
  assert.equal(log.releases, 1);
});

test("a second close resolves only when the log has sent the lines that it holds", async () => {
  const log = new BatchEventLog();
  log.write(prompt);
  const first = log.close();

  await log.close();

  assert.deepEqual(log.sent, [prompt]);
  await first;
  assert.equal(log.releases, 1);
});
