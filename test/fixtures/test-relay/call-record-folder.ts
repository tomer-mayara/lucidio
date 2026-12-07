import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Poll } from "../poll.ts";

/** A line of a call record, as a test reads it (plan of Phase 0 task 6, rule 7). */
export interface CallRecordLine {
  readonly kind: string;
  readonly [field: string]: unknown;
}

/**
 * The folder of the call records in a test: a folder that does not exist yet,
 * in a new temporary folder. The laptop part makes it, and each start of the
 * laptop part writes a new file in it (plan of Phase 0 task 6, rule 7).
 * `remove()` deletes the temporary folder and its files.
 */
export class CallRecordFolder {
  private constructor(
    private readonly parent: string,
    /** The folder of the call records. */
    readonly path: string,
  ) {}

  static async create(): Promise<CallRecordFolder> {
    const parent = await mkdtemp(join(tmpdir(), "lucidio-call-record-test-"));
    return new CallRecordFolder(parent, join(parent, "call-record"));
  }

  /** The names of the files, in the order of their start times. Empty when the folder does not exist yet. */
  async files(): Promise<string[]> {
    try {
      return (await readdir(this.path)).sort();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
      throw error;
    }
  }

  /**
   * The text of each file, as the laptop part wrote it, the files in the
   * order of their start times. The files in `skipped` do not count.
   */
  async texts(skipped: readonly string[] = []): Promise<string[]> {
    const names = (await this.files()).filter((name) => !skipped.includes(name));
    return Promise.all(names.map((name) => readFile(join(this.path, name), "utf8")));
  }

  /**
   * The lines of each file, in their order, the files in the order of their
   * start times. A line with no line end is not complete: the laptop part
   * can still write it. The files in `skipped` do not count, so that a test
   * can read only the files of a later start.
   */
  async lines(skipped: readonly string[] = []): Promise<CallRecordLine[]> {
    return (await this.texts(skipped)).flatMap((text) =>
      text
        .split("\n")
        .slice(0, -1)
        .map((line) => CallRecordFolder.parse(line)),
    );
  }

  /** Waits until `find` gives a value for the lines of the call record. The files in `skipped` do not count. Resolves with the value. */
  waitFor<T>(what: string, find: (lines: readonly CallRecordLine[]) => T | undefined, skipped: readonly string[] = []): Promise<T> {
    return Poll.until(what, async () => find(await this.lines(skipped)));
  }

  /** Deletes the folder and its files. */
  remove(): Promise<void> {
    return rm(this.parent, { recursive: true, force: true });
  }

  private static parse(text: string): CallRecordLine {
    const line: unknown = JSON.parse(text);
    if (typeof line !== "object" || line === null || !("kind" in line) || typeof line.kind !== "string") {
      throw new Error(`The call record has a line with no kind: ${text}`);
    }
    return { ...line, kind: line.kind };
  }
}
