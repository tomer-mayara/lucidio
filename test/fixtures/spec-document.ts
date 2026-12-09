import { readFileSync } from "node:fs";
import { RepositoryFolder } from "./repository-folder.ts";

/**
 * A document in docs/spec/. The interface tests check its examples against
 * the JSON Schema of a contract, and its tables against the real package.
 */
export class SpecDocument {
  /** The text of each JSON block of the document `name`, for example "policy-file.md", in the order of the document. */
  static jsonBlocks(name: string): string[] {
    return SpecDocument.jsonBlocksIn(SpecDocument.read(name));
  }

  /** The text of each JSON block of a Markdown text, in its order. Only a block with no indent counts. */
  static jsonBlocksIn(markdown: string): string[] {
    return [...markdown.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
  }

  /**
   * The rows of the first table after the heading `heading` of the document
   * `name`, for example "## What the package installs": the text of each
   * cell, with no header row. Throws when the document has no such heading.
   */
  static table(name: string, heading: string): string[][] {
    const lines = SpecDocument.read(name).split("\n");
    const start = lines.indexOf(heading);
    if (start < 0) throw new Error(`${name} has no heading "${heading}".`);
    const first = lines.findIndex((line, index) => index > start && line.startsWith("|"));
    const end = lines.findIndex((line, index) => index > first && !line.startsWith("|"));
    return lines.slice(first + 2, end < 0 ? undefined : end).map((row) => row.slice(1, -1).split("|").map((cell) => cell.trim()));
  }

  private static read(name: string): string {
    return readFileSync(RepositoryFolder.path("docs", "spec", name), "utf8");
  }
}
