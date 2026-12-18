import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MessageTree, ProtobufTree, UnreadEvent } from "../../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ConnectCompressions } from "../connect-compressions.ts";
import { MessageTreeBytes } from "../message-tree-bytes.ts";
import { ProtobufBytes } from "../protobuf-bytes.ts";
import { RepositoryFolder } from "../repository-folder.ts";

/**
 * The tree of a compressed message of a stream event: the name of the compression, and the tree of the message (rule
 * 15). `traffic-line.ts` has this type with no export, so this name takes it from `ProtobufTree`.
 */
export type CompressedEvent = Extract<ProtobufTree, { readonly compressed: unknown }>;

/**
 * The Claude traffic fixtures in test/fixtures/claude/. The README there describes them. A protobuf sample is a tree
 * (rule 15 of the plan of more AI products). The loader gives the bytes that the page sends or receives: it makes
 * the message from the tree, and puts it in a frame or in an event stream when the sample has one. A sample of a
 * response of the type `application/connect+proto` (`.frames.json`) gives its frames, one after the other. When the
 * tree of an event or of a frame names a compression, the loader compresses the message with it, with `node:zlib`.
 * The app has no such code: it only removes a compression.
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

  /**
   * The text in `2.15.4` of a prompt sample with one value of `2.15`: all the text of a file that the page sends inside
   * the prompt (ticket T38), or of a text that the person pasted (ticket T42). Throws when the sample has no such text.
   */
  static textInside(name: string): string {
    const prompt = ClaudeFixtures.tree(name)["2"] as Record<string, Record<string, unknown> | undefined> | undefined;
    const text = prompt?.["15"]?.["4"];
    if (typeof text !== "string" || text === "") throw new Error(`${name} has no text in 2.15.4.`);
    return text;
  }

  /**
   * The trees of the events of a stream sample (`.events.json`): a message, a compressed message, or an `UnreadEvent`
   * for each frame that the recorder did not read.
   */
  static eventTrees(name: string): (ProtobufTree | UnreadEvent)[] {
    if (!name.endsWith(".events.json")) throw new Error(`${name} is not a stream sample.`);
    return JSON.parse(ClaudeFixtures.text(name)) as (ProtobufTree | UnreadEvent)[];
  }

  /**
   * The trees of the frames of a sample of a response of the type `application/connect+proto` (`.frames.json`), in
   * the form of `eventTrees()`: a message, a compressed message, or an `UnreadEvent` for each frame that the recorder
   * did not read (ticket T40).
   */
  static frameTrees(name: string): (ProtobufTree | UnreadEvent)[] {
    if (!name.endsWith(".frames.json")) throw new Error(`${name} is not a sample of a response of the type application/connect+proto.`);
    return JSON.parse(ClaudeFixtures.text(name)) as (ProtobufTree | UnreadEvent)[];
  }

  /**
   * The bytes of the body of a sample of one message, of one frame with the flag 0, or of a response of the type
   * `application/connect+proto`. The body of such a response is the frames of the sample, one after the other, with
   * nothing between them: no base64 and no event.
   */
  static body(name: string): Uint8Array {
    if (name.endsWith(".frames.json")) return ProtobufBytes.frames(...ClaudeFixtures.framesOf(ClaudeFixtures.frameTrees(name)));
    const message = MessageTreeBytes.message(ClaudeFixtures.tree(name));
    return name.endsWith(".frame.json") ? ProtobufBytes.frame(0, message) : message;
  }

  /** The events of a stream sample, as the page receives them: each a `data` line with base64 of a frame, and the empty line at its end. */
  static events(name: string): string[] {
    return ClaudeFixtures.eventsOf(ClaudeFixtures.eventTrees(name));
  }

  /** The events of these trees, in the form of `events()`. The test site of Claude makes its stream from the trees of the samples. */
  static eventsOf(trees: readonly (ProtobufTree | UnreadEvent)[]): string[] {
    return trees.map((event) => `data: ${ProtobufBytes.base64(ClaudeFixtures.frame(event))}\n\n`);
  }

  /**
   * The frame of each of these trees, in the form of the items of a `.frames.json` sample. A test can join them into
   * the body of a response of the type `application/connect+proto`, also from the trees of an event stream (ticket T37).
   */
  static framesOf(trees: readonly (ProtobufTree | UnreadEvent)[]): Uint8Array[] {
    return trees.map((tree) => ClaudeFixtures.frame(tree));
  }

  /** The text of a stream sample, as the page receives it. */
  static stream(name: string): string {
    return ClaudeFixtures.events(name).join("");
  }

  /**
   * The frame of an event, or of an item of a response of the type `application/connect+proto`. For a message: a
   * frame with the flag 0 and the message of the tree. For a compressed message: a frame with the flag 1, and the
   * message of the tree with the compression that the tree names. For a frame that the recorder did not read: a frame
   * with its flag and as many zero bytes as the sample tells.
   */
  private static frame(event: ProtobufTree | UnreadEvent): Uint8Array {
    if (ClaudeFixtures.isUnread(event)) {
      const flag = /^frame flag (\d+)$/.exec(event.unread)?.[1];
      if (flag === undefined) throw new Error(`An item has the cause "${event.unread}". The loader makes a frame only for the cause "frame flag N".`);
      return ProtobufBytes.frame(Number(flag), new Uint8Array(event.bytes));
    }
    if (!ClaudeFixtures.isCompressed(event)) return ProtobufBytes.frame(0, MessageTreeBytes.message(event));
    const compression = ConnectCompressions.all.find(({ name }) => name === event.compressed);
    if (compression === undefined) throw new Error(`An item has the compression "${event.compressed}". The loader knows gzip, zstd and br.`);
    return ProtobufBytes.frame(1, compression.compress(MessageTreeBytes.message(event.message)));
  }

  private static isUnread(event: ProtobufTree | UnreadEvent): event is UnreadEvent {
    return "unread" in event;
  }

  private static isCompressed(event: ProtobufTree): event is CompressedEvent {
    return typeof event.compressed === "string";
  }
}
