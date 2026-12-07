import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { TrafficFile } from "../../src/lucidio-app/shell/traffic-file.ts";
import type { TrafficLine } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

/** The start of the app. */
const start = new Date("2026-12-06T14:05:12.031Z");
/** The name of the file for `start`: the time has "-" in the place of each ":". */
const fileName = "traffic-2026-12-06T14-05-12.031Z.jsonl";

/**
 * One line of each kind, with placeholders as the recorder writes them. The
 * texts have line ends and characters that are not ASCII.
 */
const lines: readonly TrafficLine[] = [
  {
    kind: "request",
    time: "2026-12-06T14:05:20.100Z",
    id: "1000.21",
    method: "POST",
    url: "https://chatgpt.com/backend-api/f/conversation",
    body: '{"conversation_id":"<uuid-1>","parts":["Zwölf € — 12 rows.\\n😀"]}',
  },
  { kind: "frame", time: "2026-12-06T14:05:21.250Z", id: "1000.7", data: '{"topic_id":"<secret-1>","encoded_item":"data: {}\\n\\n"}' },
  { kind: "failed", time: "2026-12-06T14:05:22.000Z", id: "1000.22", errorText: "net::ERR_CONNECTION_RESET" },
  { kind: "lost", time: "2026-12-06T14:05:23.000Z", id: "1000.23", body: "response" },
  {
    kind: "response",
    time: "2026-12-06T14:05:20.512Z",
    endTime: "2026-12-06T14:05:24.000Z",
    id: "1000.21",
    status: 200,
    contentType: "text/event-stream",
    bytes: 19,
    body: 'data: {"v":"Hel"}\n\n',
    errorText: "capture stopped",
  },
  { kind: "capture-stopped", time: "2026-12-06T14:05:24.000Z", cause: "detach" },
];

test("makes the folder and its missing parents with mode 0700", (t) => {
  const parent = join(TemporaryFolder.create(t), "recordings");
  const folder = join(parent, "chatgpt");

  const file = TrafficFile.open(folder, start);
  t.after(() => file.close());

  assert.equal(statSync(parent).mode & 0o777, 0o700);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

test("does not change the mode of a folder that exists", (t) => {
  const folder = join(TemporaryFolder.create(t), "recordings");
  mkdirSync(folder);
  chmodSync(folder, 0o755);

  const file = TrafficFile.open(folder, start);
  t.after(() => file.close());

  assert.equal(statSync(folder).mode & 0o777, 0o755);
});

test("makes a new empty file with mode 0600, with the start time in its name", (t) => {
  const folder = TemporaryFolder.create(t);

  const file = TrafficFile.open(folder, start);
  t.after(() => file.close());

  assert.equal(file.path, join(folder, fileName));
  assert.equal(statSync(file.path).mode & 0o777, 0o600);
  assert.equal(readFileSync(file.path, "utf8"), "");
});

test("writes each line at once, as one line of JSON, in the order of the calls", (t) => {
  const file = TrafficFile.open(TemporaryFolder.create(t), start);
  t.after(() => file.close());

  for (const line of lines) file.write(line);

  const text = readFileSync(file.path, "utf8");
  assert.ok(text.endsWith("\n"), "The last line has no line end");
  assert.deepEqual(
    text
      .slice(0, -1)
      .split("\n")
      .map((line) => JSON.parse(line)),
    lines,
  );
});

test("refuses a line when close has started", async (t) => {
  const file = TrafficFile.open(TemporaryFolder.create(t), start);

  const closing = file.close();

  assert.throws(() => file.write(lines[0]), /closed/);
  await closing;
  assert.throws(() => file.write(lines[0]), /closed/);
  assert.equal(readFileSync(file.path, "utf8"), "");
});

test("closes the file once: a second close gives the result of the first", async (t) => {
  const file = TrafficFile.open(TemporaryFolder.create(t), start);

  const closing = file.close();

  assert.equal(file.close(), closing);
  await closing;
  await file.close();
});

test("each start writes a new file: two start times give two files", (t) => {
  const folder = TemporaryFolder.create(t);
  const first = TrafficFile.open(folder, start);
  t.after(() => first.close());
  const second = TrafficFile.open(folder, new Date("2026-12-06T15:00:00.000Z"));
  t.after(() => second.close());

  first.write(lines[0]);
  second.write(lines[1]);

  assert.deepEqual(readdirSync(folder).sort(), [fileName, "traffic-2026-12-06T15-00-00.000Z.jsonl"]);
  assert.equal(readFileSync(first.path, "utf8"), `${JSON.stringify(lines[0])}\n`);
  assert.equal(readFileSync(second.path, "utf8"), `${JSON.stringify(lines[1])}\n`);
});

test("does not open a file that exists, so it never adds lines to an earlier recording", (t) => {
  const folder = TemporaryFolder.create(t);
  const earlier = join(folder, fileName);
  writeFileSync(earlier, "an earlier line\n");

  assert.throws(() => TrafficFile.open(folder, start), { code: "EEXIST" });
  assert.equal(readFileSync(earlier, "utf8"), "an earlier line\n");
});
