import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/** A file as Playwright gives it to a file input of a page. */
export interface FilePayload {
  readonly name: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
}

/**
 * A file that the employee attaches in a scenario: text of an exact size in
 * bytes, with a marker that no other file has, so that a step can search for
 * the content. The media type comes from the extension of the name.
 */
export class TestFile {
  /** The size of a file when the scenario does not give one. */
  private static readonly defaultSize = 2048;
  private static readonly mediaTypes: ReadonlyMap<string, string> = new Map([
    ["csv", "text/csv"],
    ["md", "text/markdown"],
    ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ]);

  /** A text that only the content of this file has. */
  readonly marker = `Lucidio test file ${randomUUID()}`;
  /** The content. It is ASCII, so each character is one byte. */
  readonly content: string;
  readonly mimeType: string;

  constructor(
    readonly name: string,
    size = TestFile.defaultSize,
  ) {
    const mimeType = TestFile.mediaTypes.get(name.slice(name.lastIndexOf(".") + 1));
    assert.ok(mimeType !== undefined, `The test has no media type for ${name}`);
    const start = `${this.marker}\n`;
    assert.ok(size >= start.length, `${name} must have ${start.length} bytes or more, for its marker`);
    this.mimeType = mimeType;
    this.content = start.padEnd(size, "x");
  }

  /** The file for a file input of a page. */
  get payload(): FilePayload {
    return { name: this.name, mimeType: this.mimeType, buffer: Buffer.from(this.content, "ascii") };
  }
}
