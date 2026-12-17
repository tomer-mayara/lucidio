import type { ThinkingKind } from "../../audit-log/capture-record.ts";
import { JsonObject } from "../json-object.ts";

/** One entry of the scratch pad: a note, a thought or a recap. Patches can change its text until its message ends. */
export interface ScratchPadEntry {
  readonly kind: ThinkingKind;
  readonly text: string;
}

/** What a message of the scratch pad uses of its message in the answer stream. */
interface StreamedMessage {
  /** The text of the message so far: its parts, and each append of the stream. */
  readonly text: string;
  /** True when the stream added a message after this one. Then no event changes this message. */
  readonly closed: boolean;
  /** The role of the last author of the message, for example `assistant` or `tool`. */
  readonly role: string | undefined;
  /** True when the last metadata of the message hides it from the conversation (`is_visually_hidden_from_conversation`). */
  readonly hidden: boolean;
}

/** The note of a commentary message. Its text is the text of the message so far. */
class Note implements ScratchPadEntry {
  readonly kind = "note";

  constructor(private readonly message: StreamedMessage) {}

  get text(): string {
    return this.message.text;
  }
}

/** One thought of a `thoughts` message. The page shows its summary, or its content when the summary is empty. */
class Thought implements ScratchPadEntry {
  readonly kind = "thought";

  private constructor(
    private summary: string,
    private content: string,
  ) {}

  /** The thought of an item of `content.thoughts`. An item that is not an object gives a thought with no text. */
  static from(item: unknown): Thought {
    const fields = JsonObject.from(item);
    return new Thought(fields?.string("summary") ?? "", fields?.string("content") ?? "");
  }

  get text(): string {
    return this.summary === "" ? this.content : this.summary;
  }

  /** Takes a new value of the field `summary` or `content`. */
  replace(field: string, value: unknown): void {
    if (typeof value !== "string") return;
    if (field === "summary") this.summary = value;
    if (field === "content") this.content = value;
  }
}

/**
 * A message of the scratch pad that the page shows while the model works
 * (plan, rule 10), with its entries:
 *
 * - A note: a message on the `commentary` channel to `all`, or with no
 *   recipient. Its text is the text of the message. The markers of a
 *   subagent go to other recipients, so they are never notes.
 * - The thoughts of a message whose content type is `thoughts`: one entry for
 *   each item of `content.thoughts`.
 * - A recap: a message whose content type is `reasoning_recap`. Its text is
 *   its `content.content`, for example "Worked for 27s".
 *
 * A message that is a tool message when it comes is never in the scratch
 * pad: the answer stream gives it no `ScratchPadMessage`. The page shows the
 * entries only of an assistant message that is not hidden from the
 * conversation (`is_visually_hidden_from_conversation`).
 * Later events can change the author and the metadata of the message. Thus
 * the reader asks if the message is `visible` when the message ends, with
 * the last author and metadata that the message has then.
 *
 * Patches change the thoughts while the model works:
 *
 * - `append` to `/message/content/thoughts` adds a list of thoughts.
 * - `replace` of `/message/content/thoughts/N/summary` or `/N/content` changes
 *   thought N. A replace of `/N/finished` does not change what the page shows.
 * - `truncate` of `/message/content/thoughts` keeps the first `v` thoughts.
 *
 * A change of another path does not change the thoughts.
 */
export class ScratchPadMessage {
  private static readonly thoughtsPath = "/message/content/thoughts";
  /** The path of the summary or the content of one thought, with the index of the thought and the field. */
  private static readonly thoughtTextPath = /^\/message\/content\/thoughts\/(0|[1-9][0-9]*)\/(summary|content)$/;

  private constructor(
    private readonly message: StreamedMessage,
    /** The one entry of a note or a recap. Undefined for a thoughts message, whose entries are its thoughts. */
    private readonly entry: ScratchPadEntry | undefined,
    private readonly thoughts: Thought[] = [],
  ) {}

  /** The scratch-pad message of the message of an event, or undefined for a message that is not in the scratch pad. */
  static of(fields: JsonObject, message: StreamedMessage): ScratchPadMessage | undefined {
    const content = fields.object("content");
    const type = content?.string("content_type");
    if (type === "thoughts") {
      const items = content?.array("thoughts") ?? [];
      return new ScratchPadMessage(message, undefined, items.map((item) => Thought.from(item)));
    }
    if (type === "reasoning_recap") return new ScratchPadMessage(message, { kind: "recap", text: content?.string("content") ?? "" });
    return ScratchPadMessage.isNote(fields) ? new ScratchPadMessage(message, new Note(message)) : undefined;
  }

  /** The entries of the message so far, in their order. */
  get entries(): readonly ScratchPadEntry[] {
    return this.entry === undefined ? this.thoughts : [this.entry];
  }

  /** True when the stream added a message after this one. Then the entries do not change. */
  get ended(): boolean {
    return this.message.closed;
  }

  /** True when the page shows the entries: the last author of the message is the assistant, and its last metadata does not hide it. */
  get visible(): boolean {
    return this.message.role === "assistant" && !this.message.hidden;
  }

  /** Takes a change of the message. Only a change of the thoughts of a thoughts message has an effect. */
  change(path: string | undefined, op: string | undefined, value: unknown): void {
    if (this.entry !== undefined || path === undefined) return;
    if (path === ScratchPadMessage.thoughtsPath) {
      if (op === "append" && Array.isArray(value)) {
        const items: readonly unknown[] = value;
        this.thoughts.push(...items.map((item) => Thought.from(item)));
      }
      if (op === "truncate" && typeof value === "number" && Number.isInteger(value) && value >= 0) this.thoughts.splice(value);
      return;
    }
    const thoughtText = op === "replace" ? ScratchPadMessage.thoughtTextPath.exec(path) : null;
    if (thoughtText !== null) this.thoughts.at(Number(thoughtText[1]))?.replace(thoughtText[2], value);
  }

  /** True for a note: a message on the commentary channel to all, or with no recipient. */
  private static isNote(fields: JsonObject): boolean {
    return fields.string("channel") === "commentary" && (fields.text("recipient") ?? "all") === "all";
  }
}
