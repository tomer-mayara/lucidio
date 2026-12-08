import { appendFileSync, closeSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CaptureRecord } from "./capture-record.ts";
import { EventLog } from "./event-log.ts";

/** One start of the app. `main.ts` gives it to the send buffer. */
export interface AppRun {
  /** A random UUID for each start of the app. Later, the OTEL `service.instance.id` of the lines of the run. */
  readonly id: string;
  /** When the app started. */
  readonly start: Date;
  /** The version of the app. Later, the OTEL `service.version` of the lines of the run. */
  readonly appVersion: string;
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
 * stay in the folder. Later, the app sends the files to OTEL.
 *
 * - It writes each line at once at the end of the open line file. Thus a
 *   line that it took is in the file also when the app stops without a
 *   clean quit, for example after a crash. It holds no line at `close()`.
 * - It closes the open line file at 1 MiB or at 1000 lines. A line that does
 *   not fit in the open file goes to a new file. Thus a file has at most
 *   1 MiB, or one line that is larger. It makes a line file only for a line.
 * - Each start of the app is a run. The name of each file of the run starts
 *   with the start time of the run and the run ID. The name of a line file
 *   then has the number of the file in the run. Thus the names sort in the
 *   order of the lines. The run file has the run ID, the start time and the
 *   version of the app.
 * - It makes the folder and its missing parents with mode 0700, and each
 *   file with mode 0600. Thus only the employee's account can read the
 *   lines. It does not change a folder that exists.
 * - It never writes to a file that exists. Thus the files of an earlier run
 *   stay as they are.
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

  /** The file that takes the next line, or undefined when no file is open. */
  private file: OpenLineFile | undefined;
  /** The number of the last line file of the run. 0 before the first line. */
  private fileCount = 0;

  private constructor(
    private readonly folder: string,
    /** The start of each file name of the run: the start time, with "-" in the place of each ":", and the run ID. */
    private readonly runPrefix: string,
  ) {
    super();
  }

  /**
   * Opens the log of `run` in `folder`. Makes the folder, and the run file at
   * once. Throws when the run file exists.
   */
  static open(folder: string, run: AppRun): BufferedEventLog {
    mkdirSync(folder, { recursive: true, mode: BufferedEventLog.folderMode });
    // Some systems, for example Windows, do not accept ":" in a file name.
    const runPrefix = `${run.start.toISOString().replaceAll(":", "-")}_${run.id}`;
    const runFile = { runId: run.id, start: run.start.toISOString(), appVersion: run.appVersion };
    // The flag "wx" makes a new file, and fails when the file exists.
    writeFileSync(join(folder, `${runPrefix}.run.json`), `${JSON.stringify(runFile)}\n`, { flag: "wx", mode: BufferedEventLog.fileMode });
    return new BufferedEventLog(folder, runPrefix);
  }

  protected send(record: CaptureRecord): void {
    const line = Buffer.from(`${JSON.stringify(record)}\n`, "utf8");
    if (this.file !== undefined && !this.file.fits(line)) this.closeFile();
    const file = this.file ?? this.newFile();
    this.file = file;
    file.append(line);
    if (file.full) this.closeFile();
  }

  protected release(): void {
    this.closeFile();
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
    return new OpenLineFile(openSync(join(this.folder, name), "ax", BufferedEventLog.fileMode));
  }

  private closeFile(): void {
    const file = this.file;
    this.file = undefined;
    file?.close();
  }
}
