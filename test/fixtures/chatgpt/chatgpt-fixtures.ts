import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RepositoryFolder } from "../repository-folder.ts";

/** The ChatGPT traffic fixtures in test/fixtures/chatgpt/. The README there describes them. */
export class ChatGptFixtures {
  private static readonly folder = RepositoryFolder.path("test", "fixtures", "chatgpt");

  /** The text of a fixture file. */
  static text(name: string): string {
    return readFileSync(join(ChatGptFixtures.folder, name), "utf8");
  }

  /** The events of an answer stream fixture, each with the empty line at its end. */
  static events(name: string): string[] {
    return ChatGptFixtures.text(name)
      .split(/(?<=\n\n)/)
      .filter((event) => event.trim() !== "");
  }

  /** The frames of a WebSocket fixture, each as the JSON text that the page received. */
  static frames(name: string): string[] {
    const frames: unknown = JSON.parse(ChatGptFixtures.text(name));
    if (!Array.isArray(frames)) throw new Error(`${name} is not a JSON array of frames.`);
    return frames.map((frame) => JSON.stringify(frame));
  }
}
