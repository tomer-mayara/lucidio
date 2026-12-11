import { appendFileSync, closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type CaptureRecord, type Product, products, type RecordBase, type SeqCounter } from "./capture-record.ts";
import { EventLog } from "./event-log.ts";
import type { LogBatch } from "./otlp-log-exporter.ts";

/** A gap line. */
type GapLine = Extract<CaptureRecord, { type: "gap" }>;

/** The fields that a gap line of the event log takes from the last line that it counts (rule 9). */
type LineOrigin = Pick<RecordBase, "product" | "source" | "user">;

/** The lines that the log did not keep since its last gap line `log-full`, because they did not fit in the limit. */
interface LostLines {
  readonly count: number;
  /** The product, the user and the source of the last line that the log did not keep. */
  readonly origin: LineOrigin;
}

/** One start of the app. `main.ts` gives it to the send buffer. */
export interface AppRun {
  /** A random UUID for each start of the app: the OTEL `service.instance.id` of the lines of the run. */
  readonly id: string;
  /** When the app started. */
  readonly start: Date;
  /** The version of the app: the OTEL `service.version` of the lines of the run. */
  readonly appVersion: string;
}

/** A closed line file of the send buffer: its complete lines, and the run that wrote them. */
export interface BufferedFile extends LogBatch {
  /** The name of the file in the folder of the log. */
  readonly name: string;
}

/** The line file that the log writes to. It counts its bytes and its lines. */
class OpenLineFile {
  /** The open file closes when it has this number of bytes. */
  private static readonly maxBytes = 1024 * 1024;
  /** The open file closes when it has this number of lines. */
  private static readonly maxLines = 1000;

  private bytes = 0;
  private lines = 0;

  constructor(
    /** The name of the file in the folder of the log. */
    readonly name: string,
    /**
     * The file descriptor. Do not use it after close, because the system can
     * give the number to another file.
     */
    private readonly descriptor: number,
  ) {}

  /** True when the line fits: the file has no line, or the line keeps the file at 1 MiB or less. */
  fits(line: Buffer): boolean {
    return this.lines === 0 || this.bytes + line.length <= OpenLineFile.maxBytes;
  }

  /** True when the file has 1 MiB or more, or 1000 lines. Then it takes no more lines. */
  get full(): boolean {
    return this.bytes >= OpenLineFile.maxBytes || this.lines >= OpenLineFile.maxLines;
  }

  /** Writes the line at the end of the file at once. */
  append(line: Buffer): void {
    appendFileSync(this.descriptor, line);
    this.bytes += line.length;
    this.lines += 1;
  }

  close(): void {
    closeSync(this.descriptor);
  }
}

/**
 * The event log in the send buffer: a folder of small JSON Lines files, in
 * UTF-8 (plan of the policy file and the OTEL records, rule 8). The lines
 * stay in the folder until OTEL accepts them: the sender takes each closed
 * line file, and deletes it when OTEL accepts it.
 *
 * - It writes each line at once at the end of the open line file. Thus a
 *   line that it took is in the file also when the app stops without a
 *   clean quit, for example after a crash. It holds no line at `close()`.
 * - It closes the open line file at 1 MiB or at 1000 lines, and tells its
 *   followers. It also closes the file when the sender asks for it. A line
 *   that does not fit in the open file goes to a new file. Thus a file has at
 *   most 1 MiB, or one line that is larger. It makes a line file only for a
 *   line.
 * - Each start of the app is a run. The name of each file of the run starts
 *   with the start time of the run and the run ID. The name of a line file
 *   then has the number of the file in the run. Thus the names sort in the
 *   order of the lines. The run file has the run ID, the start time and the
 *   version of the app. The run file of an earlier run goes with the last
 *   line file of the run. At the start, the log deletes the run file of each
 *   earlier run that has no line file.
 * - It makes the folder and its missing parents with mode 0700, and each
 *   file with mode 0600. Thus only the employee's account can read the
 *   lines. It does not change a folder that exists.
 * - It never adds a line to a file that exists. Thus the files of an earlier
 *   run stay as they are, until OTEL accepts their lines. When OTEL accepts
 *   only the first lines of a file, the other lines go to a new file that
 *   takes the place of the file (rule 8).
 * - **The size limit (rule 9).** The lines of the line files of the folder,
 *   of each run, stay in the limit: 100 MiB, or the limit of the policy. A
 *   line that does not fit does not go to the buffer: the log counts it, and
 *   keeps the earlier lines. The log keeps the space of one gap line free in
 *   the limit. Just before the next line that fits, or at `close()`, it
 *   writes a gap line `log-full` with the count. While the count is more
 *   than 0, no line goes to the buffer before that gap line. The seq of the
 *   gap line comes from the counter of the reader. Its product, user and
 *   source come from the last line that it counts.
 * - A gap line `log-full` or `refused-by-otel` always goes to the buffer,
 *   also when it does not fit: it tells which lines went. Thus such a gap
 *   line can take the free space of the limit, and a limit that a new policy
 *   made smaller than the lines can be passed by one gap line.
 */
export class BufferedEventLog extends EventLog {
  /** The name of the folder in the data folder of the app. */
  static readonly folderName = "event-log";
  /** The limit of the lines in the folder with no policy, in bytes: 100 MiB (rule 9). */
  static readonly defaultLimit = 100 * 1024 * 1024;
  /** The space of one gap line, in bytes, that the log keeps free in the limit. A gap line with a user of up to about 700 characters fits in it. */
  static readonly gapLineSpace = 1024;
  /** While the log counts lost lines, it counts the bytes of the folder again at most each 5 seconds, in ms (rule 9). */
  private static readonly countAgainMs = 5000;
  /** The message of a gap line `log-full`: a fixed text. */
  private static readonly logFullMessage = "The send buffer on the laptop was full. The app did not keep the next lines.";
  /** The message of a gap line `refused-by-otel`: a fixed text, with no value from OTEL. */
  private static readonly refusedMessage = "OTEL refused the lines. The app does not send them again.";
  /** The product of a line of format version 1, which the versions up to 0.2.0 wrote, and its ID in format version 2. */
  private static readonly formatVersion1Products: ReadonlyMap<unknown, Product> = new Map([["chatgpt", "chatgpt-webapp"]]);
  /** The end of the name of the new file of a remove with a count, after the name of the line file. */
  private static readonly newFileEnd = ".new";
  /** Only the employee's account can open a folder that `open()` makes. */
  private static readonly folderMode = 0o700;
  /** Only the employee's account can read and write a file of the log. */
  private static readonly fileMode = 0o600;
  /** The number of digits of the number of a line file. Thus the names sort in the order of the files. */
  private static readonly numberDigits = 9;
  /**
   * The name of a line file: `<start>_<run ID>_<number>.jsonl`. The group
   * `run` is the start of each file name of the run, and `id` is the run ID.
   * Neither the start nor the run ID has a "_".
   */
  private static readonly lineFileName = /^(?<run>[^_]+_(?<id>[^_]+))_[0-9]{9}\.jsonl$/;
  /** The name of a run file: `<start>_<run ID>.run.json`. */
  private static readonly runFileName = /^(?<run>[^_]+_[^_]+)\.run\.json$/;

  /** The file that takes the next line, or undefined when no file is open. */
  private file: OpenLineFile | undefined;
  /** The number of the last line file of the run. 0 before the first line. */
  private fileCount = 0;
  /** The followers that `whenFileCloses()` added. */
  private readonly followers: (() => void)[] = [];
  /** The limit of the lines in the folder, in bytes. */
  private limit = BufferedEventLog.defaultLimit;
  /** The lines that did not fit since the last gap line `log-full`, or undefined when no line was lost. */
  private lost: LostLines | undefined;
  /** The time of the last count of the bytes of the folder after a line that did not fit, in ms since 1970, or undefined before it. */
  private lastCount: number | undefined;

  private constructor(
    private readonly folder: string,
    /** The start of each file name of the run: the start time, with "-" in the place of each ":", and the run ID. */
    private readonly runPrefix: string,
    private readonly run: AppRun,
    /** The counter of seq of the reader. The log takes the seq of its gap lines from it. */
    private readonly sequence: SeqCounter,
    /** The time now, for the time of a gap line. */
    private readonly now: () => Date,
    /** The bytes of the line files of the folder, as the log knows them. */
    private bytes: number,
  ) {
    super();
  }

  /**
   * Opens the log of `run` in `folder`. Makes the folder, and the run file at
   * once. Deletes the run file of each earlier run that has no line file,
   * and each new file that a crash left (see `remove()`). Throws when the run
   * file exists. Each gap line of the log takes its seq from `sequence`, the
   * counter of the reader, and its time from `now`.
   */
  static open(folder: string, run: AppRun, sequence: SeqCounter, now: () => Date = () => new Date()): BufferedEventLog {
    mkdirSync(folder, { recursive: true, mode: BufferedEventLog.folderMode });
    BufferedEventLog.removeLeftovers(folder);
    // Some systems, for example Windows, do not accept ":" in a file name.
    const runPrefix = `${run.start.toISOString().replaceAll(":", "-")}_${run.id}`;
    const runFile = { runId: run.id, start: run.start.toISOString(), appVersion: run.appVersion };
    // The flag "wx" makes a new file, and fails when the file exists.
    writeFileSync(join(folder, `${runPrefix}.run.json`), `${JSON.stringify(runFile)}\n`, { flag: "wx", mode: BufferedEventLog.fileMode });
    return new BufferedEventLog(folder, runPrefix, run, sequence, now, BufferedEventLog.lineBytes(folder));
  }

  /**
   * Uses this limit for the lines in the folder from now, in bytes: the limit
   * of a new policy (rule 9). A limit that is smaller than the lines in the
   * folder deletes no line: the log keeps them, and counts each next line
   * until the sender deleted enough lines.
   */
  useLimit(bytes: number): void {
    this.limit = bytes;
  }

  /**
   * Calls `follower` each time that the log closes a line file because it
   * is full: then the sender can send it. Not for `closeOpenFile()`, and not
   * at `close()`. The log calls it in `write()`, so it must return at once
   * and never throw.
   */
  whenFileCloses(follower: () => void): void {
    this.followers.push(follower);
  }

  /** Closes the open line file, when a file is open. Then the next line goes to a new file, and the sender can send the closed file. */
  closeOpenFile(): void {
    this.closeFile();
  }

  /**
   * The oldest closed line file of the folder, of each run, or undefined when
   * the folder has none. Never the open file. A crash in the middle of a
   * write can leave a part of a line at the end of a file: the result has
   * only the complete lines. The run is that of the run file of the line
   * file. When that run file is missing or not correct, the run has the run
   * ID of the name and no app version.
   */
  oldestClosedFile(): BufferedFile | undefined {
    const openName = this.file?.name;
    const [name] = readdirSync(this.folder)
      .filter((candidate) => candidate !== openName && BufferedEventLog.lineFileName.test(candidate))
      .sort();
    const parts = name === undefined ? undefined : BufferedEventLog.lineFileName.exec(name)?.groups;
    const [runPrefix, id] = [parts?.["run"], parts?.["id"]];
    if (name === undefined || runPrefix === undefined || id === undefined) return undefined;
    const text = readFileSync(join(this.folder, name), "utf8");
    // The text after the last line end is a part of a line, or nothing.
    const lines = text
      .slice(0, text.lastIndexOf("\n") + 1)
      .split("\n")
      .filter((line) => line !== "");
    return { name, run: { id, appVersion: this.appVersionOf(runPrefix, id) }, lines };
  }

  /**
   * Deletes the first `count` lines of a closed line file, after OTEL
   * accepted them, or refused them for good (rule 11). By default, each
   * line. A file that is already gone changes nothing. Throws for the open
   * file.
   *
   * - When no complete line stays, deletes the file. When it was the last
   *   line file of an earlier run, also deletes the run file of that run. The
   *   run file of this run stays, because the run can write more lines.
   * - Else writes the other lines, in their order, to a new file that takes
   *   the place of the file in one step. Thus after a crash, the folder has
   *   the old file or the new file, never a part of the new file. The next
   *   open deletes a new file that did not take the place of the old file.
   */
  remove(file: BufferedFile, count = file.lines.length): void {
    if (file.name === this.file?.name) throw new Error("The event log cannot delete its open line file.");
    const rest = file.lines.slice(count);
    if (rest.length > 0) {
      this.replace(file.name, rest);
      return;
    }
    const path = join(this.folder, file.name);
    const size = BufferedEventLog.sizeOf(path);
    rmSync(path, { force: true });
    this.bytes = Math.max(0, this.bytes - size);
    const runPrefix = BufferedEventLog.lineFileName.exec(file.name)?.groups?.["run"];
    if (runPrefix === undefined || runPrefix === this.runPrefix) return;
    const lineFiles = readdirSync(this.folder).filter((name) => BufferedEventLog.lineFileName.exec(name)?.groups?.["run"] === runPrefix);
    if (lineFiles.length === 0) rmSync(join(this.folder, `${runPrefix}.run.json`), { force: true });
  }

  /**
   * Writes a gap line `refused-by-otel` (rule 11): OTEL refused `lostLines`
   * lines, and the sender must not send them again. The gap line has the
   * product, the user and the source of `lastLine`, the last line of the
   * refused request. It always goes to the buffer, just after the gap line
   * `log-full` of the lines that did not fit. Throws when `close()` has
   * started.
   */
  writeRefusedGap(lostLines: number, lastLine: string): void {
    this.checkOpen();
    this.writeLostLines();
    const refused = { count: lostLines, origin: BufferedEventLog.originOf(lastLine) };
    this.append(BufferedEventLog.encode(this.gapLine("refused-by-otel", refused, this.sequence.next())));
  }

  /** Writes the line when it fits in the limit, after the gap line `log-full` when lines did not fit. Else counts it (rule 9). */
  protected send(record: CaptureRecord): void {
    const line = BufferedEventLog.encode(record);
    if (!this.fits(line)) {
      this.lost = { count: (this.lost?.count ?? 0) + 1, origin: { product: record.product, source: record.source, user: record.user } };
      return;
    }
    this.writeLostLines();
    this.append(line);
  }

  /** Writes the gap line `log-full` of the lines that did not fit, and closes the open file. */
  protected release(): void {
    try {
      this.writeLostLines();
    } finally {
      this.closeFile();
    }
  }

  /**
   * True when the line fits in the limit: after the gap line `log-full` that
   * must come first, and after the line, the space of one gap line stays
   * free. When the line does not fit, the log counts the bytes of the folder
   * again first, because a file can go in another way, for example when the
   * employee deletes it. It counts at once for the first line that does not
   * fit, and then at most each 5 seconds while it counts lost lines. Thus a
   * full buffer does not read the folder for each line. A line that cannot
   * fit in an empty buffer is not a reason to count again.
   */
  private fits(line: Buffer): boolean {
    const needed = this.lostLinesBytes() + line.length + BufferedEventLog.gapLineSpace;
    if (this.bytes + needed <= this.limit) return true;
    if (needed > this.limit || !this.canCountAgain()) return false;
    this.bytes = BufferedEventLog.lineBytes(this.folder);
    this.lastCount = this.now().getTime();
    return this.bytes + needed <= this.limit;
  }

  /** True for the first line that does not fit, and while the log counts lost lines, when the last count of the folder is 5 seconds old or more, or is in the future of the clock. */
  private canCountAgain(): boolean {
    if (this.lost === undefined || this.lastCount === undefined) return true;
    const elapsed = this.now().getTime() - this.lastCount;
    return elapsed < 0 || elapsed >= BufferedEventLog.countAgainMs;
  }

  /** The most bytes of the gap line `log-full` that must come before the next line: with a seq of the most digits. 0 when no line was lost. */
  private lostLinesBytes(): number {
    const lost = this.lost;
    return lost === undefined ? 0 : BufferedEventLog.encode(this.gapLine("log-full", lost, Number.MAX_SAFE_INTEGER)).length;
  }

  /** Writes the gap line `log-full` with the count of the lines that did not fit, when there are such lines. Then the count starts again. */
  private writeLostLines(): void {
    const lost = this.lost;
    if (lost === undefined) return;
    this.append(BufferedEventLog.encode(this.gapLine("log-full", lost, this.sequence.next())));
    this.lost = undefined;
  }

  /** A gap line of the log about `lost`, with this seq, the time now, and the fixed message of the reason. */
  private gapLine(reason: "log-full" | "refused-by-otel", lost: LostLines, seq: number): GapLine {
    const { product, source, user } = lost.origin;
    const message = reason === "log-full" ? BufferedEventLog.logFullMessage : BufferedEventLog.refusedMessage;
    return { formatVersion: 2, time: this.now().toISOString(), seq, product, source, user, type: "gap", reason, message, lostLines: lost.count };
  }

  /**
   * Writes `lines` to a new file next to the line file `name`, and then gives
   * the new file the name of the old file, in one step. The new file is on
   * the disk before the rename, so that a crash of the laptop cannot leave
   * an empty file. A line file that is already gone changes nothing.
   */
  private replace(name: string, lines: readonly string[]): void {
    const path = join(this.folder, name);
    const old = statSync(path, { throwIfNoEntry: false });
    if (old === undefined) return;
    const newPath = `${path}${BufferedEventLog.newFileEnd}`;
    const text = Buffer.from(lines.map((line) => `${line}\n`).join(""), "utf8");
    // The new file of an earlier error goes first, because the flag "wx" fails when the file exists.
    rmSync(newPath, { force: true });
    const descriptor = openSync(newPath, "wx", BufferedEventLog.fileMode);
    try {
      writeFileSync(descriptor, text);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(newPath, path);
    this.bytes = Math.max(0, this.bytes - old.size) + text.length;
  }

  /**
   * The product, the user and the source of a line of the buffer, for a gap
   * line that counts it. Each format version has one source.
   *
   * - A line of format version 1 has the product "chatgpt". It counts as
   *   "chatgpt-webapp". When the app cannot read the product of the line,
   *   the product is the first product of the list.
   * - The user is "unknown" when the line has no user of its own that is a
   *   string with 1 or more characters, because the contract of a gap line
   *   needs a user that is not empty.
   */
  private static originOf(line: string): LineOrigin {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      value = undefined;
    }
    const user = BufferedEventLog.fieldOf(value, "user");
    const named = BufferedEventLog.fieldOf(value, "product");
    const id = BufferedEventLog.formatVersion1Products.get(named) ?? named;
    return { product: products.find((known) => known === id) ?? products[0], source: "browser", user: typeof user === "string" && user !== "" ? user : "unknown" };
  }

  /** The value of the field `name` of `value`, when `value` is a JSON object with this field of its own. Else undefined. */
  private static fieldOf(value: unknown, name: string): unknown {
    return typeof value === "object" && value !== null && Object.hasOwn(value, name) ? (value as Record<string, unknown>)[name] : undefined;
  }

  /** Writes the line at the end of the open file, or of a new file when the line does not fit in the open file. Closes the file when it is full. */
  private append(line: Buffer): void {
    if (this.file !== undefined && !this.file.fits(line)) this.closeFullFile();
    const file = this.file ?? this.newFile();
    this.file = file;
    file.append(line);
    this.bytes += line.length;
    if (file.full) this.closeFullFile();
  }

  /** The line of the record in a file: its JSON, and a line end, in UTF-8. */
  private static encode(record: CaptureRecord): Buffer {
    return Buffer.from(`${JSON.stringify(record)}\n`, "utf8");
  }

  /** The bytes of the line files of the folder, of each run, also of a part of a line. A file that goes during the count has no bytes. */
  private static lineBytes(folder: string): number {
    return readdirSync(folder)
      .filter((name) => BufferedEventLog.lineFileName.test(name))
      .reduce((sum, name) => sum + BufferedEventLog.sizeOf(join(folder, name)), 0);
  }

  /** The size of the file in bytes, or 0 when the file does not exist. */
  private static sizeOf(path: string): number {
    return statSync(path, { throwIfNoEntry: false })?.size ?? 0;
  }

  /** The app version of the run file of a run, or undefined when the file is missing, is not JSON, or is of another run. */
  private appVersionOf(runPrefix: string, id: string): string | undefined {
    if (runPrefix === this.runPrefix) return this.run.appVersion;
    let runFile: unknown;
    try {
      runFile = JSON.parse(readFileSync(join(this.folder, `${runPrefix}.run.json`), "utf8"));
    } catch {
      return undefined;
    }
    if (typeof runFile !== "object" || runFile === null || !("runId" in runFile) || runFile.runId !== id) return undefined;
    return "appVersion" in runFile && typeof runFile.appVersion === "string" ? runFile.appVersion : undefined;
  }

  /**
   * Deletes what earlier runs left and do not need:
   *
   * - the run file of each earlier run that has no line file: OTEL accepted
   *   all lines of the run, or the run wrote no line;
   * - each new file of a remove with a count that did not take the place of
   *   its line file, because of a crash. The line file has all its lines.
   *
   * A file that the log cannot delete stays. It is small, and the log tries
   * again at the next start.
   */
  private static removeLeftovers(folder: string): void {
    try {
      const names = readdirSync(folder);
      const runsWithLines = new Set(names.map((name) => BufferedEventLog.lineFileName.exec(name)?.groups?.["run"]));
      for (const name of names) {
        const runPrefix = BufferedEventLog.runFileName.exec(name)?.groups?.["run"];
        const isEmptyRun = runPrefix !== undefined && !runsWithLines.has(runPrefix);
        if (isEmptyRun || BufferedEventLog.isNewFile(name)) rmSync(join(folder, name), { force: true });
      }
    } catch {
      // A file that stays changes no line. The capture starts also then.
    }
  }

  /** True for the name of the new file of a remove with a count: the name of a line file, and `.new`. */
  private static isNewFile(name: string): boolean {
    return name.endsWith(BufferedEventLog.newFileEnd) && BufferedEventLog.lineFileName.test(name.slice(0, -BufferedEventLog.newFileEnd.length));
  }

  /**
   * Makes the next line file of the run. The number goes up also when the
   * file cannot open, for example because a file with the name exists. Thus
   * the next line goes to a new name.
   */
  private newFile(): OpenLineFile {
    this.fileCount += 1;
    const name = `${this.runPrefix}_${String(this.fileCount).padStart(BufferedEventLog.numberDigits, "0")}.jsonl`;
    // The flag "ax" makes a new file to add lines to, and fails when the file exists.
    return new OpenLineFile(name, openSync(join(this.folder, name), "ax", BufferedEventLog.fileMode));
  }

  /** Closes the open file because it is full, and tells the followers. */
  private closeFullFile(): void {
    this.closeFile();
    for (const follower of this.followers) follower();
  }

  private closeFile(): void {
    const file = this.file;
    this.file = undefined;
    file?.close();
  }
}
