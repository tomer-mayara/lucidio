import { readFileSync } from "node:fs";
import { RepositoryFolder } from "./repository-folder.ts";

/** A document in docs/spec/. The interface tests check its examples against the JSON Schema of a contract. */
export class SpecDocument {
  /** The text of each JSON block of the document `name`, for example "policy-file.md", in the order of the document. */
  static jsonBlocks(name: string): string[] {
    const document = readFileSync(RepositoryFolder.path("docs", "spec", name), "utf8");
    return [...document.matchAll(/^```json\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
  }
}
