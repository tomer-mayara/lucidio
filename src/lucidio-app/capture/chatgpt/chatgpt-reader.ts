import type { CaptureRecord, RecordBase, RecordSink } from "../../audit-log/capture-record.ts";
import { EventStreamParser } from "../event-stream-parser.ts";
import { JsonObject } from "../json-object.ts";
import type { NetworkEvent, NetworkReader, RequestSent } from "../network-event.ts";
import { ChatGptAnswerStream } from "./chatgpt-answer-stream.ts";

/** Gives each line its time, seq and user when its event occurs, and writes the lines. */
class LineWriter {
  private static readonly unknownUser = "unknown";

  private seq = 0;
  private user = LineWriter.unknownUser;

  constructor(private readonly sink: RecordSink) {}

  /** The email of the account. An empty email gives "unknown". */
  setUser(email: string): void {
    this.user = email === "" ? LineWriter.unknownUser : email;
  }

  /** The fields of a line whose event occurs now, at `time`. */
  stamp(time: string): RecordBase {
    this.seq += 1;
    return { formatVersion: 1, time, seq: this.seq, product: "chatgpt", user: this.user };
  }

  write(record: CaptureRecord): void {
    this.sink.write(record);
  }
}

/** One request that the reader reads, from the request to its end. */
interface Exchange {
  /** Takes the next piece of the response body. */
  data(time: string, text: string): void;
  /** The response body is complete. */
  finished(): void;
  /** The request failed, or the page aborted it. */
  failed(): void;
}

/**
 * `GET /backend-api/me`. The reader keeps only the email. A body with no
 * `email` field, for example the body of a 429 response, does not change the
 * user. An empty email means that the employee signed out.
 */
class AccountExchange implements Exchange {
  private body = "";

  constructor(private readonly lines: LineWriter) {}

  data(_time: string, text: string): void {
    this.body += text;
  }

  finished(): void {
    const email = JsonObject.parse(this.body)?.string("email");
    if (email !== undefined) this.lines.setUser(email);
  }

  failed(): void {}
}

/** The fields of a conversation request that the prompt line uses. */
class ConversationRequest {
  private constructor(
    readonly conversationId: string | undefined,
    readonly messageId: string | undefined,
    readonly model: string | undefined,
    readonly text: string | undefined,
  ) {}

  /**
   * Reads the JSON body. The prompt is in `messages[0].content.parts[0]`. A
   * new answer to the same prompt has no message. Gives undefined when the
   * body does not have this form, or names neither a conversation nor a
   * message.
   */
  static from(body: string | undefined): ConversationRequest | undefined {
    const request = body === undefined ? undefined : JsonObject.parse(body);
    const messages = request?.array("messages");
    if (request === undefined || messages === undefined) return undefined;
    const message = JsonObject.from(messages[0]);
    const parts = message?.object("content")?.array("parts");
    if (messages.length > 0 && parts === undefined) return undefined;
    const conversationId = request.text("conversation_id");
    const messageId = message?.text("id");
    if (conversationId === undefined && messageId === undefined) return undefined;
    const prompt = parts?.[0];
    return new ConversationRequest(conversationId, messageId, request.text("model"), typeof prompt === "string" ? prompt : undefined);
  }
}

/**
 * `POST /backend-api/f/conversation`: the prompt, and its streamed answer.
 * The thread ID is the conversation ID of the request. A new conversation
 * gets its ID from the answer stream, so its prompt line waits until the ID
 * comes. If the request ends first, the thread ID is `new:` and the message
 * ID. The response line has the time of the first text of the answer. The
 * reader writes it when the answer is complete.
 *
 * After a hand-off in the answer stream, the stream continues with the
 * stream items of a WebSocket topic, also after the request ends.
 */
class ConversationExchange implements Exchange {
  private readonly parser = new EventStreamParser();
  private readonly stream = new ChatGptAnswerStream();
  /** The IDs of the stream items that the exchange has from the topic of the hand-off. */
  private readonly streamItems = new Set<string>();
  private threadId: string | undefined;
  /** True when the exchange gave the topic of its hand-off to the topics. */
  private handedOff = false;
  private answerStamp: RecordBase | undefined;
  private responseWritten = false;

  constructor(
    private readonly request: ConversationRequest,
    private readonly promptStamp: RecordBase,
    private readonly lines: LineWriter,
    private readonly topics: AnswerTopics,
  ) {
    if (request.conversationId !== undefined) this.writePrompt(request.conversationId);
  }

  data(time: string, text: string): void {
    for (const data of this.parser.push(text)) {
      this.stream.apply(data);
      this.update(time);
    }
  }

  /**
   * Takes a stream item of the topic of the hand-off, with the time of its
   * frame. Skips an item that the exchange already has.
   */
  streamItem(time: string, id: string, text: string): void {
    if (this.streamItems.has(id)) return;
    this.streamItems.add(id);
    this.data(time, text);
  }

  finished(): void {
    this.end();
  }

  failed(): void {
    this.end();
  }

  private update(time: string): void {
    const conversationId = this.stream.conversationId;
    if (this.threadId === undefined && conversationId !== undefined) this.writePrompt(conversationId);
    const topic = this.stream.handoffTopic;
    if (!this.handedOff && topic !== undefined) {
      this.handedOff = true;
      this.topics.add(topic, this);
    }
    const text = this.stream.answerText;
    if (this.answerStamp === undefined && text !== undefined && (text !== "" || this.stream.complete)) {
      this.answerStamp = this.lines.stamp(time);
    }
    this.writeResponse();
  }

  private end(): void {
    if (this.threadId === undefined && this.request.messageId !== undefined) {
      this.writePrompt(`new:${this.request.messageId}`);
      this.writeResponse();
    }
  }

  /** Writes the prompt line, when its thread ID is known. */
  private writePrompt(threadId: string): void {
    this.threadId = threadId;
    const { messageId, model, text } = this.request;
    this.lines.write({
      ...this.promptStamp,
      type: "prompt",
      threadId,
      ...(messageId === undefined ? {} : { messageId }),
      ...(model === undefined ? {} : { model }),
      ...(text === undefined ? {} : { text }),
    });
  }

  private writeResponse(): void {
    const text = this.stream.answerText;
    if (this.responseWritten || !this.stream.complete || this.threadId === undefined) return;
    if (text === undefined || this.answerStamp === undefined) return;
    this.responseWritten = true;
    this.lines.write({ ...this.answerStamp, type: "response", threadId: this.threadId, text, complete: true });
  }
}

/**
 * The WebSocket topics of the answers after a hand-off, and the exchange of
 * each topic. The section "The answer hand-off" of
 * test/fixtures/chatgpt/README.md gives the form of the frames. Each frame is
 * a JSON array of messages. A message of a topic in the map has a stream
 * item or `done`. A stream item continues the answer stream of the exchange,
 * and `done` ends the topic. The reply to a subscribe command has the
 * messages that came before the subscription, in its `catchups`. The topics
 * ignore the other messages, for example heartbeats, presence replies and
 * the messages of other topics.
 */
class AnswerTopics {
  private readonly exchanges = new Map<string, ConversationExchange>();

  /** The answer of the exchange continues on the topic. The topic stays until its `done` message, also after the request ends. */
  add(topic: string, exchange: ConversationExchange): void {
    this.exchanges.set(topic, exchange);
  }

  /** Takes the text of a frame that the page received at `time`. Ignores a frame that is not a JSON array. */
  receive(time: string, frame: string): void {
    for (const value of JsonObject.parseArray(frame) ?? []) {
      const message = JsonObject.from(value);
      const reply = message?.object("reply");
      if (message?.string("type") === "reply" && reply?.string("type") === "subscribe") {
        for (const catchup of reply.array("catchups") ?? []) this.receiveMessage(time, JsonObject.from(catchup));
      } else {
        this.receiveMessage(time, message);
      }
    }
  }

  private receiveMessage(time: string, message: JsonObject | undefined): void {
    const topic = message?.string("topic_id");
    const exchange = topic === undefined ? undefined : this.exchanges.get(topic);
    const item = message?.object("payload")?.object("payload");
    if (message?.string("type") !== "message" || topic === undefined || exchange === undefined || item === undefined) return;
    switch (item.string("type")) {
      case "stream-item": {
        const id = item.string("stream_item_id");
        const text = item.string("encoded_item");
        if (id !== undefined && text !== undefined) exchange.streamItem(time, id, text);
        return;
      }
      case "done":
        this.exchanges.delete(topic);
        return;
    }
  }
}

/**
 * Changes the network events of ChatGPT's Chat mode into prompt and response
 * lines. It reads two requests of the AI product: the conversation request
 * and the account request. It also reads the frames of the WebSockets to the
 * host of the AI product and its subdomains, for the answers after a
 * hand-off. Each line names the email of the account, or "unknown" until the
 * account request gives it.
 */
export class ChatGptReader implements NetworkReader {
  private readonly conversationUrl: string;
  private readonly accountUrl: string;
  private readonly productHost: string;
  private readonly lines: LineWriter;
  private readonly exchanges = new Map<string, Exchange>();
  private readonly topics = new AnswerTopics();

  /** `product` is the address of the AI product. The reader reads only requests to its origin. */
  constructor(product: URL, sink: RecordSink) {
    this.conversationUrl = new URL("/backend-api/f/conversation", product.origin).href;
    this.accountUrl = new URL("/backend-api/me", product.origin).href;
    this.productHost = product.hostname;
    this.lines = new LineWriter(sink);
  }

  reads(method: string, url: string): boolean {
    return this.exchangeKind(method, url) !== undefined;
  }

  /** True for a ws or wss address on the host of the AI product or on one of its subdomains, for example ws.chatgpt.com. */
  readsSocket(url: string): boolean {
    const address = URL.canParse(url) ? new URL(url) : undefined;
    const host = address?.protocol === "ws:" || address?.protocol === "wss:" ? address.hostname : undefined;
    return host !== undefined && (host === this.productHost || host.endsWith(`.${this.productHost}`));
  }

  receive(event: NetworkEvent): void {
    if (event.kind === "request") {
      this.start(event);
      return;
    }
    if (event.kind === "frame") {
      this.topics.receive(event.time, event.data);
      return;
    }
    const exchange = this.exchanges.get(event.requestId);
    if (exchange === undefined) return;
    if (event.kind === "data") exchange.data(event.time, event.data);
    if (event.kind === "finished" || event.kind === "failed") {
      this.exchanges.delete(event.requestId);
      if (event.kind === "finished") exchange.finished();
      else exchange.failed();
    }
  }

  private start(event: RequestSent): void {
    this.exchanges.delete(event.requestId);
    const kind = this.exchangeKind(event.method, event.url);
    if (kind === "account") this.exchanges.set(event.requestId, new AccountExchange(this.lines));
    if (kind !== "conversation") return;
    const request = ConversationRequest.from(event.body);
    if (request === undefined) return;
    const exchange = new ConversationExchange(request, this.lines.stamp(event.time), this.lines, this.topics);
    this.exchanges.set(event.requestId, exchange);
  }

  private exchangeKind(method: string, url: string): "conversation" | "account" | undefined {
    if (method === "POST" && url === this.conversationUrl) return "conversation";
    if (method === "GET" && url === this.accountUrl) return "account";
    return undefined;
  }
}
