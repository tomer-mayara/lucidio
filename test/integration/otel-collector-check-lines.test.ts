import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type AppRun, BufferedEventLog } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
import { CollectorCheckLines, LineClock } from "../fixtures/otel-collector/collector-check-lines.ts";
import { SendBufferFiles } from "../fixtures/otel-collector/send-buffer-files.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The lines that the manual check with the OpenTelemetry Collector (plan of the policy file and the OTEL
// records, item 7) writes to a real send buffer, before it sends them. The lines have only fake values.

const run: AppRun = { id: "9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86", start: new Date("2026-12-08T09:00:00.000Z"), appVersion: "0.1.0" };
const mebibyte = 1024 * 1024;

/** The fields of a line. */
type LineFields = Readonly<Record<string, unknown>>;

/** A send buffer of `run` in a new folder, with the lines of the check. The log closes when the test ends. */
function sendBuffer(t: TestContext): { folder: string; lines: CollectorCheckLines } {
  const folder = TemporaryFolder.create(t);
  const sequence = new RecordSequence();
  const clock = new LineClock(run.start);
  const log = BufferedEventLog.open(folder, run, sequence, () => clock.next());
  t.after(() => log.close());
  return { folder, lines: new CollectorCheckLines(log, sequence, clock) };
}

/** The fields of each line of the send buffer, in the order of the buffer. */
function lineFields(folder: string): LineFields[] {
  return SendBufferFiles.lines(folder).map((line): LineFields => JSON.parse(line));
}

test("the first part fills more than 1 MiB of the send buffer, in line files of 1 MiB or less, and the first file closes at 1000 lines", (t) => {
  const { folder, lines } = sendBuffer(t);

  lines.writeFirstPart();

  const files = SendBufferFiles.read(folder);
  assert.ok(files.length >= 3, `The send buffer has ${files.length} line files`);
  assert.equal(files[0]?.lines.length, 1000);
  for (const file of files) assert.ok(file.bytes <= mebibyte, `${file.name} has ${file.bytes} bytes`);
  assert.ok(files.reduce((sum, file) => sum + file.bytes, 0) > mebibyte, "The send buffer has 1 MiB of lines or less");
});

test("each line of both parts matches the JSON Schema of the contract", (t) => {
  const { folder, lines } = sendBuffer(t);
  const schema = ContractSchema.load("CaptureRecord.json");

  lines.writeFirstPart();
  lines.writeSecondPart();

  const fields = lineFields(folder);
  assert.ok(fields.length > 3000, `The send buffer has ${fields.length} lines`);
  for (const line of fields) assert.equal(schema.errors(line), undefined, JSON.stringify(line));
});

test("the first part has each line type, lines of alex@example.com and of the user unknown, and the gap lines log-full and refused-by-otel of the log", (t) => {
  const { folder, lines } = sendBuffer(t);

  lines.writeFirstPart();

  const fields = lineFields(folder);
  const types = new Set(fields.map((line) => line["type"]));
  assert.deepEqual([...types].sort(), ["attachment", "error", "file-upload", "gap", "prompt", "response", "thinking", "tool-call", "tool-response"]);
  assert.deepEqual(
    fields.filter((line) => line["reason"] === "log-full").map((line) => [line["lostLines"], line["message"]]),
    [[3, "The send buffer on the laptop was full. The app did not keep the next lines."]],
  );
  assert.deepEqual(
    fields.filter((line) => line["reason"] === "refused-by-otel").map((line) => [line["lostLines"], line["user"]]),
    [[2, "unknown"]],
  );
  const unknown = fields.filter((line) => line["user"] === "unknown");
  assert.ok(unknown.length >= 10, `The send buffer has ${unknown.length} lines of the user unknown`);
  assert.ok(new Set(unknown.map((line) => line["type"])).size >= 3, "The lines of the user unknown have fewer than 3 types");
  assert.deepEqual(new Set(fields.map((line) => line["user"])), new Set(["alex@example.com", "unknown"]));
});

test("the seq of the lines goes from 1 with no hole, except the holes of the lines that the gap lines count", (t) => {
  const { folder, lines } = sendBuffer(t);

  lines.writeFirstPart();
  lines.writeSecondPart();

  const fields = lineFields(folder);
  const seqs = fields.map((line) => Number(line["seq"])).sort((first, second) => first - second);
  const lost = fields.reduce((sum, line) => sum + (typeof line["lostLines"] === "number" ? line["lostLines"] : 0), 0);
  assert.equal(new Set(seqs).size, seqs.length, "Two lines have the same seq");
  assert.equal(seqs[0], 1);
  assert.equal(seqs.at(-1), seqs.length + lost);
  assert.equal(lost, 5);
});

test("the second part writes 3 lines of alex@example.com after the first part, with times after its times", (t) => {
  const { folder, lines } = sendBuffer(t);
  lines.writeFirstPart();
  const before = lineFields(folder);

  lines.writeSecondPart();

  const after = lineFields(folder).slice(before.length);
  assert.equal(after.length, 3);
  assert.ok(after.every((line) => line["user"] === "alex@example.com"));
  const lastTime = String(before.at(-1)?.["time"]);
  assert.ok(
    after.every((line) => String(line["time"]) > lastTime),
    "A line of the second part has a time before the first part",
  );
});
