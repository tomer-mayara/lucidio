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

/** A page that a web search of the test Claude finds: its title and its address. */
export interface SearchPage {
  readonly title: string;
  readonly address: string;
}

/** A web search of the test Claude before the text of an answer (ticket T20): its input, and the pages that it finds. */
export interface StreamSearch {
  readonly query: string;
  readonly pages: readonly SearchPage[];
}

/** A command that the test Claude runs before the text of an answer (ticket T39): its input, and its output as one text. */
export interface StreamCommand {
  readonly input: string;
  readonly output: string;
}

/** What the answer of the test Claude has before its text: the thinking (ticket T21), then a web search (ticket T20), and then a command (ticket T39). */
export interface BeforeText {
  /** The parts of the thinking, or undefined when the answer has no thinking. */
  readonly thinking?: readonly string[] | undefined;
  readonly search?: StreamSearch | undefined;
  readonly command?: StreamCommand | undefined;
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
 * - The stream with no position of a conversation that has messages (ticket
 *   T37): list-first.response.events.json with no conversation event, so
 *   that only the list names the model. The list event, two heartbeats and
 *   the frame with the flag 2. At a load of the page, the same list in the
 *   form of reload-list.response.frames.json, for a response of the type
 *   `application/connect+proto`.
 * - The events at a prompt, and the events of its answer:
 *   answer-complete.response.events.json, from its fifth event. The text of
 *   the answer comes in parts, one for each word. An answer can also start
 *   with a first part, and end later with a last part (ticket T17).
 * - The thinking before the text of an answer (tickets T21 and T36): the
 *   first thinking block of answer-web-search.response.events.json, with the
 *   parts of the test. The start of the block comes first, then one part for
 *   each part of the test, and then the complete block with all its parts.
 * - A web search before the text of an answer (ticket T20): the tool block
 *   of answer-web-search.response.events.json, with the input and the pages
 *   of the test. The tool block comes first, and its input comes in the next
 *   event. Then the block is done, and its output comes in a compressed
 *   frame. The text block of the answer comes after it.
 * - A command before the text of an answer (ticket T39): the tool block of
 *   answer-command.response.events.json, with the input and the output of
 *   the test. The tool block comes first, and its input comes in the next
 *   event, in a compressed frame. Then a compressed frame makes the block
 *   done, with the output as one text in `.9` and 3 in `.10.1`. The text
 *   block of the answer comes after it.
 * - The events after a stop (ticket T17): `1.14` and `1.5` with the ID of the
 *   page and the counter of the stop, and the second `1.5` with `1.5.4` = 1,
 *   as in answer-stopped-with-text.response.events.json.
 * - A compressed frame whose bytes no compression knows (ticket T19): the
 *   compressed frame of conversation-opened.response.events.json that the
 *   recorder did not read.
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
    /** The ID of the page in answer-stopped-with-text.response.events.json. */
    stoppedPageId: "fake_000000000000002",
  } as const;
  /** The fake values of the list samples of the fifth sample that the test replaces (ticket T37). */
  private static readonly listSample = { conversationId: "00000000-0000-4000-8000-0000000c0005", model: "claude-a" } as const;
  /** The events of the list stream of an open from the list, and the frames of the list of a load of the page (ticket T37). */
  private static readonly firstList = ClaudeFixtures.eventTrees("list-first.response.events.json");
  private static readonly reloadListFrames = ClaudeFixtures.frameTrees("reload-list.response.frames.json");
  /** The events of a complete answer, from the start of the stream to its end. */
  private static readonly complete = ClaudeFixtures.eventTrees("answer-complete.response.events.json");
  /** The index of the event in `complete` that names the prompt action first. The events before it come before the prompt. */
  private static readonly promptIndex = 4;
  /** The index of the event in `complete` that names the answer message first. The events before it come at the prompt. */
  private static readonly answerIndex = 14;
  /** The events of a stopped answer with text, from the start of the stream to its end. */
  private static readonly stopped = ClaudeFixtures.eventTrees("answer-stopped-with-text.response.events.json");
  /** The first and the last index of the events in `stopped` that came right after the stop: `1.14`, `1.5`, and the second `1.5`. */
  private static readonly stopEvents = { first: 10, last: 12 } as const;
  /** The events of an answer with a web search, from the start of the stream to its end. */
  private static readonly searched = ClaudeFixtures.eventTrees("answer-web-search.response.events.json");
  /** The index of each event of the web search in `searched`: the block with its input, the block that is done, and the block with its output. */
  private static readonly searchEvents = { input: 7, done: 8, output: 9 } as const;
  /** The index of each event of the first thinking block in `searched`: its start, a part of it, and the complete block. */
  private static readonly thinkingEvents = { start: 4, part: 5, complete: 6 } as const;
  /** The ID of the first thinking block in `searched`, and the ID of its group. */
  private static readonly thinkingBlock = { id: "blk_0031", groupId: "grp_0031" } as const;
  /** The events of an answer with a command, from the start of the stream to its end (ticket T39). */
  private static readonly commanded = ClaudeFixtures.eventTrees("answer-command.response.events.json");
  /** The index of each event of the command in `commanded`: the start of the block, the block with its input, and the block that is done with its output. */
  private static readonly commandEvents = { start: 10, input: 11, done: 12 } as const;
  /** The ID of the tool block of the command in `commanded`, and the ID of its group. */
  private static readonly commandBlock = { id: "blk_0101", groupId: "grp_0100" } as const;
  /** The fake values of answer-command.response.events.json that the test replaces. */
  private static readonly commandSample = { answerId: "00000000-0000-4000-8000-0000000b0018", input: "printf '%s' \"$TEXT\" | wc -w", output: "42" } as const;
  /** The fake values of answer-web-search.response.events.json that the test replaces. */
  private static readonly searchSample = {
    conversationId: "00000000-0000-4000-8000-0000000c0002",
    promptId: "00000000-0000-4000-8000-0000000a0006",
    answerId: "00000000-0000-4000-8000-0000000b0006",
    model: "claude-b",
    title: "Weather in Example Town",
    query: "history of the lighthouses",
  } as const;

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
   * The events of a stream with no position of a conversation that has
   * messages (ticket T37), as the page receives them from an open of the
   * list: the compressed event that lists the messages, two heartbeats, and
   * the frame with the flag 2, in the form of list-first.response.events.json.
   * The list has the ID and the model of the conversation, and the messages
   * of the sample. The conversation event of the sample after the list is not
   * there, so only the list names the model.
   */
  static listed(conversation: StreamConversation): string[] {
    return ClaudeFixtures.eventsOf(ClaudeStreamEvents.listTrees(ClaudeStreamEvents.firstList, conversation));
  }

  /**
   * The body of a response of the type `application/connect+proto` of a
   * stream with no position of a conversation that has messages, as at a
   * load of the page (ticket T37): the frames of
   * reload-list.response.frames.json, with the ID and the model of the
   * conversation.
   */
  static reloadList(conversation: StreamConversation): Uint8Array[] {
    return ClaudeFixtures.framesOf(ClaudeStreamEvents.listTrees(ClaudeStreamEvents.reloadListFrames, conversation));
  }

  /** The trees of a list sample, with the values of the conversation, and with no event that is not a list, a heartbeat or the end of the stream. */
  private static listTrees(trees: readonly EventTree[], conversation: StreamConversation): EventTree[] {
    const values = new Map([
      [ClaudeStreamEvents.listSample.conversationId, conversation.id],
      [ClaudeStreamEvents.listSample.model, conversation.model],
    ]);
    return trees.filter((tree) => !ClaudeStreamEvents.isConversationEvent(tree)).map((tree) => ClaudeStreamEvents.replaced(tree, values));
  }

  /** True for a conversation event: an event that is not compressed, and that names a model in `1.1.2.6.2`. The list is compressed. */
  private static isConversationEvent(tree: EventTree): boolean {
    return !("compressed" in tree) && typeof ClaudeStreamEvents.field(tree, ["1", "1", "2", "6", "2"]) === "string";
  }

  /**
   * A compressed frame whose bytes no compression knows (ticket T19): the
   * compressed frame of conversation-opened.response.events.json that the
   * recorder did not read. The loader of the fixtures gives it with as many
   * zero bytes as the sample tells, and these bytes are not gzip, zstd or br.
   */
  static unknownCompression(): string[] {
    return ClaudeFixtures.eventsOf(ClaudeFixtures.eventTrees("conversation-opened.response.events.json").filter((event) => ClaudeStreamEvents.isCompressedUnread(event)));
  }

  /** The events at a prompt: the action came, the conversation, and the prompt in the stream. */
  static prompt(conversation: StreamConversation, prompt: StreamPrompt): string[] {
    const events = ClaudeStreamEvents.complete.slice(ClaudeStreamEvents.promptIndex, ClaudeStreamEvents.answerIndex);
    return ClaudeStreamEvents.ofPrompt(events, conversation, prompt);
  }

  /**
   * The events of the answer of a prompt with the text `text`: the answer
   * message, the thinking, the web search and the command of `before` when
   * the answer has them (tickets T21, T20 and T39), the text block with the
   * first word, one part for each other word, the complete text block, the
   * limits, the event that ends the answer, and a heartbeat. The stream
   * stays open: no frame with the flag 2 comes.
   */
  static answer(conversation: StreamConversation, prompt: StreamPrompt, text: string, before: BeforeText = {}): string[] {
    const [first = "", ...others] = ClaudeStreamEvents.words(text);
    return [
      ...ClaudeStreamEvents.answerStart(conversation, prompt, first, before),
      ...others.flatMap((part) => ClaudeStreamEvents.answerPart(conversation, prompt, part)),
      ...ClaudeStreamEvents.answerEnd(conversation, prompt, text),
    ];
  }

  /**
   * The events at the start of the answer of a prompt: the answer message,
   * the thinking, the web search and the command of `before` when the
   * answer has them (tickets T21, T20 and T39), and the text block with the
   * first part `part`.
   */
  static answerStart(conversation: StreamConversation, prompt: StreamPrompt, part: string, { thinking, search, command }: BeforeText = {}): string[] {
    const { complete, answerIndex } = ClaudeStreamEvents;
    const blockStart = ClaudeStreamEvents.replaced(complete[answerIndex + 1], new Map([[ClaudeStreamEvents.blockText(complete[answerIndex + 1]), part]]));
    return [
      ...ClaudeStreamEvents.ofPrompt([complete[answerIndex]], conversation, prompt),
      ...(thinking === undefined ? [] : ClaudeStreamEvents.thinking(conversation, prompt, thinking)),
      ...(search === undefined ? [] : ClaudeStreamEvents.webSearch(conversation, prompt, search)),
      ...(command === undefined ? [] : ClaudeStreamEvents.command(prompt, command)),
      ...ClaudeStreamEvents.ofPrompt([blockStart], conversation, prompt),
    ];
  }

  /** The words of a text, each with the white space before it: the parts of a text of the test Claude. */
  private static words(text: string): string[] {
    return text.match(/\s*\S+/g) ?? [];
  }

  /**
   * The events of the thinking in the parts `parts` in the answer of a
   * prompt (tickets T21 and T36), in the form of the first thinking block of
   * answer-web-search.response.events.json: the start of the block in a
   * compressed frame, with the answer message; one part in `1.2.6.1` for
   * each part of `parts`; and the complete block, with each part in
   * `1.1.5.12`. In the sample, the event that makes the block complete also
   * starts the tool block of the web search. The test leaves that tool block
   * and its group out.
   */
  private static thinking(conversation: StreamConversation, prompt: StreamPrompt, parts: readonly string[]): string[] {
    const { searched, thinkingEvents, thinkingBlock } = ClaudeStreamEvents;
    const values = ClaudeStreamEvents.searchValues(conversation, prompt);
    const partEvents = parts.map((part) => {
      const event = ClaudeStreamEvents.replaced(searched[thinkingEvents.part], values);
      ClaudeStreamEvents.record(event, ["1", "2", "6"])["1"] = part;
      return event;
    });
    const complete = ClaudeStreamEvents.replaced(searched[thinkingEvents.complete], values);
    const head = ClaudeStreamEvents.record(complete, ["1", "1"]);
    head["4"] = ClaudeStreamEvents.withId(head["4"], thinkingBlock.groupId);
    const block = ClaudeStreamEvents.withId(head["5"], thinkingBlock.id);
    block["12"] = parts.length === 1 ? { 1: parts[0] } : parts.map((part) => ({ 1: part }));
    head["5"] = block;
    return ClaudeFixtures.eventsOf([ClaudeStreamEvents.replaced(searched[thinkingEvents.start], values), ...partEvents, complete]);
  }

  /** The item of a list of groups or of blocks of a sample with the ID `id` in `1`. */
  private static withId(list: unknown, id: string): Record<string, unknown> {
    const item = (Array.isArray(list) ? (list as unknown[]) : [list]).find((value) => typeof value === "object" && value !== null && (value as Record<string, unknown>)["1"] === id);
    if (item === undefined) throw new Error(`The event of the sample has no group or block ${id}.`);
    return item as Record<string, unknown>;
  }

  /** The values of the conversation and of the prompt, in the place of the fake values of answer-web-search.response.events.json. */
  private static searchValues(conversation: StreamConversation, prompt: StreamPrompt): Map<string, string> {
    const { searchSample } = ClaudeStreamEvents;
    return new Map<string, string>([
      [searchSample.conversationId, conversation.id],
      [searchSample.model, conversation.model],
      [searchSample.promptId, prompt.promptId],
      [searchSample.answerId, prompt.answerId],
      ...(conversation.title === undefined ? [] : [[searchSample.title, conversation.title] as const]),
    ]);
  }

  /**
   * The events of the web search `search` in the answer of a prompt (ticket
   * T20), in the form of answer-web-search.response.events.json: the tool
   * block `search_web` with no input, the block with its input, the block
   * that is done, and the compressed event with the output. The output has
   * one page in `.13.4.1` for each page of `search`: the title in `1`, the
   * host in `2` and the address in `3`. Each page keeps the other fields of
   * the first page of the sample.
   */
  private static webSearch(conversation: StreamConversation, prompt: StreamPrompt, search: StreamSearch): string[] {
    const { searched, searchEvents, searchSample } = ClaudeStreamEvents;
    const values = ClaudeStreamEvents.searchValues(conversation, prompt).set(searchSample.query, search.query);
    const [start, input, done, output] = [searchEvents.input, searchEvents.input, searchEvents.done, searchEvents.output].map((index) =>
      ClaudeStreamEvents.replaced(searched[index], values),
    );
    // The block with no input: the sample has it in the event that makes a thinking block complete. The test makes it from
    // the block with its input.
    const startBlock = ClaudeStreamEvents.toolBlock(start);
    delete startBlock["16"];
    delete startBlock["29"];
    const output13 = ClaudeStreamEvents.toolBlock(output)["13"] as { 4: { 1: Record<string, unknown>[] } };
    const [samplePage] = output13[4][1];
    output13[4][1] = search.pages.map(({ title, address }) => ({ ...samplePage, 1: title, 2: new URL(address).host, 3: address }));
    return ClaudeFixtures.eventsOf([start, input, done, output].filter((event) => event !== undefined));
  }

  /**
   * The events of the command `command` in the answer of a prompt (ticket
   * T39), in the form of answer-command.response.events.json: the start of
   * the tool block `run_command`, the compressed event with its input, and
   * the compressed event that makes it done, with the output in `.9` and 3
   * in `.10.1`. In the sample, the event that starts the block also makes a
   * thinking block complete. The test leaves that thinking block and its
   * group out.
   */
  private static command(prompt: StreamPrompt, command: StreamCommand): string[] {
    const { commanded, commandEvents, commandBlock, commandSample } = ClaudeStreamEvents;
    const values = new Map([
      [commandSample.answerId, prompt.answerId],
      [commandSample.input, command.input],
      [commandSample.output, command.output],
    ]);
    const [start, input, done] = [commandEvents.start, commandEvents.input, commandEvents.done].map((index) => ClaudeStreamEvents.replaced(commanded[index], values));
    const head = ClaudeStreamEvents.record(start, ["1", "1"]);
    head["4"] = ClaudeStreamEvents.withId(head["4"], commandBlock.groupId);
    head["5"] = ClaudeStreamEvents.withId(head["5"], commandBlock.id);
    return ClaudeFixtures.eventsOf([start, input, done]);
  }

  /** The tool block in `1.1.5` of an event of the web search. The event is a copy, so a change of the block changes only that copy. */
  private static toolBlock(event: EventTree | undefined): Record<string, unknown> {
    return ClaudeStreamEvents.record(event, ["1", "1", "5"]);
  }

  /** The message at the path of field numbers in the message of the event. The event is a copy, so a change of the message changes only that copy. */
  private static record(event: EventTree | undefined, path: readonly string[]): Record<string, unknown> {
    const value = ClaudeStreamEvents.field(event, path);
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`The event of the sample has no message in ${path.join(".")}.`);
    return value as Record<string, unknown>;
  }

  /** The event of one more part `part` of the text block of the answer of a prompt. */
  static answerPart(conversation: StreamConversation, prompt: StreamPrompt, part: string): string[] {
    const event = ClaudeStreamEvents.complete[ClaudeStreamEvents.answerIndex + 2];
    return ClaudeStreamEvents.ofPrompt([ClaudeStreamEvents.replaced(event, new Map([[ClaudeStreamEvents.partText(event), part]]))], conversation, prompt);
  }

  /**
   * The events at the end of the answer of a prompt, with all its text
   * `text`: the complete text block, the limits, the event that ends the
   * answer, and a heartbeat.
   */
  static answerEnd(conversation: StreamConversation, prompt: StreamPrompt, text: string): string[] {
    const { complete, answerIndex } = ClaudeStreamEvents;
    const sampleText = ClaudeStreamEvents.blockText(complete[answerIndex + 4]);
    const events = complete.slice(answerIndex + 4, -1).map((event) => ClaudeStreamEvents.replaced(event, new Map([[sampleText, text]])));
    return ClaudeStreamEvents.ofPrompt(events, conversation, prompt);
  }

  /**
   * The events that came right after the stop in
   * answer-stopped-with-text.response.events.json (ticket T17): `1.14` and
   * `1.5` with the ID of the page `pageId` and the counter `counter` of the
   * stop, and the second `1.5` with `1.5.4` = 1. They name no answer.
   */
  static stop(pageId: string, counter: number): string[] {
    const { stopped, stopEvents, sample } = ClaudeStreamEvents;
    const values = new Map([[sample.stoppedPageId, pageId]]);
    const events = stopped.slice(stopEvents.first, stopEvents.last + 1).map((event) => ClaudeStreamEvents.withCounter(ClaudeStreamEvents.replaced(event, values), counter));
    return ClaudeFixtures.eventsOf(events);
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
    if (event === undefined) throw new Error("A stream sample has fewer events than the test site needs.");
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
