import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ClaudeReader } from "../../src/lucidio-app/capture/claude/claude-reader.ts";
import { ObserveModePolicy } from "../../src/lucidio-app/policy/observe-mode-policy.ts";
import { Policy } from "../../src/lucidio-app/policy/policy.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";
import { NetworkEventFeed } from "../fixtures/network-event-feed.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

// Ticket T42 of the plan of more AI products. The reader of Claude and the policy in observe mode, wired as the app wires
// them: the reader gives each line to the policy, and the policy gives it to the event log, here a recording sink. The
// text setting of the policy (rule 7 of the plan of the policy file and the OTEL records) applies to a pasted text, as
// to each text of a prompt. The test site of Claude does not take part: the tests give the reader a test address.

/** The title of ticket T42, in the name of each test of the ticket. */
const t42 = "A text that a person pastes into a prompt of Claude is in the prompt line";
/** The prompt of the fifth sample, with a typed text in 2.3 and a pasted text in 2.15, with no name. */
const pastedTextSample = "prompt-pasted-text.request.message.json";
/** The text that the person typed in 2.3 of `pastedTextSample`. */
const typedText = "Count the words of the pasted text.";

/** The text in 2.15.4 of `pastedTextSample`. */
const pastedText = ClaudeFixtures.textInside(pastedTextSample);

/**
 * The lines of the event log when the page sends `pastedTextSample`, with a
 * policy of the group that keeps the text, or that turns it off. The OTEL
 * address accepts no connection: no line goes to OTEL in this test.
 */
function eventLogLines(text: boolean): CaptureRecord[] {
  const reading = Policy.read({
    formatVersion: 1,
    id: "finance-2026-12-17",
    records: { text },
    otel: { logsEndpoint: "http://127.0.0.1:9/v1/logs" },
    rules: [{ id: "finance-claude-models", product: "claude-webapp", models: ["claude-a"] }],
  });
  assert.ok("policy" in reading, "The policy has errors");
  const log = new RecordingRecordSink();
  const policy = new ObserveModePolicy(log);
  policy.use(reading.policy);
  const { product } = ClaudeReaderHarness;
  const reader = new ClaudeReader("claude-webapp", product, policy, new RecordSequence(), new ZlibMessageCompression());
  const feed = new NetworkEventFeed(reader, product.origin);
  feed.requestBytes("p1", "POST", "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction", ClaudeFixtures.body(pastedTextSample));
  feed.response("p1", 200, "application/proto");
  feed.finished("p1");
  return log.records;
}

test(`${t42}: with a policy that keeps the text, the prompt line has the typed text, one new line and the pasted text`, () => {
  const lines = eventLogLines(true);

  assert.deepEqual(
    lines.map((line) => [line.type, "text" in line ? line.text : undefined]),
    [["prompt", `${typedText}\n${pastedText}`]],
  );
});

test(`${t42}: with a policy that turns off the text, the prompt line has no text and says that the policy removed it, and no line has a part of the typed text or of the pasted text`, () => {
  const lines = eventLogLines(false);

  assert.deepEqual(
    lines.map((line) => [line.type, "text" in line, "textRemoved" in line ? line.textRemoved : undefined]),
    [["prompt", false, true]],
  );
  const json = JSON.stringify(lines);
  // A blank line of the text gives an empty part, and each JSON text has an empty part. Thus the test does not look for it.
  const parts = [typedText, ...pastedText.split("\n")].filter((part) => part.trim() !== "");
  for (const part of parts) assert.ok(!json.includes(JSON.stringify(part).slice(1, -1)), `A line has the text "${part}"`);
});
