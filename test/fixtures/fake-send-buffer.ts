import type { BufferedFile } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import type { SendBuffer } from "../../src/lucidio-app/audit-log/otel-sender.ts";

/** A gap line `refused-by-otel` that the sender wrote to the buffer: the count, and the last line of the refused request. */
export interface RefusedGap {
  readonly lostLines: number;
  readonly lastLine: string;
}

/**
 * A send buffer in memory, for the unit tests of the sender. It has closed
 * files, oldest first, and the lines of the open file. A test can close the
 * open file as a full file, which tells the followers, and can make each
 * read, delete or write fail. It keeps each gap line that the sender wrote.
 */
export class FakeSendBuffer implements SendBuffer {
  /** The run of the files of this run. */
  static readonly run = { id: "9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86", appVersion: "0.2.0" };

  /** The closed files, oldest first. A file that lost its first lines has only the other lines. */
  readonly closed: BufferedFile[] = [];
  /** The names of the deleted files, in their order. */
  readonly removed: string[] = [];
  /** The gap lines `refused-by-otel` that the sender wrote, in their order. */
  readonly refusedGaps: RefusedGap[] = [];
  /** When set, each read, each delete and each write throws this error. */
  failure: Error | undefined;
  /** The lines of the open file. */
  private open: string[] = [];
  private fileCount = 0;
  private readonly followers: (() => void)[] = [];

  /** Adds a closed file with these lines, for example a file of an earlier run. Gives its name. */
  addClosedFile(lines: readonly string[], run: BufferedFile["run"] = FakeSendBuffer.run): string {
    this.fileCount += 1;
    const name = `file-${this.fileCount}`;
    this.closed.push({ name, run, lines });
    return name;
  }

  /** Writes lines to the open file. */
  write(...lines: readonly string[]): void {
    this.open.push(...lines);
  }

  /** Closes the open file because it is full, and tells the followers, as the event log does. */
  closeFullFile(): void {
    this.closeOpenFile();
    for (const follower of this.followers) follower();
  }

  /** The names of the closed files that the buffer still has. */
  get closedNames(): string[] {
    return this.closed.map((file) => file.name);
  }

  /** The lines of the closed files that the buffer still has, file by file. */
  get closedLines(): (readonly string[])[] {
    return this.closed.map((file) => file.lines);
  }

  whenFileCloses(follower: () => void): void {
    this.followers.push(follower);
  }

  closeOpenFile(): void {
    if (this.failure !== undefined) throw this.failure;
    if (this.open.length === 0) return;
    this.addClosedFile(this.open);
    this.open = [];
  }

  oldestClosedFile(): BufferedFile | undefined {
    if (this.failure !== undefined) throw this.failure;
    return this.closed[0];
  }

  remove(file: BufferedFile, count = file.lines.length): void {
    if (this.failure !== undefined) throw this.failure;
    const index = this.closed.indexOf(file);
    if (index < 0) throw new Error(`The buffer has no file ${file.name} with these lines.`);
    const rest = file.lines.slice(count);
    if (rest.length > 0) {
      this.closed[index] = { ...file, lines: rest };
      return;
    }
    this.closed.splice(index, 1);
    this.removed.push(file.name);
  }

  writeRefusedGap(lostLines: number, lastLine: string): void {
    if (this.failure !== undefined) throw this.failure;
    this.refusedGaps.push({ lostLines, lastLine });
  }
}
