import assert from "node:assert/strict";
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type AppRun, BufferedEventLog } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { EventLogCrash } from "../fixtures/event-log-crash.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

/** A start of the app. */
const run: AppRun = { id: "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10", start: new Date("2026-12-07T09:30:00.250Z"), appVersion: "0.1.0" };
/** A later start of the app, with a new version. */
const laterRun: AppRun = { id: "9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86", start: new Date("2026-12-07T11:00:00.000Z"), appVersion: "0.2.0" };
/** The names of the files of `run`. The start time has "-" in the place of each ":". */
const runFileName = "2026-12-07T09-30-00.250Z_5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10.run.json";
const firstFileName = "2026-12-07T09-30-00.250Z_5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10_000000001.jsonl";
/** The size at which the log closes a line file. */
const mebibyte = 1024 * 1024;

/** The name of the line file of `run` with this number, from 1. */
function lineFileName(number: number): string {
  return firstFileName.replace("000000001", String(number).padStart(9, "0"));
}

/** A prompt line of the employee, with this seq and text. */
function prompt(seq: number, text: string): CaptureRecord {
  return {
    formatVersion: 1,
    time: "2026-12-07T09:31:00.000Z",
    seq,
    product: "chatgpt",
    source: "browser",
    user: "alex@example.com",
    type: "prompt",
    threadId: "11111111-1111-4111-8111-111111111111",
    text,
  };
}

/** A prompt line whose JSON, with its line end, has exactly `bytes` bytes in UTF-8. */
function promptOfSize(seq: number, bytes: number): CaptureRecord {
  const empty = Buffer.byteLength(`${JSON.stringify(prompt(seq, ""))}\n`);
  return prompt(seq, "x".repeat(bytes - empty));
}

/** The text of these lines in a file: one line of JSON for each record. */
function linesText(records: readonly CaptureRecord[]): string {
  return records.map((record) => `${JSON.stringify(record)}\n`).join("");
}

/** The line files of the folder, in the order of their names, each with the seq of each line. The run files are not in the list. */
function seqsByFile(folder: string): [name: string, seqs: unknown[]][] {
  return readdirSync(folder)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .map((name) => {
      const text = readFileSync(join(folder, name), "utf8");
      assert.ok(text.endsWith("\n"), `The last line of ${name} has no line end`);
      return [name, text.slice(0, -1).split("\n").map(seqOf)];
    });
}

function seqOf(line: string): unknown {
  const value: unknown = JSON.parse(line);
  return typeof value === "object" && value !== null && "seq" in value ? value.seq : undefined;
}

/** The numbers from `first` to `last`. */
function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

/** The mode bits of the permissions of a file or a folder. */
function mode(path: string): number {
  return statSync(path).mode & 0o777;
}

/** A new log of `run` in a new folder, which closes when the test ends. */
function openLog(t: TestContext): { folder: string; log: BufferedEventLog } {
  const folder = TemporaryFolder.create(t);
  const log = BufferedEventLog.open(folder, run);
  t.after(() => log.close());
  return { folder, log };
}

test("makes the folder and its missing parents with mode 0700, and at once a run file with the run ID, the start and the app version", (t) => {
  const parent = join(TemporaryFolder.create(t), "Lucidio");
  const folder = join(parent, BufferedEventLog.folderName);

  const log = BufferedEventLog.open(folder, run);
  t.after(() => log.close());

  assert.equal(folder, join(parent, "event-log"));
  assert.deepEqual([mode(parent), mode(folder)], [0o700, 0o700]);
  assert.deepEqual(readdirSync(folder), [runFileName]);
  assert.equal(mode(join(folder, runFileName)), 0o600);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, runFileName), "utf8")), { runId: run.id, start: "2026-12-07T09:30:00.250Z", appVersion: "0.1.0" });
});

test("keeps the mode of a folder that exists", (t) => {
  const existing = TemporaryFolder.create(t);
  chmodSync(existing, 0o750);

  const log = BufferedEventLog.open(existing, run);
  t.after(() => log.close());

  assert.equal(mode(existing), 0o750);
});

test("writes each line at once at the end of the first line file, which has mode 0600", (t) => {
  const { folder, log } = openLog(t);
  const records = [prompt(1, "Compare these files"), prompt(2, "Zwölf € — 12 rows.\n😀"), prompt(3, "")];

  for (const [index, record] of records.entries()) {
    log.write(record);
    // The file has the line before the next write, with no close.
    assert.equal(readFileSync(join(folder, firstFileName), "utf8"), linesText(records.slice(0, index + 1)));
  }

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName]);
  assert.equal(mode(join(folder, firstFileName)), 0o600);
});

test("closes the line file at 1000 lines, and makes the next file only for the next line", (t) => {
  const { folder, log } = openLog(t);

  for (const seq of range(1, 1000)) log.write(prompt(seq, "Hello"));
  assert.deepEqual(seqsByFile(folder), [[firstFileName, range(1, 1000)]]);

  log.write(prompt(1001, "Hello"));
  assert.deepEqual(seqsByFile(folder), [
    [firstFileName, range(1, 1000)],
    [lineFileName(2), [1001]],
  ]);
});

test("closes the line file at 1 MiB: the line that makes the file 1 MiB is its last line", (t) => {
  const { folder, log } = openLog(t);

  for (const seq of range(1, 5)) log.write(promptOfSize(seq, mebibyte / 4));

  assert.deepEqual(seqsByFile(folder), [
    [firstFileName, [1, 2, 3, 4]],
    [lineFileName(2), [5]],
  ]);
  assert.equal(statSync(join(folder, firstFileName)).size, mebibyte);
});

test("writes a line that does not fit in the open file to a new file, so a file has at most 1 MiB", (t) => {
  const { folder, log } = openLog(t);

  log.write(promptOfSize(1, mebibyte / 2));
  log.write(promptOfSize(2, mebibyte / 2 + 1));
  log.write(promptOfSize(3, mebibyte / 2 - 1));
  log.write(prompt(4, "Hello"));

  assert.deepEqual(seqsByFile(folder), [
    [firstFileName, [1]],
    [lineFileName(2), [2, 3]],
    [lineFileName(3), [4]],
  ]);
});

test("writes a line that is larger than 1 MiB alone in its file", (t) => {
  const { folder, log } = openLog(t);

  log.write(prompt(1, "Before"));
  log.write(promptOfSize(2, mebibyte + 1));
  log.write(prompt(3, "After"));

  assert.deepEqual(seqsByFile(folder), [
    [firstFileName, [1]],
    [lineFileName(2), [2]],
    [lineFileName(3), [3]],
  ]);
});

test("the names of the line files sort in the order of the lines, also from the tenth file", (t) => {
  const { folder, log } = openLog(t);

  for (const seq of range(1, 12)) log.write(promptOfSize(seq, mebibyte));

  assert.deepEqual(
    seqsByFile(folder),
    range(1, 12).map((seq) => [lineFileName(seq), [seq]]),
  );
});

test("two runs in one folder: the names sort in the order of the runs, and the files of the earlier run stay as they are", async (t) => {
  const folder = TemporaryFolder.create(t);
  const earlier = BufferedEventLog.open(folder, run);
  earlier.write(prompt(1, "Earlier"));
  await earlier.close();

  const later = BufferedEventLog.open(folder, laterRun);
  t.after(() => later.close());
  later.write(prompt(1, "Later"));

  assert.deepEqual(readdirSync(folder).sort(), [
    runFileName,
    firstFileName,
    "2026-12-07T11-00-00.000Z_9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86.run.json",
    "2026-12-07T11-00-00.000Z_9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86_000000001.jsonl",
  ]);
  assert.equal(readFileSync(join(folder, firstFileName), "utf8"), linesText([prompt(1, "Earlier")]));
  assert.deepEqual(JSON.parse(readFileSync(join(folder, runFileName), "utf8")), { runId: run.id, start: "2026-12-07T09:30:00.250Z", appVersion: "0.1.0" });
});

test("never adds to a file that exists: the same run cannot open again, and a line goes to the next file", (t) => {
  const { folder, log } = openLog(t);
  writeFileSync(join(folder, firstFileName), "an earlier line\n");

  assert.throws(() => log.write(prompt(1, "Lost")), { code: "EEXIST" });
  log.write(prompt(2, "Next"));

  assert.equal(readFileSync(join(folder, firstFileName), "utf8"), "an earlier line\n");
  assert.equal(readFileSync(join(folder, lineFileName(2)), "utf8"), linesText([prompt(2, "Next")]));
  assert.throws(() => BufferedEventLog.open(folder, run), { code: "EEXIST" });
});

test("refuses a line when close has started, and makes no file for it", async (t) => {
  const { folder, log } = openLog(t);
  log.write(prompt(1, "Hello"));

  const closing = log.close();

  assert.throws(() => log.write(promptOfSize(2, mebibyte + 1)), /closed/);
  await closing;
  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1]]]);
});

test("a crash between two writes keeps the lines that the log wrote before it, and the next run does not change them", async (t) => {
  const folder = TemporaryFolder.create(t);

  await EventLogCrash.run(folder, run, 2);

  const written = linesText([EventLogCrash.line(1), EventLogCrash.line(2)]);
  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName]);
  assert.equal(readFileSync(join(folder, firstFileName), "utf8"), written);

  const later = BufferedEventLog.open(folder, laterRun);
  t.after(() => later.close());
  later.write(prompt(1, "After the crash"));
  assert.equal(readFileSync(join(folder, firstFileName), "utf8"), written);
});

/** The names of the files of `laterRun`. */
const laterRunFileName = "2026-12-07T11-00-00.000Z_9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86.run.json";
const laterFirstFileName = "2026-12-07T11-00-00.000Z_9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86_000000001.jsonl";

/** The lines of these records, as the log writes them, with no line end. */
function linesOf(...records: readonly CaptureRecord[]): string[] {
  return records.map((record) => JSON.stringify(record));
}

/** Writes the files of an earlier run, `run`, in `folder`: its run file, and a closed line file with these lines when there are lines. */
async function writeEarlierRun(folder: string, ...records: readonly CaptureRecord[]): Promise<void> {
  const earlier = BufferedEventLog.open(folder, run);
  for (const record of records) earlier.write(record);
  await earlier.close();
}

test("closeOpenFile closes the open line file, so that the next line goes to the next file; with no open file, it changes nothing", (t) => {
  const { folder, log } = openLog(t);

  log.closeOpenFile();
  log.write(prompt(1, "Hello"));
  log.closeOpenFile();
  log.closeOpenFile();
  log.write(prompt(2, "Again"));

  assert.deepEqual(seqsByFile(folder), [
    [firstFileName, [1]],
    [lineFileName(2), [2]],
  ]);
});

test("tells each follower when a line file closes because it is full, but not for closeOpenFile and not at close", async (t) => {
  const { log } = openLog(t);
  let closed = 0;
  log.whenFileCloses(() => {
    closed += 1;
  });

  for (const seq of range(1, 999)) log.write(prompt(seq, "Hello"));
  assert.equal(closed, 0);
  log.write(prompt(1000, "Hello"));
  assert.equal(closed, 1);
  log.write(promptOfSize(1001, mebibyte / 2));
  log.write(promptOfSize(1002, mebibyte / 2 + 1));
  assert.equal(closed, 2);
  log.closeOpenFile();
  log.write(prompt(1003, "Hello"));
  await log.close();
  assert.equal(closed, 2);
});

test("oldestClosedFile gives no file while the only line file is open, and then the closed file with its lines and its run", (t) => {
  const { log } = openLog(t);
  assert.equal(log.oldestClosedFile(), undefined);

  log.write(prompt(1, "One"));
  log.write(prompt(2, "Two"));
  assert.equal(log.oldestClosedFile(), undefined);
  log.closeOpenFile();
  log.write(prompt(3, "Three"));

  assert.deepEqual(log.oldestClosedFile(), { name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: linesOf(prompt(1, "One"), prompt(2, "Two")) });
});

test("oldestClosedFile gives the files of an earlier run first, with the run ID and the app version of their own run", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder, prompt(7, "Earlier"));
  const log = BufferedEventLog.open(folder, laterRun);
  t.after(() => log.close());
  log.write(prompt(1, "Later"));
  log.closeOpenFile();

  assert.deepEqual(log.oldestClosedFile(), { name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: linesOf(prompt(7, "Earlier")) });
  log.remove({ name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: [] });
  assert.deepEqual(log.oldestClosedFile(), { name: laterFirstFileName, run: { id: laterRun.id, appVersion: "0.2.0" }, lines: linesOf(prompt(1, "Later")) });
});

test("with a run file that is missing or not correct, a line file has the run ID of its name and no app version", (t) => {
  const folder = TemporaryFolder.create(t);
  const log = BufferedEventLog.open(folder, laterRun);
  t.after(() => log.close());
  writeFileSync(join(folder, firstFileName), linesText([prompt(1, "Earlier")]));
  const runFiles = [undefined, "{not JSON", JSON.stringify({ runId: laterRun.id, start: "2026-12-07T09:30:00.250Z", appVersion: "0.1.0" }), JSON.stringify({ runId: run.id })];

  for (const runFile of runFiles) {
    if (runFile !== undefined) writeFileSync(join(folder, runFileName), runFile);
    assert.deepEqual(log.oldestClosedFile()?.run, { id: run.id, appVersion: undefined }, runFile);
  }
});

test("gives only the complete lines of a file with a part of a line after a crash, and no line of a file with only a part", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder);
  writeFileSync(join(folder, firstFileName), `${linesText([prompt(1, "Before the crash")])}{"formatVersion":1,"time":"2026-12-07T09:31:00.000Z","seq":2,"te`);
  writeFileSync(join(folder, lineFileName(2)), '{"formatVersion":1,"ti');
  writeFileSync(join(folder, lineFileName(3)), "");
  const log = BufferedEventLog.open(folder, laterRun);
  t.after(() => log.close());

  const files: [string, string[]][] = [];
  for (let file = log.oldestClosedFile(); file !== undefined; file = log.oldestClosedFile()) {
    files.push([file.name, [...file.lines]]);
    log.remove(file);
  }

  assert.deepEqual(files, [
    [firstFileName, linesOf(prompt(1, "Before the crash"))],
    [lineFileName(2), []],
    [lineFileName(3), []],
  ]);
});

test("oldestClosedFile ignores each file that is not a line file of the log", (t) => {
  const { folder, log } = openLog(t);
  for (const name of [".DS_Store", "notes.jsonl", "2026-12-07T09-30-00.250Z_5b1f0c9e_12.jsonl", `${firstFileName}.tmp`]) {
    writeFileSync(join(folder, name), linesText([prompt(1, "Other")]));
  }

  assert.equal(log.oldestClosedFile(), undefined);
});

test("remove deletes the line file, and the run file of an earlier run with its last line file; the run file of the current run stays", async (t) => {
  const folder = TemporaryFolder.create(t);
  const earlier = BufferedEventLog.open(folder, run);
  earlier.write(prompt(1, "One"));
  earlier.closeOpenFile();
  earlier.write(prompt(2, "Two"));
  await earlier.close();
  const log = BufferedEventLog.open(folder, laterRun);
  t.after(() => log.close());
  log.write(prompt(1, "Later"));
  log.closeOpenFile();

  const left: string[][] = [];
  for (let file = log.oldestClosedFile(); file !== undefined; file = log.oldestClosedFile()) {
    log.remove(file);
    left.push(readdirSync(folder).sort());
  }

  assert.deepEqual(left, [
    [runFileName, lineFileName(2), laterRunFileName, laterFirstFileName],
    [laterRunFileName, laterFirstFileName],
    [laterRunFileName],
  ]);
});

test("remove refuses the open line file, and a file that is already gone changes nothing", (t) => {
  const { folder, log } = openLog(t);
  log.write(prompt(1, "Open"));
  const open = { name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: [] };

  assert.throws(() => log.remove(open), /open/);
  log.remove({ ...open, name: lineFileName(5) });

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName]);
});

test("open deletes the run file of each earlier run that has no line file, and keeps the run file of a run with lines", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder, prompt(1, "Kept"));
  const emptyRun: AppRun = { id: "0c6a4c4e-8f0b-4d5c-9b2a-3e1f7d9a5b21", start: new Date("2026-12-07T10:00:00.000Z"), appVersion: "0.1.0" };
  await BufferedEventLog.open(folder, emptyRun).close();
  assert.equal(readdirSync(folder).length, 3);

  const log = BufferedEventLog.open(folder, laterRun);
  t.after(() => log.close());

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName, laterRunFileName]);
});
