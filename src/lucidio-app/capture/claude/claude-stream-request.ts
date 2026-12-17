import type { Exchange } from "../exchange.ts";
import { RequestGap } from "../gap-line.ts";
import type { Actor, LineWriter } from "../line-writer.ts";
import type { LostCause, RequestSent } from "../network-event.ts";
import type { MessageCompression, NotRead } from "../protobuf-message.ts";
import { AnswerEvent, ClaudeAnswerStream, StreamEnd, TooLargeEvent, UnreadableEvent } from "./claude-answer-stream.ts";
import type { ClaudeConversations } from "./claude-conversations.ts";
import { UnreadField } from "./protobuf-fields.ts";

/**
 * One stream of a conversation of Claude: `POST …/StreamTimeline`, from its
 * request to its end (ticket T15). The request is a frame of the Connect
 * protocol, and field 1 of its message is the conversation ID. The response
 * is the answer stream (see `ClaudeAnswerStream`). The reader reads the
 * bytes of the two bodies. Each event of the stream goes to the conversation
 * (see `ClaudeConversations`), also an event that the class cannot read:
 * the conversation writes its gap line (ticket T19). So does an event whose
 * lines pass the limit of the app: then the class reads no later event of
 * the stream (ticket ER28).
 *
 * The conversation ID is the thread ID of the error line of a failed stream
 * request (rule 11). The reader makes the exchange at the request event. A
 * gap line of the stream that is not a line of an answer names the user at
 * that event (ticket ER07). A failure after the stream gave an event, while no
 * answer of its conversation is open, loses no data: an idle stream gives no
 * error line when the laptop loses the network.
 */
export class ClaudeStreamRequest implements Exchange {
  private static readonly noBody: NotRead = { cause: "The request has no body." };
  private static readonly endsStream: NotRead = { cause: "The frame of the request ends a stream." };
  private static readonly noConversation: NotRead = { cause: "The frame has no conversation ID in field 1." };

  private readonly stream: ClaudeAnswerStream;
  /** The user at the request event. */
  private readonly actor: Actor;
  /** True when the stream gave an event. */
  private gaveEvent = false;
  /** True after the end of the stream: the class tells the end to the conversation one time. */
  private ended = false;

  constructor(
    /** The conversation ID in field 1 of the frame of the request. It is the thread ID of the lines of the request. */
    readonly threadId: string,
    /** The method, the origin and the path of the request. */
    private readonly endpoint: string,
    private readonly conversations: ClaudeConversations,
    private readonly lines: LineWriter,
    compression: MessageCompression,
  ) {
    this.stream = new ClaudeAnswerStream(compression);
    this.actor = lines.actor();
    conversations.streamOpened(threadId, endpoint);
  }

  /**
   * The conversation ID in field 1 of the message of the frame of the
   * request, or the cause when the reader cannot read it: the request has no
   * body, the body is not a frame of a message, or field 1 has no text that
   * is not empty.
   */
  static conversationOf(request: RequestSent, compression: MessageCompression): string | NotRead {
    if (request.bytes === undefined) return ClaudeStreamRequest.noBody;
    const message = ClaudeAnswerStream.frameMessage(request.bytes, "The body", compression);
    if (message instanceof StreamEnd) return ClaudeStreamRequest.endsStream;
    if ("cause" in message) return message;
    const conversationId = message.text(1);
    if (conversationId instanceof UnreadField) return { cause: conversationId.cause };
    return conversationId === undefined || conversationId === "" ? ClaudeStreamRequest.noConversation : conversationId;
  }

  /** True when the stream gave an event, and its conversation has no open answer. Then a failure loses no data. */
  get failureLosesNoData(): boolean {
    return this.gaveEvent && !this.conversations.hasOpenAnswer(this.threadId);
  }

  response(): void {}

  /** The reader reads the response as bytes, so no text comes. */
  data(): void {}

  /**
   * Takes the next piece of the response body, as bytes. Each event that the
   * piece completes goes to the conversation, with the cause of an event
   * that the class cannot read. The class does not read the bytes of the
   * frame that ends the stream. An event over the limit of the app goes to
   * the conversation at the time of the piece in which its lines passed the
   * limit (ticket ER28).
   */
  bytes(time: string, piece: Uint8Array): void {
    for (const event of this.stream.push(piece)) {
      this.gaveEvent = true;
      if (event instanceof AnswerEvent) this.conversations.streamEvent(this.threadId, this.endpoint, time, event);
      if (event instanceof UnreadableEvent) this.conversations.unreadableEvent(this.threadId, this.endpoint, time, event.cause, this.actor);
      if (event instanceof TooLargeEvent) this.conversations.tooLargeEvent(this.threadId, this.endpoint, time, this.actor);
    }
  }

  finished(): void {
    this.end();
  }

  failed(): void {
    this.end();
  }

  redirected(): void {
    this.end();
  }

  /**
   * The tap could not get the response body: a not-available gap line with the message of `cause`, with the
   * conversation ID as its thread ID (rule 14 of the browser capture plan, ticket ER22).
   */
  responseLost(time: string, cause: LostCause): void {
    this.lines.write(RequestGap.lostResponse(cause).line(this.lines.stamp(time, this.actor), this.endpoint, { threadId: this.threadId }));
  }

  /** The reader ends the answers itself when the capture stops (see `ClaudeConversations`). */
  captureStopped(): void {}

  private end(): void {
    if (this.ended) return;
    this.ended = true;
    this.conversations.streamEnded(this.threadId);
  }
}
