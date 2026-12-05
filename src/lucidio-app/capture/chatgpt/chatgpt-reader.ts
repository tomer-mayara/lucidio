import type { CaptureRecord, RecordBase, RecordSink, ThinkingKind } from "../../audit-log/capture-record.ts";
import { EventStreamParser } from "../event-stream-parser.ts";
import { JsonObject } from "../json-object.ts";
import type { NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../network-event.ts";
import type { ProductRequests } from "../product-request.ts";
import { RequestFailure } from "../request-failure.ts";
import { ChatGptAnswerStream, type ToolMessage } from "./chatgpt-answer-stream.ts";
import { type Exchange, LinkedRequest, LineWriter } from "./chatgpt-exchange.ts";
import { ChatGptMarkers } from "./chatgpt-markers.ts";
import type { ScratchPadEntry } from "./chatgpt-scratch-pad.ts";
import { SubagentLines, SubagentResponses } from "./chatgpt-subagents.ts";
import { ChatGptUploads } from "./chatgpt-uploads.ts";

/**
 * `GET /backend-api/me`. The reader keeps only the email. A body with no
 * `email` field does not change the user. An empty email means that the
 * employee signed out. The reader does not read the body of an HTTP error.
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

/** One file of an attachment line. */
type AttachedFile = Extract<CaptureRecord, { type: "attachment" }>["files"][number];

/** The fields of the attachment line of a prompt. */
interface Attachment {
  /** The message ID of the prompt. */
  readonly messageId: string;
  readonly files: readonly [AttachedFile, ...AttachedFile[]];
}

/** The fields of a conversation request that the lines use. */
class ConversationRequest {
  private constructor(
    /** The method, the origin and the path of the request. */
    readonly endpoint: string,
    readonly conversationId: string | undefined,
    readonly messageId: string | undefined,
    readonly model: string | undefined,
    readonly text: string | undefined,
    /** The fields of the attachment line, when the prompt has one. */
    readonly attachment: Attachment | undefined,
  ) {}

  /**
   * Reads the JSON body. The prompt is in `messages[0].content.parts[0]`. A
   * new answer to the same prompt has no message. Gives undefined when the
   * body does not have this form, or names neither a conversation nor a
   * message.
   */
  static from(request: RequestSent): ConversationRequest | undefined {
    const body = request.body === undefined ? undefined : JsonObject.parse(request.body);
    const messages = body?.array("messages");
    if (body === undefined || messages === undefined) return undefined;
    const message = JsonObject.from(messages[0]);
    const parts = message?.object("content")?.array("parts");
    if (messages.length > 0 && parts === undefined) return undefined;
    const conversationId = body.text("conversation_id");
    const messageId = message?.text("id");
    if (conversationId === undefined && messageId === undefined) return undefined;
    const prompt = parts?.[0];
    const text = typeof prompt === "string" ? prompt : undefined;
    const attachment = ConversationRequest.attachmentOf(messageId, message);
    return new ConversationRequest(`${request.method} ${request.url}`, conversationId, messageId, body.text("model"), text, attachment);
  }

  /**
   * The attachment line of the prompt: the files in
   * `messages[0].metadata.attachments`, in their order, each with its `name`,
   * and with its `id` as the file ID when it is a text. A file with no name
   * is left out. Undefined when the prompt has no message ID, or no file is
   * left.
   */
  private static attachmentOf(messageId: string | undefined, message: JsonObject | undefined): Attachment | undefined {
    const files = (message?.object("metadata")?.array("attachments") ?? []).flatMap((item) => {
      const file = JsonObject.from(item);
      const name = file?.text("name");
      const fileId = file?.text("id");
      return name === undefined ? [] : [{ name, ...(fileId === undefined ? {} : { fileId }) }];
    });
    const [first, ...others] = files;
    return messageId === undefined || first === undefined ? undefined : { messageId, files: [first, ...others] };
  }
}

/**
 * The tool-call and tool-response lines of one answer stream, one for each
 * tool message. A line has the stamp of the event that added its message.
 * It has the text that the message has when the line is written: when the
 * message is finished, or when the answer ends.
 */
class ToolLines {
  /** The stamp of each tool message of the stream, in their order. */
  private readonly stamps: RecordBase[] = [];
  /** The number of tool messages that have a line. */
  private written = 0;

  constructor(
    private readonly stream: ChatGptAnswerStream,
    private readonly lines: LineWriter,
  ) {}

  /** Gives each tool message that the last event added the stamp of that event, at `time`. */
  stamp(time: string): void {
    while (this.stamps.length < this.stream.toolMessages.length) this.stamps.push(this.lines.stamp(time));
  }

  /**
   * Writes the lines of the tool messages that are finished, in their order,
   * in the thread `threadId`. When the answer has ended, writes the lines of
   * all tool messages. Only the message that the stream added last can be
   * not finished, so the lines come in the order of the messages.
   */
  write(threadId: string, answerEnded: boolean): void {
    for (;;) {
      const message = this.stream.toolMessages[this.written];
      const stamp = this.stamps[this.written];
      if (message === undefined || stamp === undefined || !(message.finished || answerEnded)) return;
      this.written += 1;
      this.lines.write(ToolLines.line(stamp, threadId, message));
    }
  }

  /**
   * The line of a tool message. The text of the message, with ChatGPT's
   * markers in a readable form, is the input of a tool call, or the output of
   * a tool response.
   */
  private static line(stamp: RecordBase, threadId: string, message: ToolMessage): CaptureRecord {
    const { tool } = message;
    const text = ChatGptMarkers.readable(message.text);
    if (message.type === "tool-call") return { ...stamp, type: "tool-call", threadId, tool, ...(text === "" ? {} : { input: text }) };
    return { ...stamp, type: "tool-response", threadId, tool, ...(text === "" ? {} : { output: text }) };
  }
}

/** A thinking line that has its stamp and its text, and waits for the thread ID. */
interface WaitingThinkingLine {
  readonly stamp: RecordBase;
  readonly kind: ThinkingKind;
  readonly text: string;
}

/**
 * The thinking lines of one answer stream: one line for each entry of the
 * scratch pad that has text. A line has the time of the event in which its
 * entry came. Patches change the entries while the model works. Thus the
 * lines of a message wait until the message ends: when the stream adds the
 * next message, or when the answer ends. Then each entry of the message
 * takes its seq, in the order of the entries, with the text that it has
 * then. An entry that a patch removed before the end takes no seq. As the
 * prompt line, the lines wait for the thread ID.
 *
 * A message can end when the stream adds the next message, and the next
 * message can take its seq in the same event. Thus `update()` must come
 * before the stamps of the other lines of the event.
 */
class ThinkingLines {
  /** The time of the event in which each entry came. */
  private readonly times = new WeakMap<ScratchPadEntry, string>();
  /** The number of messages of the scratch pad whose entries took their seq. */
  private ended = 0;
  private waiting: WaitingThinkingLine[] = [];

  constructor(
    private readonly stream: ChatGptAnswerStream,
    private readonly lines: LineWriter,
  ) {}

  /**
   * After an event at `time`: keeps the time of each entry that came in the
   * event, and stamps the lines of each message that ended. When the answer
   * has ended, each message has ended.
   */
  update(time: string, answerEnded: boolean): void {
    for (const message of this.stream.scratchPad.slice(this.ended)) {
      const ended = message.ended || answerEnded;
      for (const entry of message.entries) {
        const came = this.times.get(entry) ?? time;
        this.times.set(entry, came);
        if (ended && entry.text !== "") this.waiting.push({ stamp: this.lines.stamp(came), kind: entry.kind, text: entry.text });
      }
      if (ended) this.ended += 1;
    }
  }

  /** Writes the lines that have their stamps, in the thread `threadId`. */
  write(threadId: string): void {
    for (const { stamp, kind, text } of this.waiting) this.lines.write({ ...stamp, type: "thinking", threadId, kind, text });
    this.waiting = [];
  }
}

/**
 * `POST /backend-api/f/conversation`: the prompt, and its streamed answer.
 * The thread ID is the conversation ID of the request. A new conversation
 * gets its ID from the answer stream, so its prompt line waits until the ID
 * comes. If the request ends first, the thread ID is `new:` and the message
 * ID.
 *
 * When the prompt uses files, the attachment line comes right after the
 * prompt line. It has the time of the prompt line and the next seq, and it
 * waits with the prompt line for the thread ID.
 *
 * After a hand-off in the answer stream, the stream continues with the
 * stream items of a WebSocket topic, also after the request ends.
 *
 * The response line has the time of the first text of the answer. The
 * reader writes it when the answer ends: complete, or with no completion
 * (see `endAnswer()`). Then the line has the text so far. If no answer
 * message came, there is no response line.
 *
 * Each tool call and each tool response of the stream gives a tool line
 * (see `ToolLines`). Each entry of the scratch pad gives a thinking line (see
 * `ThinkingLines`). The start and the end of each subagent give tool lines
 * and a gap line (see `SubagentLines`). As the prompt line, these lines wait
 * for the thread ID. When the answer ends, the app requests the final
 * response of each subagent that the stream started.
 *
 * The exchange stays the latest answer of its thread until a new answer of
 * the thread replaces it. Thus a stop request finds it, also after the
 * request ends.
 */
class ConversationExchange implements Exchange {
  /** The start of the thread ID of a new conversation whose request ended before the conversation ID came. */
  private static readonly newThread = "new:";

  private readonly parser = new EventStreamParser();
  private readonly stream = new ChatGptAnswerStream();
  /** The IDs of the stream items that the exchange has from the topic of the hand-off. */
  private readonly streamItems = new Set<string>();
  private thread: string | undefined;
  /** True when the exchange gave the topic of its hand-off to the topics. */
  private handedOff = false;
  private answerStamp: RecordBase | undefined;
  /** How the answer ended. Undefined while the answer runs. */
  private ending: "complete" | "incomplete" | undefined;
  private responseWritten = false;
  /** True when the exchange wrote the user-stopped error line of its answer. */
  private stopWritten = false;
  private readonly tools: ToolLines;
  private readonly thinking: ThinkingLines;
  private readonly subagents: SubagentLines;
  private readonly promptStamp: RecordBase;
  /** The stamp of the attachment line, when the prompt has one. It has the seq after the prompt's. */
  private readonly attachmentStamp: RecordBase | undefined;

  constructor(
    private readonly request: ConversationRequest,
    /** The time of the request. */
    time: string,
    private readonly lines: LineWriter,
    private readonly topics: AnswerTopics,
    private readonly answers: LatestAnswers,
    responses: SubagentResponses,
  ) {
    this.promptStamp = lines.stamp(time);
    this.attachmentStamp = request.attachment === undefined ? undefined : lines.stamp(time);
    this.tools = new ToolLines(this.stream, lines);
    this.thinking = new ThinkingLines(this.stream, lines);
    this.subagents = new SubagentLines(this.stream, lines, responses);
    if (request.conversationId !== undefined) this.writePrompt(request.conversationId);
  }

  /** The thread of the answer, when it is known. */
  get threadId(): string | undefined {
    return this.thread;
  }

  /** The AI product's ID of the conversation, when the exchange knows it. A `new:` thread is not such an ID. */
  private get conversationId(): string | undefined {
    return this.thread?.startsWith(ConversationExchange.newThread) === true ? undefined : this.thread;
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

  finished(time: string): void {
    this.end(time);
  }

  failed(time: string): void {
    this.end(time);
  }

  /** The topic of the hand-off sent `done` at `time`. The answer ends here, if it did not end before. */
  topicDone(time: string): void {
    this.endAnswer(time);
  }

  /**
   * The employee stopped the answer at `time`. If the answer is not
   * complete, the exchange writes a user-stopped error line with this time.
   * It writes only one such line for its answer. The stop does not end the
   * answer, because the AI product can send more of the answer stream after
   * the stop.
   */
  stop(time: string): void {
    if (this.ending === "complete" || this.stopWritten || this.thread === undefined) return;
    this.stopWritten = true;
    this.lines.write({ ...this.lines.stamp(time), type: "error", threadId: this.thread, category: "user-stopped", endpoint: this.request.endpoint });
  }

  private update(time: string): void {
    const conversationId = this.stream.conversationId;
    if (this.thread === undefined && conversationId !== undefined) this.writePrompt(conversationId);
    const topic = this.stream.handoffTopic;
    if (!this.handedOff && topic !== undefined) {
      this.handedOff = true;
      this.topics.add(topic, this);
    }
    this.thinking.update(time, this.ending !== undefined);
    this.tools.stamp(time);
    this.subagents.stamp(time);
    const text = this.stream.answerText;
    if (this.answerStamp === undefined && text !== undefined && text !== "") this.answerStamp = this.lines.stamp(time);
    if (this.stream.complete || this.stream.interrupted) this.endAnswer(time);
    this.writeLines();
  }

  /** The request ended at `time`. After a hand-off, this does not end the answer: it continues on the topic. */
  private end(time: string): void {
    if (this.thread === undefined && this.request.messageId !== undefined) this.writePrompt(`${ConversationExchange.newThread}${this.request.messageId}`);
    if (!this.handedOff) this.endAnswer(time);
    this.writeLines();
  }

  /**
   * The answer ended at `time`, if it did not end before. The answer is
   * complete when the stream has `message_stream_complete`. If not, the
   * answer ended with no completion. This occurs when the request ends with
   * no hand-off, when the answer gets finish_details of the type
   * "interrupted", or when the topic of the hand-off sends `done`. If the
   * answer has no text at that time, its response line gets the time of the
   * end.
   */
  private endAnswer(time: string): void {
    if (this.ending !== undefined) return;
    this.ending = this.stream.complete ? "complete" : "incomplete";
    this.thinking.update(time, true);
    if (this.answerStamp === undefined && this.stream.answerText !== undefined) this.answerStamp = this.lines.stamp(time);
    this.subagents.end(time, this.conversationId);
    this.writeLines();
  }

  /** Writes the prompt line and the attachment line, when the thread ID is known. From then on, the exchange is the latest answer of the thread. */
  private writePrompt(threadId: string): void {
    this.thread = threadId;
    this.answers.set(threadId, this);
    const { messageId, model, text } = this.request;
    this.lines.write({
      ...this.promptStamp,
      type: "prompt",
      threadId,
      ...(messageId === undefined ? {} : { messageId }),
      ...(model === undefined ? {} : { model }),
      ...(text === undefined ? {} : { text }),
    });
    const { attachment } = this.request;
    if (attachment === undefined || this.attachmentStamp === undefined) return;
    this.lines.write({ ...this.attachmentStamp, type: "attachment", threadId, ...attachment });
  }

  /**
   * Writes the lines that are ready, when the thread ID is known: the
   * thinking lines, the tool lines, and then the response line, once, when
   * the answer has ended. The text of the response line has ChatGPT's
   * markers in a readable form.
   */
  private writeLines(): void {
    const { threadId } = this;
    if (threadId === undefined) return;
    this.thinking.write(threadId);
    this.tools.write(threadId, this.ending !== undefined);
    this.subagents.write(threadId);
    const text = this.stream.answerText;
    if (this.responseWritten || this.ending === undefined || text === undefined || this.answerStamp === undefined) return;
    this.responseWritten = true;
    const complete = this.ending === "complete";
    this.lines.write({ ...this.answerStamp, type: "response", threadId, text: ChatGptMarkers.readable(text), complete });
  }
}

/**
 * The latest answer of each thread. The stop request of the page names the
 * thread of the answer that the employee stopped. The answer can stop
 * before or after its request ends. Thus a thread keeps its latest answer
 * until a new answer of the thread replaces that answer.
 */
class LatestAnswers {
  private readonly exchanges = new Map<string, ConversationExchange>();

  /** The exchange has the latest answer of the thread. */
  set(threadId: string, exchange: ConversationExchange): void {
    this.exchanges.set(threadId, exchange);
  }

  /** The employee stopped the latest answer of the thread at `time`. Does nothing for a thread with no known answer. */
  stop(threadId: string, time: string): void {
    this.exchanges.get(threadId)?.stop(time);
  }
}

/**
 * The WebSocket topics of the answers after a hand-off, and the exchange of
 * each topic. The section "The answer hand-off" of
 * test/fixtures/chatgpt/README.md gives the form of the frames. Each frame is
 * a JSON array of messages. A message of a topic in the map has a stream
 * item or `done`. A stream item continues the answer stream of the exchange,
 * and `done` ends the topic and the answer. The reply to a subscribe command
 * has the messages that came before the subscription, in its `catchups`. The
 * topics ignore the other messages, for example heartbeats, presence replies
 * and the messages of other topics.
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
        exchange.topicDone(time);
        return;
    }
  }
}

/** A request of the AI product that the reader reads. */
type RequestKind = "conversation" | "stop" | "account";

/** A request that the reader reads, from the request to its end. */
interface OpenRequest {
  /** The method, the origin and the path. The error line of the request has it. */
  readonly endpoint: string;
  /** The exchange that reads the rest of the request, if any. */
  readonly exchange: Exchange | undefined;
}

/**
 * Changes the network events of ChatGPT's Chat mode into prompt,
 * attachment, response, tool-call, tool-response, thinking, file-upload, gap
 * and error lines. It reads these requests of the AI product, each with only
 * the bodies that it needs: the conversation request, the stop request, the
 * account request, and the upload requests (see `ChatGptUploads`). It also
 * reads the PUT of an upload to the upload address that the AI product
 * gives, with no body, and the frames of the WebSockets to the host of the
 * AI product and its subdomains, for the answers after a hand-off. Each line
 * names the email of the account, or "unknown" until the account request
 * gives it. A failed request gives an error line (see `RequestFailure`). The
 * reader also sends its own requests for the final responses of the
 * subagents (see `SubagentResponses`).
 */
export class ChatGptReader implements NetworkReader {
  /** The bodies that the reader reads of each request. The stop request and the account request need only one body. */
  private static readonly bodies: Readonly<Record<RequestKind, ReadBodies>> = {
    conversation: { requestBody: true, responseBody: true },
    stop: { requestBody: true, responseBody: false },
    account: { requestBody: false, responseBody: true },
  };

  private readonly conversationUrl: string;
  private readonly stopUrl: string;
  private readonly accountUrl: string;
  private readonly productHost: string;
  private readonly lines: LineWriter;
  /** The requests that the reader reads and that have not ended, by the browser's request ID. */
  private readonly requests = new Map<string, OpenRequest>();
  private readonly topics = new AnswerTopics();
  private readonly answers = new LatestAnswers();
  private readonly uploads: ChatGptUploads;
  private readonly subagents: SubagentResponses;

  /**
   * `product` is the address of the AI product. The reader reads only
   * requests to its origin, and the PUT of an upload to the upload address
   * that the AI product gives, for example on a storage host. The reader
   * sends its own requests for the final responses of the subagents through
   * `requests`.
   *
   * An error in a call to the reader goes to the caller. An error that
   * occurs after the end of the reader's own request goes to `reportError`,
   * for example when `sink` cannot write the line of the result.
   */
  constructor(product: URL, sink: RecordSink, requests: ProductRequests, reportError: (error: unknown) => void) {
    this.conversationUrl = new URL("/backend-api/f/conversation", product.origin).href;
    this.stopUrl = new URL("/backend-api/stop_conversation", product.origin).href;
    this.accountUrl = new URL("/backend-api/me", product.origin).href;
    this.productHost = product.hostname;
    this.lines = new LineWriter(sink);
    this.uploads = new ChatGptUploads(product, this.lines);
    this.subagents = new SubagentResponses(product, requests, this.lines, reportError);
  }

  reads(method: string, url: string): ReadBodies | undefined {
    const kind = this.requestKind(method, url);
    return kind === undefined ? this.uploads.reads(method, url) : ChatGptReader.bodies[kind];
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
    const request = this.requests.get(event.requestId);
    if (request === undefined) return;
    switch (event.kind) {
      case "response": {
        // An HTTP error ends the request when its status comes. The reader does not read the body of the error.
        const failure = RequestFailure.ofStatus(event.status);
        if (failure !== undefined) this.failed(event.requestId, request, event.time, failure);
        return;
      }
      case "data":
        request.exchange?.data(event.time, event.data);
        return;
      case "finished":
        this.requests.delete(event.requestId);
        request.exchange?.finished(event.time);
        return;
      case "failed":
        this.failed(event.requestId, request, event.time, RequestFailure.ofErrorText(event.errorText));
        return;
    }
  }

  private start(event: RequestSent): void {
    const exchange = this.exchangeOf(this.requestKind(event.method, event.url), event);
    this.requests.set(event.requestId, { endpoint: `${event.method} ${event.url}`, exchange });
  }

  /**
   * The request ended at `time` with no complete response. The exchange ends
   * first, so that the lines that it writes then come before the error line.
   * Then the reader writes the error line of the failure, or nothing when the
   * page aborted the request (`failure` is undefined).
   */
  private failed(requestId: string, request: OpenRequest, time: string, failure: RequestFailure | undefined): void {
    this.requests.delete(requestId);
    request.exchange?.failed(time);
    if (failure !== undefined) this.lines.write(failure.line(this.lines.stamp(time), request.endpoint, request.exchange ?? {}));
  }

  /**
   * Takes the request event of a request of this kind. Gives the exchange
   * that reads the rest of the request, if any.
   */
  private exchangeOf(kind: RequestKind | undefined, event: RequestSent): Exchange | undefined {
    switch (kind) {
      case "conversation": {
        const request = ConversationRequest.from(event);
        return request === undefined ? undefined : new ConversationExchange(request, event.time, this.lines, this.topics, this.answers, this.subagents);
      }
      case "account":
        return new AccountExchange(this.lines);
      case "stop":
        return this.stop(event);
      case undefined:
        return this.uploads.start(event);
    }
  }

  /**
   * `POST /backend-api/stop_conversation`: the employee stopped the answer.
   * The JSON body names the conversation in `conversation_id`. The reader
   * does not read the response. The error line of a failed stop request
   * has the thread of the `conversation_id`.
   */
  private stop(event: RequestSent): LinkedRequest {
    const conversationId = event.body === undefined ? undefined : JsonObject.parse(event.body)?.text("conversation_id");
    if (conversationId !== undefined) this.answers.stop(conversationId, event.time);
    return new LinkedRequest({ threadId: conversationId });
  }

  private requestKind(method: string, url: string): RequestKind | undefined {
    if (method === "POST" && url === this.conversationUrl) return "conversation";
    if (method === "POST" && url === this.stopUrl) return "stop";
    if (method === "GET" && url === this.accountUrl) return "account";
    return undefined;
  }
}
