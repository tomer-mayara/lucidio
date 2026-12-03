import { JsonObject } from "../json-object.ts";

/** A message of an answer stream: its text so far, and whether ChatGPT interrupted it. */
class StreamMessage {
  private stopped = false;

  private constructor(
    private readonly role: string | undefined,
    private readonly channel: string | undefined,
    private content: string,
  ) {}

  /** The message of an event. Its text is its `content.parts`, joined with nothing between them. */
  static from(message: JsonObject): StreamMessage {
    const parts = message.object("content")?.array("parts") ?? [];
    const text = parts.filter((part) => typeof part === "string").join("");
    return new StreamMessage(message.object("author")?.string("role"), message.string("channel"), text);
  }

  /** True for the answer: an assistant message on the `final` channel. */
  get isAnswer(): boolean {
    return this.role === "assistant" && this.channel === "final";
  }

  get text(): string {
    return this.content;
  }

  /** True when the metadata of the message got finish_details of the type "interrupted". */
  get interrupted(): boolean {
    return this.stopped;
  }

  append(text: string): void {
    this.content += text;
  }

  /** Takes metadata that the stream appends to the message. */
  appendMetadata(metadata: JsonObject | undefined): void {
    if (metadata?.object("finish_details")?.string("type") === "interrupted") this.stopped = true;
  }
}

/**
 * The state of one answer stream of ChatGPT, from the data of its events.
 * The section "How to read an answer stream" of test/fixtures/chatgpt/README.md
 * gives the rules. Other messages, for example tool messages, do not change
 * the answer.
 *
 * After a hand-off, the rest of the stream comes as the stream items of a
 * WebSocket topic. The section "The answer hand-off" of the README gives the
 * form. The items continue the same stream.
 */
export class ChatGptAnswerStream {
  private static readonly textPath = "/message/content/parts/0";
  private static readonly metadataPath = "/message/metadata";

  private conversation: string | undefined;
  private topic: string | undefined;
  private last: StreamMessage | undefined;
  private answer: StreamMessage | undefined;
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
   * Undefined when the stream has no hand-off.
   */
  get handoffTopic(): string | undefined {
    return this.topic;
  }

  /** The text of the answer so far. Undefined until the answer message comes. */
  get answerText(): string | undefined {
    return this.answer?.text;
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

  /** Takes the data of the next event. */
  apply(data: string): void {
    // The data "[DONE]" and the "v1" of the delta encoding are not JSON objects.
    const event = JsonObject.parse(data);
    if (event === undefined) return;
    this.conversation ??= ChatGptAnswerStream.conversationOf(event);
    switch (event.string("type")) {
      case "message_stream_complete":
        this.ended = true;
        return;
      case "stream_handoff":
        this.topic ??= ChatGptAnswerStream.topicOf(event);
        return;
    }
    // A delta event has a value, and no type.
    if (event.has("type") || !event.has("v")) return;
    this.path = event.string("p") ?? this.path;
    this.op = event.string("o") ?? this.op;
    const message = event.object("v")?.object("message");
    if (message !== undefined) {
      this.add(StreamMessage.from(message));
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

  private add(message: StreamMessage): void {
    this.last = message;
    if (this.answer === undefined && message.isAnswer) this.answer = message;
  }

  /**
   * A change of the message that the stream added last. Only two changes
   * have an effect: an append to the text, and an append to the metadata.
   */
  private change(path: string | undefined, op: string | undefined, value: unknown): void {
    if (op !== "append") return;
    if (path === ChatGptAnswerStream.textPath && typeof value === "string") this.last?.append(value);
    if (path === ChatGptAnswerStream.metadataPath) this.last?.appendMetadata(JsonObject.from(value));
  }

  private static conversationOf(event: JsonObject): string | undefined {
    return event.text("conversation_id") ?? event.object("v")?.text("conversation_id");
  }

  /** The topic of the `subscribe_ws_topic` option of a hand-off. */
  private static topicOf(handoff: JsonObject): string | undefined {
    const options = (handoff.array("options") ?? []).map((option) => JsonObject.from(option));
    return options.find((option) => option?.string("type") === "subscribe_ws_topic")?.text("topic_id");
  }
}
