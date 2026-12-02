import { JsonObject } from "../json-object.ts";

/** A message of an answer stream, with its text so far. */
class StreamMessage {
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

  append(text: string): void {
    this.content += text;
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

  private conversation: string | undefined;
  private topic: string | undefined;
  private last: StreamMessage | undefined;
  private answer: StreamMessage | undefined;
  private ended = false;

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
    const message = event.object("v")?.object("message");
    if (message !== undefined) {
      this.add(StreamMessage.from(message));
      return;
    }
    const patches = event.array("v");
    if (patches !== undefined) {
      for (const patch of patches) this.patch(JsonObject.from(patch));
      return;
    }
    if (event.has("p") && event.has("o")) this.patch(event);
  }

  private add(message: StreamMessage): void {
    this.last = message;
    if (this.answer === undefined && message.isAnswer) this.answer = message;
  }

  /** A patch changes the message that the stream added last. Only the appends to the text change the answer. */
  private patch(patch: JsonObject | undefined): void {
    const text = patch?.string("v");
    if (text === undefined || patch?.string("o") !== "append" || patch.string("p") !== ChatGptAnswerStream.textPath) return;
    this.last?.append(text);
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
