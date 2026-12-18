import type { StreamEvent } from "../event-stream-parser.ts";
import { JsonObject } from "../json-object.ts";
import { ScratchPadMessage } from "./chatgpt-scratch-pad.ts";
import { ChatGptSearch } from "./chatgpt-search.ts";
import { SubagentMarker } from "./chatgpt-subagents.ts";

/**
 * One field of an object of a message, for example the `role` of its
 * `author`, with its last value. The event that adds the message gives the
 * first value. A later event changes it in one of these forms:
 *
 * - an `add` or a `replace` of the path of the field gives its value;
 * - an `add` or a `replace` of all of the object, for example of
 *   `/message/metadata`, gives the field of the new object. When the new
 *   object does not have the field, the field has no value;
 * - an `append` of fields to the object changes the field only when the
 *   fields have it;
 * - a `remove` of the path of the field, or of the object. Then the field
 *   has no value.
 *
 * An `add` or a `replace` with no value has no effect.
 */
class MessageField {
  /** The path of the object, for example `/message/author`. */
  private readonly objectPath: string;
  /** The path of the field, for example `/message/author/role`. */
  private readonly path: string;

  private constructor(
    object: string,
    private readonly name: string,
    private current: unknown,
  ) {
    this.objectPath = `/message/${object}`;
    this.path = `${this.objectPath}/${name}`;
  }

  /** The field `name` of the object `object` of the message of an event, for example `role` of `author`. */
  static of(message: JsonObject, object: string, name: string): MessageField {
    return new MessageField(object, name, message.object(object)?.field(name));
  }

  get value(): unknown {
    return this.current;
  }

  /** Takes a change at a path of the message. A change of another path has no effect. */
  change(path: string, op: string | undefined, value: unknown): void {
    if (path !== this.path && path !== this.objectPath) return;
    const sets = op === "add" || op === "replace";
    if (sets && value === undefined) return;
    if (op === "remove") this.current = undefined;
    if (path === this.path) {
      if (sets) this.current = value;
      return;
    }
    const fields = JsonObject.from(value);
    if (sets) this.current = fields?.field(this.name);
    if (op === "append" && fields?.has(this.name) === true) this.current = fields.field(this.name);
  }
}

/** A message of an answer stream: its text so far, its status, its last author and metadata, and whether ChatGPT interrupted it. */
class StreamMessage {
  private stopped = false;
  /** True when the stream added a message after this one. */
  private followed = false;
  /** The metadata of the message, from the event that added it and from each later append, in their order. */
  private readonly metadata: JsonObject[] = [];

  private constructor(
    /** The role of the author, for example `assistant` or `tool`. */
    private readonly author: MessageField,
    /** The field of the metadata that hides the message from the conversation. */
    private readonly hiddenField: MessageField,
    private readonly channel: string | undefined,
    private content: string,
    private status: string | undefined,
  ) {}

  /**
   * The message of an event. Its text is its `content.text`, for example the
   * code of a code tool call and its output. When the content has no `text`,
   * the text is its `content.parts`, joined with nothing between them.
   */
  static from(message: JsonObject): StreamMessage {
    const content = message.object("content");
    const parts = content?.array("parts") ?? [];
    const text = content?.string("text") ?? parts.filter((part) => typeof part === "string").join("");
    const author = MessageField.of(message, "author", "role");
    const hidden = MessageField.of(message, "metadata", "is_visually_hidden_from_conversation");
    const added = new StreamMessage(author, hidden, message.string("channel"), text, message.string("status"));
    added.appendMetadata(message.object("metadata"));
    return added;
  }

  /** True for the answer: an assistant message on the `final` channel. */
  get isAnswer(): boolean {
    return this.role === "assistant" && this.channel === "final";
  }

  /** The role of the last author of the message, for example `assistant` or `tool`. */
  get role(): string | undefined {
    const role = this.author.value;
    return typeof role === "string" ? role : undefined;
  }

  /** True when the last metadata of the message hides it from the conversation: `is_visually_hidden_from_conversation` is true. */
  get hidden(): boolean {
    return this.hiddenField.value === true;
  }

  get text(): string {
    return this.content;
  }

  /** True when the metadata of the message got finish_details of the type "interrupted". */
  get interrupted(): boolean {
    return this.stopped;
  }

  /**
   * True when the message is finished: its status is a finished status, for
   * example `finished_successfully`, or the stream added a message after it.
   * An event changes only the message that the stream added last.
   */
  get finished(): boolean {
    return this.followed || this.status?.startsWith("finished_") === true;
  }

  /** True when the stream added a message after this one. Then no event changes this message. */
  get closed(): boolean {
    return this.followed;
  }

  append(text: string): void {
    this.content += text;
  }

  /** Takes a new status of the message, for example `finished_successfully`. */
  replaceStatus(status: string): void {
    this.status = status;
  }

  /** The stream added a message after this one. */
  close(): void {
    this.followed = true;
  }

  /** Takes a change of the author or of the metadata of the message, at a path of the message. */
  changeAuthorOrMetadata(path: string, op: string | undefined, value: unknown): void {
    this.author.change(path, op, value);
    this.hiddenField.change(path, op, value);
  }

  /** Takes metadata that the stream appends to the message. */
  appendMetadata(metadata: JsonObject | undefined): void {
    if (metadata === undefined) return;
    this.metadata.push(metadata);
    if (metadata.object("finish_details")?.string("type") === "interrupted") this.stopped = true;
  }

  /** The text of the last web search in the metadata of the message, or undefined when it has none. */
  get searchText(): string | undefined {
    return this.metadata.map((metadata) => ChatGptSearch.textOf(metadata)).findLast((text) => text !== undefined);
  }
}

/**
 * A tool call or a tool response of an answer stream. A tool call is an
 * assistant message to a tool: its `recipient` is the name of the tool, not
 * `all`. A tool response is a message whose author has the role `tool`: the
 * author's `name` is the name of the tool.
 *
 * A thread item of ChatGPT, for example the start of a subagent or the wait
 * for it, is not a tool call. `SubagentMarker.isThreadItem()` gives the
 * recipients of the thread items.
 */
export class ToolMessage {
  private constructor(
    /** The type of the line of the message. */
    readonly type: "tool-call" | "tool-response",
    /** The name of the tool. */
    readonly tool: string,
    private readonly message: StreamMessage,
  ) {}

  /** The tool call or the tool response of the message of an event, or undefined for another message. */
  static of(fields: JsonObject, message: StreamMessage): ToolMessage | undefined {
    const author = fields.object("author");
    const role = author?.string("role");
    const name = author?.text("name");
    if (role === "tool") return name === undefined ? undefined : new ToolMessage("tool-response", name, message);
    const recipient = fields.text("recipient");
    if (role !== "assistant" || recipient === undefined || recipient === "all" || SubagentMarker.isThreadItem(recipient)) return undefined;
    return new ToolMessage("tool-call", recipient, message);
  }

  /**
   * The text of the message so far. When the message has no text, it is the
   * web search in its metadata, as a readable list, if it has one.
   */
  get text(): string {
    return this.message.text === "" ? (this.message.searchText ?? "") : this.message.text;
  }

  /** True when the message is finished: its status is finished, or the stream added a message after it. */
  get finished(): boolean {
    return this.message.finished;
  }
}

/**
 * The state of one answer stream of ChatGPT, from the data of its events.
 * The section "How to read an answer stream" of test/fixtures/chatgpt/README.md
 * gives the rules. Other messages, for example tool messages, do not change
 * the answer. The stream keeps its tool messages, the markers of the start
 * and the end of its subagents, and the messages of its scratch pad, in their
 * order.
 *
 * After a hand-off, the rest of the stream comes as the stream items of a
 * WebSocket topic. The section "The answer hand-off" of the README gives the
 * form. The items continue the same stream.
 *
 * The reader cannot read a stream with a delta encoding other than v1, or
 * with a hand-off that names no WebSocket topic (plan, rule 13). Then the
 * stream keeps the reason, and after it reads only the conversation ID. Only
 * the event `delta_encoding` names the delta encoding. Another event whose
 * data is a JSON text, for example a keep-alive, does not change it.
 */
export class ChatGptAnswerStream {
  /** The paths of the text of a message: its first part, or its text, as code and its output have. */
  private static readonly textPaths = new Set(["/message/content/parts/0", "/message/content/text"]);
  private static readonly metadataPath = "/message/metadata";
  private static readonly statusPath = "/message/status";
  /** The event that names the delta encoding of the stream, and the encoding that the stream can read. */
  private static readonly encodingEvent = "delta_encoding";
  private static readonly readableEncoding = "v1";
  private static readonly otherEncoding = "The answer stream uses a delta encoding other than v1.";
  private static readonly noTopic = "The stream_handoff has no subscribe_ws_topic option with a topic_id.";

  /** The first reason why the reader cannot read the stream. */
  private unreadable: string | undefined;
  private conversation: string | undefined;
  private topic: string | undefined;
  private last: StreamMessage | undefined;
  private answer: StreamMessage | undefined;
  private readonly tools: ToolMessage[] = [];
  private readonly subagents: SubagentMarker[] = [];
  private readonly scratchPadMessages: ScratchPadMessage[] = [];
  /** The scratch-pad message of the message that the stream added last, if that message is in the scratch pad. */
  private lastScratchPad: ScratchPadMessage | undefined;
  private ended = false;
  /**
   * The path and the op of the last delta event. In delta encoding v1, an
   * event with no `p` or no `o` repeats the one of the event before it. Thus
   * `{"v": "text"}` after an append to the text appends more text.
   */
  private path: string | undefined;
  private op: string | undefined;

  /** The conversation ID, from the first event that has one. */
  get conversationId(): string | undefined {
    return this.conversation;
  }

  /**
   * The WebSocket topic that carries the rest of the stream, from the first
   * `stream_handoff` event: the topic of its `subscribe_ws_topic` option.
   * Undefined when the stream has no hand-off, or when its hand-off has no
   * such topic.
   */
  get handoffTopic(): string | undefined {
    return this.topic;
  }

  /** The text of the answer so far. Undefined until the answer message comes. */
  get answerText(): string | undefined {
    return this.answer?.text;
  }

  /** The tool calls and the tool responses of the stream, in their order. */
  get toolMessages(): readonly ToolMessage[] {
    return this.tools;
  }

  /**
   * The markers of the start and the end of each subagent of the stream, in
   * their order. These include the markers that the app cannot read (see
   * `SubagentMarker`). The other thread items, for example a wait for a
   * subagent, are not markers.
   */
  get subagentMarkers(): readonly SubagentMarker[] {
    return this.subagents;
  }

  /** The messages of the scratch pad that the page shows while the model works, in their order. */
  get scratchPad(): readonly ScratchPadMessage[] {
    return this.scratchPadMessages;
  }

  /** True when the AI product finished the answer. */
  get complete(): boolean {
    return this.ended;
  }

  /**
   * True when the answer stopped before its end: its metadata got
   * finish_details of the type "interrupted". ChatGPT sends this after the
   * employee stops the answer.
   */
  get interrupted(): boolean {
    return this.answer?.interrupted ?? false;
  }

  /**
   * The first reason why the reader cannot read the stream, as a fixed text
   * for people, or undefined when it can read the stream.
   */
  get problem(): string | undefined {
    return this.unreadable;
  }

  /**
   * True when the stream has an answer message, a tool message or a
   * subagent marker. A marker that the app cannot read is content too,
   * because it gives a gap line. A scratch pad alone is not content. The
   * other thread items, for example a wait for a subagent, are not content.
   */
  get hasContent(): boolean {
    return this.answer !== undefined || this.tools.length > 0 || this.subagents.length > 0;
  }

  /**
   * The reader cannot read the stream, for this reason, for example because
   * the response is not an event stream. The stream keeps the first reason.
   * After it, the stream reads only the conversation ID.
   */
  cannotRead(reason: string): void {
    this.unreadable ??= reason;
  }

  /** Takes the next event. */
  apply({ name, data }: StreamEvent): void {
    if (name === ChatGptAnswerStream.encodingEvent && ChatGptAnswerStream.encodingOf(data) !== ChatGptAnswerStream.readableEncoding) {
      this.cannotRead(ChatGptAnswerStream.otherEncoding);
    }
    // The data "[DONE]" and the delta encoding are not JSON objects.
    const event = JsonObject.parse(data);
    if (event === undefined) return;
    this.conversation ??= ChatGptAnswerStream.conversationOf(event);
    if (this.unreadable !== undefined) return;
    switch (event.string("type")) {
      case "message_stream_complete":
        this.ended = true;
        return;
      case "stream_handoff":
        this.handoff(event);
        return;
    }
    // A delta event has no type, and has a value. Only a remove has no value.
    if (event.has("type") || !(event.has("v") || event.string("o") === "remove")) return;
    this.path = event.string("p") ?? this.path;
    this.op = event.string("o") ?? this.op;
    const message = event.object("v")?.object("message");
    if (message !== undefined) {
      this.add(message);
      return;
    }
    const patches = event.array("v");
    if (patches !== undefined && this.op === "patch") {
      // Each patch of a list names its own path and op.
      for (const patch of patches) {
        const change = JsonObject.from(patch);
        this.change(change?.string("p"), change?.string("o"), change?.field("v"));
      }
      return;
    }
    this.change(this.path, this.op, event.field("v"));
  }

  /** Adds the message of an event. From now on, the events change this message, and not the message before it. */
  private add(fields: JsonObject): void {
    const message = StreamMessage.from(fields);
    this.last?.close();
    this.last = message;
    if (this.answer === undefined && message.isAnswer) this.answer = message;
    const tool = ToolMessage.of(fields, message);
    if (tool !== undefined) this.tools.push(tool);
    const subagent = SubagentMarker.of(fields);
    if (subagent !== undefined) this.subagents.push(subagent);
    // The message gets its kind one time, when it comes: a tool message is never in the scratch pad (plan, rule 10).
    this.lastScratchPad = tool === undefined ? ScratchPadMessage.of(fields, message) : undefined;
    if (this.lastScratchPad !== undefined) this.scratchPadMessages.push(this.lastScratchPad);
  }

  /**
   * A change of the message that the stream added last. Only these changes
   * have an effect: an append to the text, an append to the metadata, a new
   * status, a change of the role of the author or of the field of the
   * metadata that hides the message (also a change of all of the author or
   * of the metadata, see `MessageField`), and a change of the thoughts of a
   * thoughts message.
   */
  private change(path: string | undefined, op: string | undefined, value: unknown): void {
    if (op === "replace" && path === ChatGptAnswerStream.statusPath && typeof value === "string") this.last?.replaceStatus(value);
    this.lastScratchPad?.change(path, op, value);
    if (path === undefined) return;
    this.last?.changeAuthorOrMetadata(path, op, value);
    if (op !== "append") return;
    if (ChatGptAnswerStream.textPaths.has(path) && typeof value === "string") this.last?.append(value);
    if (path === ChatGptAnswerStream.metadataPath) this.last?.appendMetadata(JsonObject.from(value));
  }

  /** The first `stream_handoff` gives the topic of the rest of the stream. With no topic, the reader cannot read the rest. */
  private handoff(event: JsonObject): void {
    this.topic ??= ChatGptAnswerStream.topicOf(event);
    if (this.topic === undefined) this.cannotRead(ChatGptAnswerStream.noTopic);
  }

  private static conversationOf(event: JsonObject): string | undefined {
    return event.text("conversation_id") ?? event.object("v")?.text("conversation_id");
  }

  /**
   * The delta encoding that the data of a `delta_encoding` event names, for
   * example "v1". Undefined when the data is not a JSON text.
   */
  private static encodingOf(data: string): string | undefined {
    try {
      const value: unknown = JSON.parse(data);
      return typeof value === "string" ? value : undefined;
    } catch {
      return undefined;
    }
  }

  /** The topic of the `subscribe_ws_topic` option of a hand-off. */
  private static topicOf(handoff: JsonObject): string | undefined {
    const options = (handoff.array("options") ?? []).map((option) => JsonObject.from(option));
    return options.find((option) => option?.string("type") === "subscribe_ws_topic")?.text("topic_id");
  }
}
