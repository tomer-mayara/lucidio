import assert from "node:assert/strict";
import { chmodSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { type AppRun, BufferedEventLog } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import { type CaptureRecord, type Product, products } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ContractSchema } from "../fixtures/contract-schema.ts";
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
    formatVersion: 2,
    time: "2026-12-07T09:31:00.000Z",
    seq,
    product: "chatgpt-webapp",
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
  const log = BufferedEventLog.open(folder, run, new RecordSequence());
  t.after(() => log.close());
  return { folder, log };
}

/** A log of `laterRun` in `folder`, which closes when the test ends. Its gap lines take their seq from `sequence`. */
function openLaterLog(t: TestContext, folder: string, sequence = new RecordSequence()): BufferedEventLog {
  const log = BufferedEventLog.open(folder, laterRun, sequence);
  t.after(() => log.close());
  return log;
}

test("makes the folder and its missing parents with mode 0700, and at once a run file with the run ID, the start and the app version", (t) => {
  const parent = join(TemporaryFolder.create(t), "Lucidio");
  const folder = join(parent, BufferedEventLog.folderName);

  const log = BufferedEventLog.open(folder, run, new RecordSequence());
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

  const log = BufferedEventLog.open(existing, run, new RecordSequence());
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
  const earlier = BufferedEventLog.open(folder, run, new RecordSequence());
  earlier.write(prompt(1, "Earlier"));
  await earlier.close();

  const later = BufferedEventLog.open(folder, laterRun, new RecordSequence());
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
  assert.throws(() => BufferedEventLog.open(folder, run, new RecordSequence()), { code: "EEXIST" });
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

  const later = BufferedEventLog.open(folder, laterRun, new RecordSequence());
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
  const earlier = BufferedEventLog.open(folder, run, new RecordSequence());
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
  const log = openLaterLog(t, folder);
  log.write(prompt(1, "Later"));
  log.closeOpenFile();

  assert.deepEqual(log.oldestClosedFile(), { name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: linesOf(prompt(7, "Earlier")) });
  log.remove({ name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: [] });
  assert.deepEqual(log.oldestClosedFile(), { name: laterFirstFileName, run: { id: laterRun.id, appVersion: "0.2.0" }, lines: linesOf(prompt(1, "Later")) });
});

test("with a run file that is missing or not correct, a line file has the run ID of its name and no app version", (t) => {
  const folder = TemporaryFolder.create(t);
  const log = openLaterLog(t, folder);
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
  writeFileSync(join(folder, firstFileName), `${linesText([prompt(1, "Before the crash")])}{"formatVersion":2,"time":"2026-12-07T09:31:00.000Z","seq":2,"te`);
  writeFileSync(join(folder, lineFileName(2)), '{"formatVersion":2,"ti');
  writeFileSync(join(folder, lineFileName(3)), "");
  const log = openLaterLog(t, folder);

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
  const earlier = BufferedEventLog.open(folder, run, new RecordSequence());
  earlier.write(prompt(1, "One"));
  earlier.closeOpenFile();
  earlier.write(prompt(2, "Two"));
  await earlier.close();
  const log = openLaterLog(t, folder);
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
  assert.throws(() => log.remove(open, 0), /open/);
  log.remove({ ...open, name: lineFileName(5) });

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName]);
});

test("remove with a count deletes the first lines of a closed line file: the other lines take the place of the file, in their order, with no part of a line", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder);
  writeFileSync(join(folder, firstFileName), `${linesText([prompt(1, "One"), prompt(2, "Two"), prompt(3, "Three")])}{"formatVersion":2,"ti`);
  const log = openLaterLog(t, folder);
  const file = log.oldestClosedFile();
  assert.ok(file);

  log.remove(file, 1);

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName, laterRunFileName]);
  assert.equal(readFileSync(join(folder, firstFileName), "utf8"), linesText([prompt(2, "Two"), prompt(3, "Three")]));
  assert.equal(mode(join(folder, firstFileName)), 0o600);
  assert.deepEqual(log.oldestClosedFile(), { name: firstFileName, run: { id: run.id, appVersion: "0.1.0" }, lines: linesOf(prompt(2, "Two"), prompt(3, "Three")) });
});

test("remove with the count of each line deletes the file, and the run file of an earlier run with its last line file", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder, prompt(1, "One"), prompt(2, "Two"));
  const log = openLaterLog(t, folder);
  const file = log.oldestClosedFile();
  assert.ok(file);

  log.remove(file, 2);

  assert.deepEqual(readdirSync(folder), [laterRunFileName]);
});

test("a crash during a remove with a count keeps the old file: the next open deletes the new file that did not take its place", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder, prompt(1, "One"), prompt(2, "Two"));
  // A crash after the write of the new file, and before it took the place of the old file.
  writeFileSync(join(folder, `${firstFileName}.new`), linesText([prompt(2, "Two")]));

  const log = openLaterLog(t, folder);

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName, laterRunFileName]);
  assert.deepEqual(log.oldestClosedFile()?.lines, linesOf(prompt(1, "One"), prompt(2, "Two")));
});

test("open deletes the run file of each earlier run that has no line file, and keeps the run file of a run with lines", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder, prompt(1, "Kept"));
  const emptyRun: AppRun = { id: "0c6a4c4e-8f0b-4d5c-9b2a-3e1f7d9a5b21", start: new Date("2026-12-07T10:00:00.000Z"), appVersion: "0.1.0" };
  await BufferedEventLog.open(folder, emptyRun, new RecordSequence()).close();
  assert.equal(readdirSync(folder).length, 3);

  openLaterLog(t, folder);

  assert.deepEqual(readdirSync(folder).sort(), [runFileName, firstFileName, laterRunFileName]);
});

/** The size of 1 KiB. */
const kibibyte = 1024;
/** The message of each log-full gap line. */
const logFullMessage = "The send buffer on the laptop was full. The app did not keep the next lines.";

/**
 * A new log of `run` in a new folder, with a limit of `limit` bytes. The test
 * gives the seq of each line from `sequence`, as the reader does. `clock.now`
 * is the time of the next gap line of the log.
 */
function openLimitedLog(t: TestContext, limit: number) {
  const folder = TemporaryFolder.create(t);
  const sequence = new RecordSequence();
  const clock = { now: new Date("2026-12-07T09:40:00.000Z") };
  const log = BufferedEventLog.open(folder, run, sequence, () => clock.now);
  log.useLimit(limit);
  t.after(() => log.close());
  return { folder, log, sequence, clock };
}

/** Writes `count` prompt lines of `bytes` bytes each, with the next seqs of `sequence`. */
function writePrompts(log: BufferedEventLog, sequence: RecordSequence, count: number, bytes: number): void {
  for (let written = 0; written < count; written += 1) log.write(promptOfSize(sequence.next(), bytes));
}

/** The lines of the line files of the folder, in the order of the names of the files. */
function linesInFolder(folder: string): unknown[] {
  return readdirSync(folder)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .flatMap((name) => readFileSync(join(folder, name), "utf8").split("\n"))
    .filter((line) => line !== "")
    .map((line): unknown => JSON.parse(line));
}

/** The seq of each complete line of one file of the folder. */
function seqsOfFile(folder: string, name: string): unknown[] {
  return readFileSync(join(folder, name), "utf8").split("\n").slice(0, -1).map(seqOf);
}

/** The bytes of the line files of the folder. */
function lineBytes(folder: string): number {
  return readdirSync(folder)
    .filter((name) => name.endsWith(".jsonl"))
    .reduce((sum, name) => sum + statSync(join(folder, name)).size, 0);
}

/** Closes the open file, and deletes each closed line file, as the sender does when OTEL accepts them. */
function sendAll(log: BufferedEventLog): void {
  log.closeOpenFile();
  for (let file = log.oldestClosedFile(); file !== undefined; file = log.oldestClosedFile()) log.remove(file);
}

/** A log-full gap line with these fields. */
function logFullGap(seq: number, lostLines: number, user: string, time: string, product: Product = "chatgpt-webapp"): Record<string, unknown> {
  return { formatVersion: 2, time, seq, product, source: "browser", user, type: "gap", reason: "log-full", message: logFullMessage, lostLines };
}

test("keeps the earlier lines when a line does not fit in the limit, counts the lines that do not fit, and writes the gap line log-full just before the next line that fits", (t) => {
  const { folder, log, sequence, clock } = openLimitedLog(t, 8 * kibibyte);

  // With the space of one gap line, three lines of 2 KiB fit in 8 KiB, and the fourth line does not.
  writePrompts(log, sequence, 5, 2 * kibibyte);
  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1, 2, 3]]]);
  sendAll(log);
  clock.now = new Date("2026-12-07T09:45:00.000Z");
  writePrompts(log, sequence, 1, 2 * kibibyte);

  assert.deepEqual(seqsByFile(folder), [[lineFileName(2), [7, 6]]]);
  const [gap] = linesInFolder(folder);
  assert.deepEqual(gap, logFullGap(7, 2, "alex@example.com", "2026-12-07T09:45:00.000Z"));
  assert.equal(ContractSchema.load("CaptureRecord.json").errors(gap), undefined);
});

test("while it counts, a line fits only with the gap line before it and the space of the next gap line", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 8 * kibibyte);
  writePrompts(log, sequence, 4, 2 * kibibyte);

  // Without the gap line, this line fits exactly.
  writePrompts(log, sequence, 1, kibibyte);

  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1, 2, 3]]]);
});

test("counts a line that is larger than the limit at once, and keeps no part of it", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 8 * kibibyte);

  log.write(prompt(sequence.next(), "Before"));
  log.write(promptOfSize(sequence.next(), 9 * kibibyte));
  log.write(prompt(sequence.next(), "After"));

  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1, 4, 3]]]);
  assert.deepEqual(linesInFolder(folder)[1], logFullGap(4, 1, "alex@example.com", "2026-12-07T09:40:00.000Z"));
});

test("keeps the space of one gap line in the limit: no other line can use it, and the gap line at quit fits in the limit", async (t) => {
  const limit = 8 * kibibyte;
  const { folder, log, sequence } = openLimitedLog(t, limit);

  writePrompts(log, sequence, 1, limit - BufferedEventLog.gapLineSpace);
  log.write(prompt(sequence.next(), "Small"));
  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1]]]);
  await log.close();

  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1, 3]]]);
  assert.deepEqual(linesInFolder(folder)[1], logFullGap(3, 1, "alex@example.com", "2026-12-07T09:40:00.000Z"));
  assert.ok(lineBytes(folder) <= limit, `The send buffer has ${lineBytes(folder)} bytes, more than the limit`);
});

test("the gap line has the product, the user and the source of the last line that it counts", async (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 8 * kibibyte);
  writePrompts(log, sequence, 1, 6 * kibibyte);

  const lost = [
    { user: "unknown", product: "chatgpt-webapp" },
    { user: "sam@example.com", product: "chatgpt-webapp" },
    { user: "kim@example.com", product: "claude-webapp" },
  ] as const;
  for (const origin of lost) log.write({ ...promptOfSize(sequence.next(), 2 * kibibyte), ...origin });
  await log.close();

  assert.deepEqual(linesInFolder(folder)[1], logFullGap(5, 3, "kim@example.com", "2026-12-07T09:40:00.000Z", "claude-webapp"));
});

/**
 * Opens a log of `laterRun` in `folder`, with the limit `limit`, or with no
 * policy when `limit` is undefined. Writes a prompt line of 2 KiB, and then a
 * small prompt line. Gives the seq of each line in the first line file of the
 * log: `[1]` when the first line fits, and the second line does not.
 */
function seqsOfTwoLines(t: TestContext, folder: string, limit?: number): unknown[] {
  const sequence = new RecordSequence();
  const log = openLaterLog(t, folder, sequence);
  if (limit !== undefined) log.useLimit(limit);
  writePrompts(log, sequence, 1, 2 * kibibyte);
  log.write(prompt(sequence.next(), "Small"));
  return seqsOfFile(folder, laterFirstFileName);
}

test("with no policy, the limit is 100 MiB", (t) => {
  const folder = TemporaryFolder.create(t);
  // A file with no data blocks on the disk, which has the size of nearly 100 MiB.
  writeFileSync(join(folder, firstFileName), "");
  truncateSync(join(folder, firstFileName), 100 * mebibyte - 3 * kibibyte);

  // With the space of one gap line, the line fits exactly. The next line does not fit.
  assert.deepEqual(seqsOfTwoLines(t, folder), [1]);
});

test("a new policy can make the limit smaller than the lines in the buffer: the log keeps the lines, and counts each new line until OTEL accepted enough lines", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 100 * kibibyte);
  writePrompts(log, sequence, 3, 2 * kibibyte);

  log.useLimit(4 * kibibyte);
  writePrompts(log, sequence, 1, kibibyte);
  assert.deepEqual(seqsByFile(folder), [[firstFileName, [1, 2, 3]]]);
  sendAll(log);
  writePrompts(log, sequence, 1, kibibyte);

  assert.deepEqual(seqsByFile(folder), [[lineFileName(2), [6, 5]]]);
});

test("the limit counts the line files of each run in the folder, also a part of a line after a crash", async (t) => {
  const folder = TemporaryFolder.create(t);
  await writeEarlierRun(folder, promptOfSize(1, 4 * kibibyte));
  writeFileSync(join(folder, lineFileName(2)), "x".repeat(kibibyte));

  // The line fits exactly with the 5 KiB of the earlier run. The next line does not fit.
  assert.deepEqual(seqsOfTwoLines(t, folder, 8 * kibibyte), [1]);
});

test("when a line does not fit, the log counts the bytes of the folder again: a line file that went in another way gives its space again", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 8 * kibibyte);
  writePrompts(log, sequence, 3, 2 * kibibyte);
  log.closeOpenFile();

  rmSync(join(folder, firstFileName));
  writePrompts(log, sequence, 1, 2 * kibibyte);

  assert.deepEqual(seqsByFile(folder), [[lineFileName(2), [4]]]);
});

test("while it counts lost lines, the log counts the bytes of the folder again at most each 5 seconds: a line file that went in another way then gives its space again", (t) => {
  const { folder, log, sequence, clock } = openLimitedLog(t, 8 * kibibyte);
  writePrompts(log, sequence, 4, 2 * kibibyte);
  log.closeOpenFile();
  rmSync(join(folder, firstFileName));

  clock.now = new Date("2026-12-07T09:40:04.999Z");
  writePrompts(log, sequence, 1, 2 * kibibyte);
  assert.deepEqual(seqsByFile(folder), []);
  clock.now = new Date("2026-12-07T09:40:05.000Z");
  writePrompts(log, sequence, 1, 2 * kibibyte);

  assert.deepEqual(seqsByFile(folder), [[lineFileName(2), [7, 6]]]);
  assert.deepEqual(linesInFolder(folder)[0], logFullGap(7, 2, "alex@example.com", "2026-12-07T09:40:05.000Z"));
});

test("the first lines that remove deletes give their space to the next lines", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 8 * kibibyte);
  writePrompts(log, sequence, 3, 2 * kibibyte);
  log.closeOpenFile();
  const file = log.oldestClosedFile();
  assert.ok(file);

  log.remove(file, 1);
  writePrompts(log, sequence, 1, 2 * kibibyte);

  assert.deepEqual(seqsByFile(folder), [
    [firstFileName, [2, 3]],
    [lineFileName(2), [4]],
  ]);
});

/** A gap line refused-by-otel with these fields. */
function refusedGap(seq: number, lostLines: number, user: string, time: string, product: Product = "chatgpt-webapp"): Record<string, unknown> {
  return { formatVersion: 2, time, seq, product, source: "browser", user, type: "gap", reason: "refused-by-otel", message: "OTEL refused the lines. The app does not send them again.", lostLines };
}

test("writeRefusedGap writes a gap line refused-by-otel with the count, the next seq, the time of the write, and the user of the last refused line", (t) => {
  const { folder, log, sequence, clock } = openLimitedLog(t, 100 * kibibyte);
  log.write(prompt(sequence.next(), "Hello"));
  clock.now = new Date("2026-12-07T09:50:00.000Z");

  log.writeRefusedGap(2, JSON.stringify({ ...prompt(9, "Refused"), user: "sam@example.com" }));

  const [, gap] = linesInFolder(folder);
  assert.deepEqual(gap, refusedGap(2, 2, "sam@example.com", "2026-12-07T09:50:00.000Z"));
  assert.equal(ContractSchema.load("CaptureRecord.json").errors(gap), undefined);
});

test("writeRefusedGap: with a last line that is not a line of the log, or that has an empty user, the gap line has the user unknown", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 100 * kibibyte);

  for (const lastLine of ["{not JSON", "[]", '{"user":7}', '{"user":""}']) log.writeRefusedGap(1, lastLine);

  assert.deepEqual(
    linesInFolder(folder).map((line) => (line as { user?: unknown }).user),
    ["unknown", "unknown", "unknown", "unknown"],
  );
  assert.equal(sequence.next(), 5);
});

test("writeRefusedGap: the gap line has the product of the last refused line", (t) => {
  const { folder, log } = openLimitedLog(t, 100 * kibibyte);

  for (const product of ["claude-webapp", "chatgpt-webapp"]) log.writeRefusedGap(1, JSON.stringify({ ...prompt(9, "Refused"), product }));

  assert.deepEqual(
    linesInFolder(folder).map((line) => (line as { product?: unknown }).product),
    ["claude-webapp", "chatgpt-webapp"],
  );
});

// The versions up to 0.2.0 wrote format version 1, with the product "chatgpt". Such a line can wait in the send buffer after an update.
test("writeRefusedGap: a last line of format version 1 with the product chatgpt counts as chatgpt-webapp, and the gap line has format version 2", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 100 * kibibyte);
  const earlierLine = { ...prompt(9, "Refused"), formatVersion: 1, product: "chatgpt", user: "sam@example.com" };

  log.writeRefusedGap(3, JSON.stringify(earlierLine));

  assert.deepEqual(linesInFolder(folder), [refusedGap(1, 3, "sam@example.com", "2026-12-07T09:40:00.000Z")]);
  assert.equal(sequence.next(), 2);
});

test("writeRefusedGap: when the app cannot read the product of the last line, the gap line has the first product of the list", (t) => {
  const { folder, log } = openLimitedLog(t, 100 * kibibyte);

  for (const lastLine of ["{not JSON", "[]", '{"user":"sam@example.com"}', '{"product":7}', '{"product":"other-webapp"}', '{"product":"ChatGPT"}']) log.writeRefusedGap(1, lastLine);

  assert.deepEqual(
    linesInFolder(folder).map((line) => (line as { product?: unknown }).product),
    Array.from({ length: 6 }, () => products[0]),
  );
  assert.equal(products[0], "chatgpt-webapp");
});

test("a gap line refused-by-otel goes to the buffer also when it is full, just after the gap line log-full", (t) => {
  const { folder, log, sequence } = openLimitedLog(t, 8 * kibibyte);
  writePrompts(log, sequence, 4, 2 * kibibyte);

  log.writeRefusedGap(1, JSON.stringify(prompt(9, "Refused")));

  assert.deepEqual(linesInFolder(folder).slice(3), [logFullGap(5, 1, "alex@example.com", "2026-12-07T09:40:00.000Z"), refusedGap(6, 1, "alex@example.com", "2026-12-07T09:40:00.000Z")]);
});

test("writeRefusedGap refuses a gap line when close has started", async (t) => {
  const { folder, log } = openLog(t);

  const closing = log.close();

  assert.throws(() => log.writeRefusedGap(1, JSON.stringify(prompt(1, "Refused"))), /closed/);
  await closing;
  assert.deepEqual(seqsByFile(folder), []);
});
