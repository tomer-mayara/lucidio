import type { MessageTree, ProtobufTree, UnreadEvent } from "../../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../claude/claude-fixtures.ts";

/** One event of a stream sample: a message, a compressed message, or a frame that the recorder did not read. */
type EventTree = ProtobufTree | UnreadEvent;

/** A conversation of the test Claude, as its stream names it. */
export interface StreamConversation {
  /** The conversation ID. */
  readonly id: string;
  /** The model of the conversation. */
  readonly model: string;
  /** The title of the conversation, or undefined to keep the fake title of the sample. */
  readonly title?: string | undefined;
}

/** A prompt of the page, as the stream names it. */
export interface StreamPrompt {
  /** The ID of the prompt message, from `2.1` of the prompt. */
  readonly promptId: string;
  /** The ID of the answer message, from `2.2` of the prompt. */
  readonly answerId: string;
  /** The text of the prompt, from `2.3`. */
  readonly text: string;
  /** The ID of the page, from `1.1.1` of the prompt. */
  readonly pageId: string;
  /** The counter of the page, from `1.1.2` of the prompt. */
  readonly counter: number;
}

/**
 * The events of the answer stream of the test Claude (plan of more AI
 * products, ticket T15). Each event is an event of a stream sample of the
 * fixtures of Claude, with the IDs, the model, the texts and the counter of
 * the page of the test. Thus each event has the form of the fixtures, and
 * the same events are compressed with gzip as in the sample. Each method
 * gives the events as the page receives them: a `data` line with base64 of a
 * frame.
 *
 * - The start of the stream of a new conversation: the first four events of
 *   answer-complete.response.events.json, with the model of the conversation.
 * - The start of a stream with a position: the two heartbeats at the start
 *   of answer-reopened-conversation.response.events.json. They name no model.
 * - The stream of a conversation that the page opens from the list:
 *   conversation-opened.response.events.json, with no compressed frame that
 *   the recorder did not read. The stream ends with the frame with the flag 2.
 * - The events at a prompt, and the events of its answer:
 *   answer-complete.response.events.json, from its fifth event. The text of
 *   the answer comes in parts, one for each word.
 */
export class ClaudeStreamEvents {
  /** The fake values of the samples that the test replaces. */
  private static readonly sample = {
    conversationId: "00000000-0000-4000-8000-0000000c0001",
    promptId: "00000000-0000-4000-8000-0000000a0001",
    answerId: "00000000-0000-4000-8000-0000000b0001",
    model: "claude-a",
    title: "Short greeting",
    promptText: "Say hello in one short sentence.",
    pageId: "fake_000000000000001",
  } as const;
  /** The events of a complete answer, from the start of the stream to its end. */
  private static readonly complete = ClaudeFixtures.eventTrees("answer-complete.response.events.json");
  /** The index of the event in `complete` that names the prompt action first. The events before it come before the prompt. */
  private static readonly promptIndex = 4;
  /** The index of the event in `complete` that names the answer message first. The events before it come at the prompt. */
  private static readonly answerIndex = 14;

  /** The events at the start of the stream of a new conversation, before its first prompt. */
  static newConversation(conversation: StreamConversation): string[] {
    const events = ClaudeStreamEvents.complete.slice(0, ClaudeStreamEvents.promptIndex);
    return ClaudeFixtures.eventsOf(events.map((event) => ClaudeStreamEvents.replaced(event, ClaudeStreamEvents.values(conversation))));
  }

  /** The events at the start of a stream with a position: two heartbeats, and no model. */
  static resumed(): string[] {
    return ClaudeFixtures.eventsOf(ClaudeFixtures.eventTrees("answer-reopened-conversation.response.events.json").slice(0, 2));
  }

  /**
   * The events of the stream of a conversation that the page opens from the
   * list: the title and the model of the conversation, and the end of the
   * stream. The frame that the recorder did not read in the sample is not
   * there: its message is not known.
   */
  static opened(conversation: StreamConversation): string[] {
    const events = ClaudeFixtures.eventTrees("conversation-opened.response.events.json").filter((event) => !ClaudeStreamEvents.isCompressedUnread(event));
    return ClaudeFixtures.eventsOf(events.map((event) => ClaudeStreamEvents.replaced(event, ClaudeStreamEvents.values(conversation))));
  }

  /** The events at a prompt: the action came, the conversation, and the prompt in the stream. */
  static prompt(conversation: StreamConversation, prompt: StreamPrompt): string[] {
    const events = ClaudeStreamEvents.complete.slice(ClaudeStreamEvents.promptIndex, ClaudeStreamEvents.answerIndex);
    return ClaudeStreamEvents.ofPrompt(events, conversation, prompt);
  }

  /**
   * The events of the answer of a prompt with the text `text`: the answer
   * message, the text block with the first word, one part for each other
   * word, the complete text block, the limits, the event that ends the
   * answer, and a heartbeat. The stream stays open: no frame with the flag 2
   * comes.
   */
  static answer(conversation: StreamConversation, prompt: StreamPrompt, text: string): string[] {
    const { complete, answerIndex } = ClaudeStreamEvents;
    const [first = "", ...others] = text.match(/\s*\S+/g) ?? [];
    const sampleText = ClaudeStreamEvents.blockText(complete[answerIndex + 4]);
    const blockStart = ClaudeStreamEvents.replaced(complete[answerIndex + 1], new Map([[ClaudeStreamEvents.blockText(complete[answerIndex + 1]), first]]));
    const parts = others.map((part) => ClaudeStreamEvents.replaced(complete[answerIndex + 2], new Map([[ClaudeStreamEvents.partText(complete[answerIndex + 2]), part]])));
    const rest = complete.slice(answerIndex + 4, -1).map((event) => ClaudeStreamEvents.replaced(event, new Map([[sampleText, text]])));
    return ClaudeStreamEvents.ofPrompt([complete[answerIndex], blockStart, ...parts, ...rest], conversation, prompt);
  }

  /** The events with the values of the conversation and of the prompt, and with the counter of the page in each action that they name. */
  private static ofPrompt(events: readonly (EventTree | undefined)[], conversation: StreamConversation, prompt: StreamPrompt): string[] {
    const { sample } = ClaudeStreamEvents;
    const values = ClaudeStreamEvents.values(conversation);
    for (const [from, to] of [
      [sample.promptId, prompt.promptId],
      [sample.answerId, prompt.answerId],
      [sample.promptText, prompt.text],
      [sample.pageId, prompt.pageId],
    ] as const) {
      values.set(from, to);
    }
    return ClaudeFixtures.eventsOf(events.map((event) => ClaudeStreamEvents.withCounter(ClaudeStreamEvents.replaced(event, values), prompt.counter)));
  }

  /** The values of the conversation, in the place of the fake values of the sample. */
  private static values({ id, model, title }: StreamConversation): Map<string, string> {
    const { sample } = ClaudeStreamEvents;
    return new Map([[sample.conversationId, id], [sample.model, model], ...(title === undefined ? [] : [[sample.title, title] as const])]);
  }

  /** A copy of the event, with each text of `values` replaced by its new value. */
  private static replaced(event: EventTree | undefined, values: ReadonlyMap<string, string>): EventTree {
    if (event === undefined) throw new Error("The sample answer-complete.response.events.json has fewer events than the test site needs.");
    return JSON.parse(JSON.stringify(event), (_key, value: unknown) => (typeof value === "string" ? (values.get(value) ?? value) : value)) as EventTree;
  }

  /** The event, with the counter of the page in `1.14.1.2` and in `1.5.1.2` when the event has them. The event is a copy, so this changes it. */
  private static withCounter(event: EventTree, counter: number): EventTree {
    const head = ClaudeStreamEvents.messageOf(event)["1"] as Record<string, Record<string, Record<string, unknown>> | undefined> | undefined;
    for (const field of ["14", "5"]) {
      const action = head?.[field]?.["1"];
      if (action !== undefined) action["2"] = counter;
    }
    return event;
  }

  /** The text of the text block in `1.1.5.9` of the event. */
  private static blockText(event: EventTree | undefined): string {
    const text = ClaudeStreamEvents.field(event, ["1", "1", "5", "9"]);
    if (typeof text !== "string") throw new Error("The event of the sample has no text block.");
    return text;
  }

  /** The text of the part in `1.2.2` of the event. */
  private static partText(event: EventTree | undefined): string {
    const text = ClaudeStreamEvents.field(event, ["1", "2", "2"]);
    if (typeof text !== "string") throw new Error("The event of the sample has no part of a text.");
    return text;
  }

  /** The value at the path of field numbers in the message of the event, or undefined. */
  private static field(event: EventTree | undefined, path: readonly string[]): unknown {
    let value: unknown = event === undefined ? undefined : ClaudeStreamEvents.messageOf(event);
    for (const key of path) value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
    return value;
  }

  /** The tree of the message of an event: the message of a compressed event, or the event. An event that the recorder did not read has no message. */
  private static messageOf(event: EventTree): MessageTree {
    if ("unread" in event && typeof event.unread === "string") return {};
    return "compressed" in event && typeof event.compressed === "string" ? (event.message as MessageTree) : (event as MessageTree);
  }

  /** True for a compressed frame that the recorder did not read. */
  private static isCompressedUnread(event: EventTree): boolean {
    return "unread" in event && event.unread === "frame flag 1";
  }
}
