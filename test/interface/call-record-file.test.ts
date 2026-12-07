import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { CallLine } from "../../src/test-relay/call-record/call-line.ts";
import { CallRecordFile } from "../../src/test-relay/laptop/call-record-file.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

/** The start of the laptop part, and the name of its call record: the time has "-" in the place of each ":". */
const startTime = new Date("2026-12-06T09:30:00.250Z");
const recordName = "calls-2026-12-06T09-30-00.250Z.jsonl";

/** A line of each kind. The body has a line end and characters that are not ASCII. */
const callLines: readonly CallLine[] = [
  { kind: "link", time: "2026-12-06T09:30:00.300Z", event: "opened" },
  {
    kind: "request",
    id: 1,
    laptopIn: "2026-12-06T09:30:01.000Z",
    httpMethod: "POST",
    path: "/mcp",
    headerNames: ["content-type"],
    era: "modern",
    method: "tools/list",
    body: '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"note":"Zwölf €\\n😀"}}',
  },
  { kind: "reply", id: 1, laptopOut: "2026-12-06T09:30:01.002Z", status: 200, body: "{}" },
  { kind: "timing", id: 1, relayIn: "2026-12-06T09:30:00.990Z", relayOut: "2026-12-06T09:30:01.020Z", relayMs: 30.5, toolMs: 0.75, addedMs: 29.75 },
  { kind: "link", time: "2026-12-06T09:30:02.000Z", event: "closed" },
];

/** The mode bits of the permissions of a file or a folder. */
function permissions(path: string): number {
  return statSync(path).mode & 0o777;
}

test("makes the missing folders with mode 0700, and a new empty file with mode 0600 with the start time in its name", (t) => {
  const outer = join(TemporaryFolder.create(t), "outer");
  const inner = join(outer, "inner");

  const record = CallRecordFile.create(inner, startTime);
  t.after(() => record.close());

  assert.deepEqual([permissions(outer), permissions(inner)], [0o700, 0o700]);
  assert.equal(record.path, join(inner, recordName));
  assert.equal(permissions(record.path), 0o600);
  assert.equal(readFileSync(record.path, "utf8"), "");
});

test("does not change the mode of a folder that exists", (t) => {
  const existing = join(TemporaryFolder.create(t), "existing");
  mkdirSync(existing, { mode: 0o750 });
  chmodSync(existing, 0o750);

  const record = CallRecordFile.create(existing, startTime);
  t.after(() => record.close());

  assert.equal(permissions(existing), 0o750);
});

test("writes each line to the file at once, as one JSON object on one line, in the order of the calls", (t) => {
  const record = CallRecordFile.create(TemporaryFolder.create(t), startTime);
  t.after(() => record.close());

  for (const [index, line] of callLines.entries()) {
    record.write(line);
    assert.equal(readFileSync(record.path, "utf8").split("\n").length, index + 2, `Line ${index + 1} is not in the file at once`);
  }

  const written = readFileSync(record.path, "utf8");
  assert.ok(written.endsWith("\n"), "The last line has no line end");
  assert.deepEqual(
    written
      .trimEnd()
      .split("\n")
      .map((text) => JSON.parse(text)),
    callLines,
  );
});

test("refuses a line after close, and a second close does nothing", (t) => {
  const record = CallRecordFile.create(TemporaryFolder.create(t), startTime);
  record.write(callLines[0]);

  record.close();
  record.close();

  assert.throws(() => record.write(callLines[1]), /closed/);
  assert.equal(readFileSync(record.path, "utf8"), `${JSON.stringify(callLines[0])}\n`);
});

test("each start writes a new file, and the file of an earlier start stays as it is", (t) => {
  const folder = TemporaryFolder.create(t);
  writeFileSync(join(folder, recordName), "a line of an earlier start\n");

  assert.throws(() => CallRecordFile.create(folder, startTime), { code: "EEXIST" });
  const later = CallRecordFile.create(folder, new Date("2026-12-06T10:00:00.000Z"));
  t.after(() => later.close());

  assert.deepEqual(readdirSync(folder).sort(), [recordName, "calls-2026-12-06T10-00-00.000Z.jsonl"]);
  assert.equal(readFileSync(join(folder, recordName), "utf8"), "a line of an earlier start\n");
});
