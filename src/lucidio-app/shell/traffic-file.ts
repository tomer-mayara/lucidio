import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";
import type { TrafficLine, TrafficSink } from "../traffic-record/traffic-line.ts";

/**
 * A traffic recording in a local JSON Lines file, in UTF-8 (plan, item 12).
 * `write()` adds each line to the file at once. Thus each line that the file
 * gets stays in the file, also when the app stops without a clean quit. The
 * class does not use Electron. Thus its tests run in Node and Bun.
 *
 * `TrafficFile` writes the lines as it gets them. The lines have no token and
 * no ID of the AI product, because the recorder replaced them with
 * placeholders before it made each line (decision 4). But the lines can have
 * other text of the page, for example a prompt or the name of a file. Thus
 * the file has mode 0600, and each folder that `open()` makes has mode 0700.
 * Only the account of the person who records can read the file or open these
 * folders. A person writes the test samples from the file, and then deletes
 * the file (decision 7).
 *
 * Each start of the app writes a new file. The recorder keeps the values that
 * it replaced only in memory, and starts the numbers of the placeholders
 * again at each start. Thus a numbered placeholder is the same value only in
 * one file, and a file must never get the lines of a later start. A keyed
 * placeholder (`LUCIDIO_PLACEHOLDER_KEY`) is the same value in each file and
 * each call record of the same key.
 */
export class TrafficFile implements TrafficSink {
  /** Only the account of the person who records can open a folder that `open()` makes. */
  private static readonly folderMode = 0o700;
  /** Only the account of the person who records can read and write the file. */
  private static readonly fileMode = 0o600;

  /** The result of the first `close()`. Undefined until `close()` starts. */
  private closing: Promise<void> | undefined;

  private constructor(
    /** The path of the file: the folder and the name. */
    readonly path: string,
    /**
     * The file descriptor. Do not use it after close, because the system can
     * give the number to another file. `write()` refuses lines after close.
     */
    private readonly file: number,
  ) {}

  /**
   * Makes a new file for the start of the app at `start`, in `folder`. Makes
   * the folder and its missing parents with mode 0700, and does not change a
   * folder that exists. Throws when a file with the same name exists. Thus
   * the app never adds lines to an earlier recording.
   */
  static open(folder: string, start: Date): TrafficFile {
    mkdirSync(folder, { recursive: true, mode: TrafficFile.folderMode });
    const path = join(folder, TrafficFile.nameFor(start));
    // The flag "ax" makes a new file to add lines to, and fails when the file exists.
    return new TrafficFile(path, openSync(path, "ax", TrafficFile.fileMode));
  }

  /** Writes the line at the end of the file at once. Throws when `close()` has started. */
  write(line: TrafficLine): void {
    if (this.closing !== undefined) throw new Error("The traffic file is closed.");
    appendFileSync(this.file, `${JSON.stringify(line)}\n`);
  }

  /** Closes the file once. A second call gives the result of the first call. */
  close(): Promise<void> {
    // The file is closing before closeSync() starts. If closeSync() throws, the promise rejects.
    this.closing ??= Promise.resolve().then(() => closeSync(this.file));
    return this.closing;
  }

  /**
   * `traffic-<start time>.jsonl`. The time has "-" in the place of each ":",
   * because some systems, for example Windows, do not accept ":" in a file name.
   */
  private static nameFor(start: Date): string {
    return `traffic-${start.toISOString().replaceAll(":", "-")}.jsonl`;
  }
}
