import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MessageTree, UnreadEvent } from "../../../src/lucidio-app/traffic-record/traffic-line.ts";
import { MessageTreeBytes } from "../message-tree-bytes.ts";
import { ProtobufBytes } from "../protobuf-bytes.ts";
import { RepositoryFolder } from "../repository-folder.ts";

/**
 * The Claude traffic fixtures in test/fixtures/claude/. The README there describes them. A protobuf sample is a tree
 * (rule 15 of the plan of more AI products). The loader gives the bytes that the page sends or receives: it makes
 * the message from the tree, and puts it in a frame or in an event stream when the sample has one.
 */
export class ClaudeFixtures {
  private static readonly folder = RepositoryFolder.path("test", "fixtures", "claude");

  /** The text of a fixture file. */
  static text(name: string): string {
    return readFileSync(join(ClaudeFixtures.folder, name), "utf8");
  }

  /** The tree of a sample of one message (`.message.json`) or of one frame (`.frame.json`). */
  static tree(name: string): MessageTree {
    if (!/\.(?:message|frame)\.json$/.test(name)) throw new Error(`${name} is not a sample of one message or of one frame.`);
    return JSON.parse(ClaudeFixtures.text(name)) as MessageTree;
  }

  /** The trees of the events of a stream sample (`.events.json`), with an `UnreadEvent` for each frame that the recorder did not read. */
  static eventTrees(name: string): (MessageTree | UnreadEvent)[] {
    if (!name.endsWith(".events.json")) throw new Error(`${name} is not a stream sample.`);
    return JSON.parse(ClaudeFixtures.text(name)) as (MessageTree | UnreadEvent)[];
  }

  /** The bytes of the body of a sample of one message, or of one frame with the flag 0. */
  static body(name: string): Uint8Array {
    const message = MessageTreeBytes.message(ClaudeFixtures.tree(name));
    return name.endsWith(".frame.json") ? ProtobufBytes.frame(0, message) : message;
  }

  /** The events of a stream sample, as the page receives them: each a `data` line with base64 of a frame, and the empty line at its end. */
  static events(name: string): string[] {
    return ClaudeFixtures.eventTrees(name).map((event) => `data: ${ProtobufBytes.base64(ClaudeFixtures.frame(event))}\n\n`);
  }

  /** The text of a stream sample, as the page receives it. */
  static stream(name: string): string {
    return ClaudeFixtures.events(name).join("");
  }

  /**
   * The frame of an event: a frame with the flag 0 and the message of the tree, or, for a frame that the recorder did
   * not read, a frame with its flag and as many zero bytes as the sample tells.
   */
  private static frame(event: MessageTree | UnreadEvent): Uint8Array {
    if (!ClaudeFixtures.isUnread(event)) return ProtobufBytes.frame(0, MessageTreeBytes.message(event));
    const flag = /^frame flag (\d+)$/.exec(event.unread)?.[1];
    if (flag === undefined) throw new Error(`An event has the cause "${event.unread}". The loader makes a frame only for the cause "frame flag N".`);
    return ProtobufBytes.frame(Number(flag), new Uint8Array(event.bytes));
  }

  private static isUnread(event: MessageTree | UnreadEvent): event is UnreadEvent {
    return typeof event.unread === "string";
  }
}
