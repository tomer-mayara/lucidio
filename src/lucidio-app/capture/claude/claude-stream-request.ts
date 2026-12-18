import type { Exchange, ResponseHead } from "../exchange.ts";
import { RequestGap } from "../gap-line.ts";
import type { Actor, LineWriter } from "../line-writer.ts";
import type { LostCause, RequestSent } from "../network-event.ts";
import type { MessageCompression, NotRead } from "../protobuf-message.ts";
import { AnswerEvent, ClaudeAnswerStream, MessageList, StreamEnd, TooLargeEvent, UnreadableEvent } from "./claude-answer-stream.ts";
import type { ClaudeConversations, LostStream } from "./claude-conversations.ts";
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
 * the stream (ticket ER28). An event that lists the messages of a
 * conversation also goes to the conversation (ticket T37). The response can
 * have the type `application/connect+proto`: then its body has the frames of
 * the events with no event stream (see `response()`). The stream leaves the
 * readable streams of its conversation one time, in one of four ways (see
 * `leave()`).
 *
 * The conversation ID is the thread ID of the error line of a failed stream
 * request (rule 11). The reader makes the exchange at the request event. A
 * gap line of the stream that is not a line of an answer names the user at
 * that event (ticket ER07). A failure after the stream gave an event, while no
 * answer of its conversation is open, loses no data: an idle stream gives no
 * error line when the laptop loses the network. A failure after the frame
 * with the flag 2 or 3 also loses no data: the stream is retired at that
 * frame (ticket ER12).
 */
export class ClaudeStreamRequest implements Exchange {
  private static readonly noBody: NotRead = { cause: "The request has no body." };
  private static readonly endsStream: NotRead = { cause: "The frame of the request ends a stream." };
  private static readonly noConversation: NotRead = { cause: "The frame has no conversation ID in field 1." };
  /**
   * The gap line of a prompt whose answer can come only in a stream that an
   * event over the limit of the app stopped (ticket ER28, owner's decision of
   * 17 December 2026). The page keeps the stream, and the answers can come in
   * it.
   */
  private static readonly stoppedStream = new RequestGap(
    "unreadable-response",
    "An earlier event of the answer stream was larger than 4 MiB. The app cannot read this answer.",
  );
  /**
   * The gap line of a prompt whose answer can come only in a stream whose
   * response body the tap lost (ticket ER09, owner's decision 7 of 17
   * December 2026). It has the reason of the gap line of a stream that was
   * open at a stop of the capture (ticket T19).
   */
  private static readonly lostBody = new RequestGap("not-available", "The app lost the answer stream of the conversation. The app cannot read this answer.");

  private stream: ClaudeAnswerStream;
  /** The user at the request event. */
  private readonly actor: Actor;
  /** True when the stream gave an event. */
  private gaveEvent = false;
  /**
   * True after the frame with the flag 2 or 3 (ticket ER12) or the HTTP end
   * of the request: the stream is retired. The class tells the end to the
   * conversation one time. After that frame, the class reads no more bytes
   * of the response (see `bytes()`), and a later failure, abort or finish of
   * the request has no effect on an answer (see `failureLosesNoData`).
   */
  private ended = false;
  /** The stream as a lost stream, from when the reader reads no more of its events (see `leave()`). */
  private unread: LostStream | undefined;

  constructor(
    /** The conversation ID in field 1 of the frame of the request. It is the thread ID of the lines of the request. */
    readonly threadId: string,
    /** The method, the origin and the path of the request. */
    private readonly endpoint: string,
    private readonly conversations: ClaudeConversations,
    private readonly lines: LineWriter,
    private readonly compression: MessageCompression,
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

  /**
   * True when a failure of the request loses no data: the stream ended with
   * its frame with the flag 2 or 3 (ticket ER12), or it gave an event and its
   * conversation has no open answer. The reader reads it before the request
   * ends, so `ended` is true here only after that frame.
   */
  get failureLosesNoData(): boolean {
    return this.ended || (this.gaveEvent && !this.conversations.hasOpenAnswer(this.threadId));
  }

  /**
   * The start of the response tells how to read its body: as an event
   * stream, or as frames one after the other (ticket T37). The stream gave
   * its response, so a loss of the conversation that waited goes away (ticket
   * ER09, see `ClaudeConversations.streamOpened()`).
   */
  response(_time: string, head: ResponseHead): void {
    this.stream = new ClaudeAnswerStream(this.compression, head);
    this.conversations.streamResponded(this.threadId);
  }

  /** The reader reads the response as bytes, so no text comes. */
  data(): void {}

  /**
   * Takes the next piece of the response body, as bytes. Each event that the
   * piece completes goes to the conversation, with the cause of an event
   * that the class cannot read, and also an event that lists the messages of
   * a conversation (ticket T37). The class does not read the bytes of the
   * frame that ends the stream: the stream ends there (ticket ER12). From
   * that frame, the class reads nothing more of the response: no later
   * event of the same piece, and no later piece. An event over the limit of
   * the app goes to the conversation at the time of the piece in which its
   * lines passed the limit (ticket ER28).
   */
  bytes(time: string, piece: Uint8Array): void {
    if (this.ended) return;
    for (const event of this.stream.push(piece)) {
      this.gaveEvent = true;
      if (event instanceof StreamEnd) {
        this.leave("last-frame");
        return;
      }
      if (event instanceof AnswerEvent) this.conversations.streamEvent(this.threadId, this.endpoint, time, event);
      if (event instanceof MessageList) this.conversations.listEvent(this.threadId, this.endpoint, time, event, this.actor);
      if (event instanceof UnreadableEvent) this.conversations.unreadableEvent(this.threadId, this.endpoint, time, event.cause, this.actor);
      if (event instanceof TooLargeEvent) {
        this.conversations.tooLargeEvent(this.threadId, this.endpoint, time, this.actor);
        this.leave(ClaudeStreamRequest.stoppedStream);
      }
    }
  }

  finished(): void {
    this.leave("closed");
  }

  failed(): void {
    this.leave("closed");
  }

  redirected(): void {
    this.leave("closed");
  }

  /**
   * The tap could not get the response body. The stream is lost (ticket
   * ER09, see `leave()`): an answer that started in it can end with its
   * response line. Then comes a not-available gap line with the message of
   * `cause`, with the conversation ID as its thread ID (rule 14 of the
   * browser capture plan, ticket ER22).
   */
  responseLost(time: string, cause: LostCause): void {
    this.leave(ClaudeStreamRequest.lostBody);
    this.lines.write(RequestGap.lostResponse(cause).line(this.lines.stamp(time, this.actor), this.endpoint, { threadId: this.threadId }));
  }

  /** The reader ends the answers itself when the capture stops (see `ClaudeConversations`). */
  captureStopped(): void {}

  /**
   * The stream leaves the readable streams of its conversation (see
   * `ClaudeConversations.streamLeft()`). This happens one time, in one of
   * four ways:
   *
   * - `"closed"`: the HTTP end, failure or abort of the request;
   * - `"last-frame"`: the frame with the flag 2 or 3, a normal end (ticket ER12);
   * - `stoppedStream`: an event over the limit of the app, a loss (ticket ER28);
   * - `lostBody`: a response body that the tap lost, a loss (ticket ER09).
   *
   * After the first way, a later way changes nothing, with one exception:
   * after a loss, the stream stays open until the HTTP end, and the class
   * then tells that end. A loss gives the conversation a lost stream with
   * its gap line, when no readable stream of the conversation is left.
   */
  private leave(exit: "closed" | "last-frame" | RequestGap): void {
    if (exit === "closed") {
      if (this.ended) return;
      this.ended = true;
      this.conversations.streamLeft(this.threadId, { way: "closed", unread: this.unread });
      return;
    }
    if (this.ended || this.unread !== undefined) return;
    if (exit === "last-frame") {
      this.ended = true;
      this.conversations.streamLeft(this.threadId, { way: "last-frame" });
      return;
    }
    this.unread = { endpoint: this.endpoint, gap: exit };
    this.conversations.streamLeft(this.threadId, { way: "lost", stream: this.unread });
  }
}
