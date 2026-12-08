import { appendFileSync, closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CaptureRecord } from "./capture-record.ts";
import { EventLog } from "./event-log.ts";
import type { LogBatch } from "./otlp-log-exporter.ts";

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
 * - It never writes to a file that exists. Thus the files of an earlier run
 *   stay as they are, until OTEL accepts them.
 */
export class BufferedEventLog extends EventLog {
  /** The name of the folder in the data folder of the app. */
  static readonly folderName = "event-log";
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

  private constructor(
    private readonly folder: string,
    /** The start of each file name of the run: the start time, with "-" in the place of each ":", and the run ID. */
    private readonly runPrefix: string,
    private readonly run: AppRun,
  ) {
    super();
  }

  /**
   * Opens the log of `run` in `folder`. Makes the folder, and the run file at
   * once. Deletes the run file of each earlier run that has no line file.
   * Throws when the run file exists.
   */
  static open(folder: string, run: AppRun): BufferedEventLog {
    mkdirSync(folder, { recursive: true, mode: BufferedEventLog.folderMode });
    BufferedEventLog.removeEmptyRuns(folder);
    // Some systems, for example Windows, do not accept ":" in a file name.
    const runPrefix = `${run.start.toISOString().replaceAll(":", "-")}_${run.id}`;
    const runFile = { runId: run.id, start: run.start.toISOString(), appVersion: run.appVersion };
    // The flag "wx" makes a new file, and fails when the file exists.
    writeFileSync(join(folder, `${runPrefix}.run.json`), `${JSON.stringify(runFile)}\n`, { flag: "wx", mode: BufferedEventLog.fileMode });
    return new BufferedEventLog(folder, runPrefix, run);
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
   * Deletes a closed line file, after OTEL accepted it. When it was the last
   * line file of an earlier run, also deletes the run file of that run. The
   * run file of this run stays, because the run can write more lines. A file
   * that is already gone changes nothing. Throws for the open file.
   */
  remove(file: BufferedFile): void {
    if (file.name === this.file?.name) throw new Error("The event log cannot delete its open line file.");
    rmSync(join(this.folder, file.name), { force: true });
    const runPrefix = BufferedEventLog.lineFileName.exec(file.name)?.groups?.["run"];
    if (runPrefix === undefined || runPrefix === this.runPrefix) return;
    const lineFiles = readdirSync(this.folder).filter((name) => BufferedEventLog.lineFileName.exec(name)?.groups?.["run"] === runPrefix);
    if (lineFiles.length === 0) rmSync(join(this.folder, `${runPrefix}.run.json`), { force: true });
  }

  protected send(record: CaptureRecord): void {
    const line = Buffer.from(`${JSON.stringify(record)}\n`, "utf8");
    if (this.file !== undefined && !this.file.fits(line)) this.closeFullFile();
    const file = this.file ?? this.newFile();
    this.file = file;
    file.append(line);
    if (file.full) this.closeFullFile();
  }

  protected release(): void {
    this.closeFile();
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
   * Deletes the run file of each earlier run that has no line file: OTEL
   * accepted all lines of the run, or the run wrote no line. A file that the
   * log cannot delete stays. It is small, and the log tries again at the
   * next start.
   */
  private static removeEmptyRuns(folder: string): void {
    try {
      const names = readdirSync(folder);
      const runsWithLines = new Set(names.map((name) => BufferedEventLog.lineFileName.exec(name)?.groups?.["run"]));
      for (const name of names) {
        const runPrefix = BufferedEventLog.runFileName.exec(name)?.groups?.["run"];
        if (runPrefix !== undefined && !runsWithLines.has(runPrefix)) rmSync(join(folder, name), { force: true });
      }
    } catch {
      // A run file that stays changes no line. The capture starts also then.
    }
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
