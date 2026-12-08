import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** One line file of the send buffer, as the check reads it. */
interface BufferLineFile {
  readonly name: string;
  /** The size of the file, in bytes. */
  readonly bytes: number;
  /** Each line, with no line end. */
  readonly lines: readonly string[];
}

/**
 * Reads the line files of the send buffer, in the order of their names: the
 * order of the lines (plan of the policy file and the OTEL records, rule 8).
 * The sender can delete a file during the read: then the file is not in the
 * result.
 */
export class SendBufferFiles {
  /** The line files of the folder. */
  static read(folder: string): BufferLineFile[] {
    const names = readdirSync(folder)
      .filter((name) => name.endsWith(".jsonl"))
      .sort();
    return names.flatMap((name) => {
      const bytes = SendBufferFiles.contents(join(folder, name));
      if (bytes === undefined) return [];
      const lines = bytes.toString("utf8").split("\n");
      return [{ name, bytes: bytes.length, lines: lines.filter((line) => line !== "") }];
    });
  }

  /** Each line of the line files of the folder, in their order. */
  static lines(folder: string): string[] {
    return SendBufferFiles.read(folder).flatMap((file) => file.lines);
  }

  /** The bytes of the file, or undefined when the file went. */
  private static contents(path: string): Buffer | undefined {
    try {
      return readFileSync(path);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    }
  }
}
