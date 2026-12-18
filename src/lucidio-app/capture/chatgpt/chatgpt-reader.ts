import type { CaptureRecord, Product, RecordBase, RecordSink, SeqCounter, ThinkingKind } from "../../audit-log/capture-record.ts";
import { AccountOrder, type UserChange } from "../account-order.ts";
import { EventStreamParser } from "../event-stream-parser.ts";
import { type Exchange, LinkedRequest, ResponseHead, UnknownRequest } from "../exchange.ts";
import { RequestGap, StopGap } from "../gap-line.ts";
import { HeldRequest } from "../held-request.ts";
import { JsonObject } from "../json-object.ts";
import { JsonResponse } from "../json-response.ts";
import { type Actor, LineWriter } from "../line-writer.ts";
import type { BodyLost, CaptureStop, LostCause, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../network-event.ts";
import type { ProductRequests } from "../product-request.ts";
import { RequestFailure } from "../request-failure.ts";
import { ChatGptAnswerStream, type ToolMessage } from "./chatgpt-answer-stream.ts";
import { ConversationRequest } from "./chatgpt-conversation-request.ts";
import { LatestAnswers, UserStop } from "./chatgpt-latest-answers.ts";
import { ChatGptMarkers } from "./chatgpt-markers.ts";
import { AnswerResumes, type BrokenAnswer, ResumeExchange, ResumeRequest } from "./chatgpt-resumes.ts";
import type { ScratchPadEntry } from "./chatgpt-scratch-pad.ts";
import { SubagentLines, SubagentResponses } from "./chatgpt-subagents.ts";
import { ChatGptUploads } from "./chatgpt-uploads.ts";

/**
 * `GET /backend-api/me`. The reader keeps only the email. A body with no
 * `email` field does not change the user. An empty email means that the
 * employee signed out. The reader does not read the body of an HTTP error.
 * A body that the tap could not get gives a not-available gap line, and does
 * not change the user (plan, rule 14, and `JsonResponse`). A late response
 * of an earlier request does not change the user after a newer request
 * changed it (ticket ER06, see `AccountOrder`).
 *
 * The request is an account check of the shell (review of PR 124): the app
 * sends none of its own requests from the request event until the end of
 * the request. The check ends when the request ends in any way, after the
 * reader set the user (see `ProductRequests.startAccountCheck()`).
 */
class AccountExchange extends JsonResponse {
  constructor(
    endpoint: string,
    lines: LineWriter,
    /** Sets the user, in the order of the requests. */
    private readonly setUser: UserChange,
    /** Ends the account check of the shell. */
    private readonly endCheck: () => void,
  ) {
    super(endpoint, lines);
  }

  finished(time: string): void {
    try {
      super.finished(time);
    } finally {
      this.endCheck();
    }
  }

  failed(): void {
    this.endCheck();
  }

  redirected(): void {
    this.endCheck();
  }

  captureStopped(): void {
    this.endCheck();
  }

  protected read(body: JsonObject): void {
    const email = body.string("email");
    if (email !== undefined) this.setUser(email);
  }
}

/**
 * The tool-call and tool-response lines of one answer stream, one for each
 * tool message. A line has the stamp of the event that added its message.
 * It has the text that the message has when the line is written: when the
 * message is finished, or when the answer ends. Each line names the user of
 * the prompt (ticket ER07).
 */
class ToolLines {
  /** The stamp of each tool message of the stream, in their order. */
  private readonly stamps: RecordBase[] = [];
  /** The number of tool messages that have a line. */
  private written = 0;

  constructor(
    private readonly stream: ChatGptAnswerStream,
    private readonly lines: LineWriter,
    /** The user at the prompt. */
    private readonly actor: Actor,
  ) {}

  /** Gives each tool message that the last event added the stamp of that event, at `time`. */
  stamp(time: string): void {
    while (this.stamps.length < this.stream.toolMessages.length) this.stamps.push(this.lines.stamp(time, this.actor));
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
 * then. An entry that a patch removed before the end takes no seq. The
 * entries of a message that is not visible when it ends (not from the
 * assistant, or hidden) take no seq either. As the
 * prompt line, the lines wait for the thread ID. Each line names the user of
 * the prompt (ticket ER07).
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
    /** The user at the prompt. */
    private readonly actor: Actor,
  ) {}

  /**
   * After an event at `time`: keeps the time of each entry that came in the
   * event, and stamps the lines of each message that ended and is visible.
   * When the answer has ended, each message has ended.
   */
  update(time: string, answerEnded: boolean): void {
    for (const message of this.stream.scratchPad.slice(this.ended)) {
      const ended = message.ended || answerEnded;
      const shown = ended && message.visible;
      for (const entry of message.entries) {
        const came = this.times.get(entry) ?? time;
        this.times.set(entry, came);
        if (shown && entry.text !== "") this.waiting.push({ stamp: this.lines.stamp(came, this.actor), kind: entry.kind, text: entry.text });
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

/** The gap line of an answer. */
interface AnswerGap {
  /** Gives the gap line in a thread. */
  readonly line: (threadId: string) => CaptureRecord;
  /** True when the gap line takes the place of the response line. The gap line of a late topic does not. */
  readonly replacesResponse: boolean;
}

/** How an answer ended: complete, with no completion, or cut off because the capture stopped first. */
type AnswerEnding = "complete" | "incomplete" | "cut-off";

/**
 * `POST /backend-api/f/conversation`: the prompt, and its streamed answer.
 * The thread ID is the conversation ID of the request. A new conversation
 * gets its ID from the answer stream, so its prompt line waits until the ID
 * comes. If the request ends or the capture stops first, the thread ID is
 * `new:` and the message ID.
 *
 * When the prompt uses files, the attachment line comes right after the
 * prompt line. It has the time of the prompt line and the next seq, and it
 * waits with the prompt line for the thread ID.
 *
 * After a hand-off in the answer stream, the stream continues with the
 * stream items of a WebSocket topic, also after the request ends.
 *
 * A failed request gives an error line after the lines of the answer so far
 * (plan, rule 11). But a failed connection after the answer is complete, or
 * after the hand-off, gives no error line: the answer is complete, or it
 * continues on the topic, so the failure loses no part of it (see
 * `failureLosesNoData`). An event stream that breaks before the end of the
 * answer, with no hand-off, waits 60 seconds for a resume, which can
 * continue it (see `broke()`, ticket T34).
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
 * response of each subagent that the stream names.
 *
 * From its prompt line, the answer is the latest answer of its thread, for
 * a stop request of the page (see `LatestAnswers`). The stop request can
 * come after the request ends. A stop writes a user-stopped error line and
 * does not end the answer, because the AI product can send more of the
 * answer stream after the stop. A complete or cut-off answer gives no line
 * at a stop, so the latest answers forget it at its end. After an end with
 * no completion, they keep only its `UserStop` (ticket ER17). An answer in a
 * `new:` thread is never a latest answer, because a stop request names
 * only a conversation ID of the AI product.
 *
 * An answer that the reader cannot read gives an unreadable-response gap
 * line (plan, rule 13). The answer has at most one gap line, and it waits
 * for the thread ID. The reasons of the stream (see
 * `ChatGptAnswerStream.problem`) give the line at the time of their event.
 * The other reasons are a response that is not an event stream, an answer
 * that ends with no content (see `endAnswer()`), and a redirect. A response
 * body that the tap could not get gives a not-available gap line in the same
 * way (see `responseLost()`). The gap line takes the place of the response
 * line, and also its seq, if the text of the answer took one (see
 * `addGap()`). Thus the reader loses no seq. A topic that does not come also
 * gives a gap line (see `topicLate()`), but the answer keeps its response
 * line. A gap line of the answer stream names the request whose response
 * the exchange reads: after a resume, the resume (ticket T34).
 *
 * When the capture stops, an answer that has not ended is cut off, and the
 * exchange writes the lines that wait (see `cutOff()`). After a hand-off, a
 * new document of the page also cuts the answer off, when the new page does
 * not subscribe to the topic again in 60 seconds (see `AnswerTopics`). An
 * event of the answer stream over the limit of the app also cuts the answer
 * off, with a gap line, and the exchange reads no later event of the answer
 * (see `eventTooLarge()`, ticket ER28).
 *
 * The turn starts at the request event. Each line of the turn names the user
 * at that event, also when the reader writes the line after a change of the
 * account or a sign-out (ticket ER07): the prompt line, the attachment line,
 * the lines of the answer, the gap lines of the answer, and the lines of the
 * app's own requests for the subagents. The user-stopped error line names
 * the user at the stop request.
 */
class ConversationExchange implements BrokenAnswer {
  /** The start of the thread ID of a new conversation whose conversation ID did not come. */
  private static readonly newThread = "new:";
  /** The messages of the gap lines of an answer that the reader cannot read, apart from the reasons of the stream. */
  private static readonly notEventStream = "The response is not an event stream.";
  private static readonly noContent = new RequestGap("unreadable-response", "The answer stream has no answer message, no tool message and no subagent marker.");
  private static readonly redirect = "The request got a redirect.";
  private static readonly lateTopic = new RequestGap(
    "unreadable-response",
    "No stream item that the app can read and no done came on the WebSocket topic of the stream_handoff in 60 seconds.",
  );

  /** The parser of the answer stream, with the limit of the app for one event (ticket ER28). A resume gets a new parser (see `resume()`). */
  private parser = new EventStreamParser(EventStreamParser.appLimit);
  private readonly stream = new ChatGptAnswerStream();
  /** The IDs of the stream items that the exchange has from the topic of the hand-off. */
  private readonly streamItems = new Set<string>();
  private thread: string | undefined;
  /** True when the response is an event stream with a status from 200 to 299. */
  private streaming = false;
  /**
   * The request whose response the exchange reads: the conversation
   * request, or the last resume that continues the answer (ticket T34). A
   * gap line of the answer stream names it.
   */
  private responseEndpoint: string;
  /** The number of the events of the answer stream that the parser gave. */
  private received = 0;
  /** While the answer waits for a resume: the time of the break, and the error line of the failure (see `broke()`). */
  private waitsSince: { readonly time: string; readonly error: () => void } | undefined;
  /** True when the exchange gave the topic of its hand-off to the topics. */
  private handedOff = false;
  private answerStamp: RecordBase | undefined;
  /** How the answer ended. Undefined while the answer runs. */
  private ending: AnswerEnding | undefined;
  private responseWritten = false;
  /** The user-stopped error line of the answer, from when the thread is known (see `writePrompt()`). */
  private userStop: UserStop | undefined;
  /** The gap line of the answer, when it has one. */
  private gap: AnswerGap | undefined;
  private gapWritten = false;
  private readonly tools: ToolLines;
  private readonly thinking: ThinkingLines;
  private readonly subagents: SubagentLines;
  /** The user at the request event. */
  private readonly actor: Actor;
  /** The number of the document of the page at the request event (see `AnswerTopics.document`). */
  private readonly document: number;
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
    private readonly resumes: AnswerResumes,
  ) {
    this.actor = lines.actor();
    this.responseEndpoint = request.endpoint;
    this.document = topics.document;
    this.promptStamp = lines.stamp(time, this.actor);
    this.attachmentStamp = request.attachment === undefined ? undefined : lines.stamp(time, this.actor);
    this.tools = new ToolLines(this.stream, lines, this.actor);
    this.thinking = new ThinkingLines(this.stream, lines, this.actor);
    this.subagents = new SubagentLines(this.stream, lines, this.actor, responses);
    if (request.conversationId !== undefined) this.writePrompt(request.conversationId);
  }

  /** The thread of the answer, when it is known. */
  get threadId(): string | undefined {
    return this.thread;
  }

  /** The number of the events of the answer stream that the reader got, from the request and from each resume that continues it (ticket T34). */
  get events(): number {
    return this.received;
  }

  /**
   * True when a later failure of the request loses no part of the answer:
   * the answer is complete, or it continues on the topic of its hand-off.
   * Then the failure gives no error line, as a stop after the end of a
   * complete answer gives none (see `forgetStop()`). The failure of an
   * answer that is not complete and has no hand-off gives the error line,
   * also when the answer ended with no completion.
   */
  get failureLosesNoData(): boolean {
    return this.ending === "complete" || this.handedOff;
  }

  /**
   * True when the answer got finish_details of the type "interrupted". The
   * answer then ended (see `update()`). ChatGPT sends this in the last
   * stream item of an answer that the employee stopped. After it, the page
   * unsubscribes from the topic of the hand-off, so no `done` comes (see
   * `AnswerTopics`).
   */
  get interrupted(): boolean {
    return this.stream.interrupted;
  }

  /** The AI product's ID of the conversation, when the exchange knows it. A `new:` thread is not such an ID. */
  private get conversationId(): string | undefined {
    return this.thread?.startsWith(ConversationExchange.newThread) === true ? undefined : this.thread;
  }

  /** True when a stop wrote the user-stopped error line of the answer. */
  private get stopped(): boolean {
    return this.userStop?.written === true;
  }

  /** Takes the next piece of the answer stream, at `time`. After an event over the limit, the exchange reads no more of the stream (see `eventTooLarge()`). */
  data(time: string, text: string): void {
    if (this.parser.stopped) return;
    for (const event of this.parser.push(text)) {
      this.received += 1;
      this.stream.apply(event);
      this.update(time);
    }
    if (this.parser.stopped) this.eventTooLarge(time);
  }

  /**
   * Takes a stream item of the topic of the hand-off, with the time of its
   * frame. Skips an item that the exchange already has. After an event over
   * the limit, the exchange reads no item and keeps no new ID (ticket ER28).
   */
  streamItem(time: string, id: string, text: string): void {
    if (this.parser.stopped || this.streamItems.has(id)) return;
    this.streamItems.add(id);
    this.data(time, text);
  }

  /** A response with a status from 200 to 299 that is not an event stream gives the gap line at the time of the response. */
  response(time: string, head: ResponseHead): void {
    this.streaming = head.succeeded && head.isEventStream;
    if (!head.succeeded || head.isEventStream) return;
    this.stream.cannotRead(ConversationExchange.notEventStream);
    this.update(time);
  }

  finished(time: string): void {
    this.end(time, true);
  }

  failed(time: string): void {
    this.end(time, false);
  }

  /**
   * The connection of the answer stream failed at `time` (ticket T34, rule
   * 1). When the stream broke before the end of the answer, with no
   * hand-off, in a conversation of the AI product, the answer waits 60
   * seconds for a resume, and gives true. Then the exchange writes no line
   * now, and holds `error`, the error line of the failure. A resume can then
   * continue the answer stream (see `resume()`). If none does, the answer
   * gets the lines of a break with no resume (see `release()`). Else the
   * answer does not wait, and this gives false. A stream in a `new:` thread
   * does not wait, because a resume names a conversation of the AI product.
   */
  broke(time: string, error: () => void): boolean {
    if (!this.streaming || this.ending !== undefined || this.handedOff || this.conversationId === undefined) return false;
    this.waitsSince = { time, error };
    this.resumes.hold(this.conversationId, this, time);
    return true;
  }

  /**
   * A resume of the request `endpoint` continues the answer stream: the
   * break lost no part of the answer, so it gives no error line. The page
   * counts only whole events, so the resume sends an event that the break
   * cut again, in full. Thus the exchange reads the resume with a new
   * parser, which drops the part of the event that the break cut. The state
   * of the answer stream stays: the last message, the last path and the last
   * op. A later gap line of the answer stream names the resume, because its
   * response has the event.
   */
  resume(endpoint: string): void {
    this.waitsSince = undefined;
    this.parser = new EventStreamParser(EventStreamParser.appLimit);
    this.responseEndpoint = endpoint;
  }

  /**
   * No resume continued the answer: in 60 seconds, or at a resume that the
   * reader cannot join. The answer ends with no completion at the time of
   * the break, as a failed request ends it: its response line has the text
   * so far, and is not complete. Then the error line of the failure comes.
   * It takes its seq now.
   */
  release(): void {
    this.endWait((time) => this.endAnswer(time, false));
  }

  /**
   * The capture stopped while the answer waits for a resume. The answer gets
   * the lines of a break with no resume at once, as in `release()`. As at a
   * cut-off (see `cutOff()`), the app requests no final response of a
   * subagent after the stop of the capture.
   */
  releaseAtStop(): void {
    this.endWait((time) => {
      this.close(time, "incomplete");
      this.writeLines();
    });
  }

  /** If the answer waits for a resume, it stops its wait, ends with `end` at the time of the break, and writes the error line of the break. */
  private endWait(end: (time: string) => void): void {
    const { waitsSince } = this;
    if (waitsSince === undefined) return;
    this.waitsSince = undefined;
    end(waitsSince.time);
    waitsSince.error();
  }

  /**
   * The tap could not get the response body of the resume that continues
   * the answer, at `time`, for `cause`. If the answer has not ended and has
   * no gap line, it gets a not-available gap line with this time, the
   * message of the cause and the endpoint of the resume. As the gap line of
   * a late topic, the line takes its seq when it is written, and it does not
   * take the place of the response line, which keeps the text so far.
   */
  resumeLost(time: string, cause: LostCause): void {
    if (this.gap !== undefined || this.ending !== undefined) return;
    const endpoint = this.responseEndpoint;
    const line = (threadId: string) => RequestGap.lostResponse(cause).line(this.lines.stamp(time, this.actor), endpoint, { threadId });
    this.gap = { line, replacesResponse: false };
    this.writeLines();
  }

  /** A redirect ends the request with no answer. It gives the gap line at the time of the redirect. */
  redirected(time: string): void {
    this.stream.cannotRead(ConversationExchange.redirect);
    this.update(time);
    this.end(time, false);
  }

  /**
   * The tap could not get the response body at `time`, for `cause`. The
   * answer gets a not-available gap line with this time and the message of
   * the cause (ticket ER22), in the place of the response line, if it has no
   * gap line. Thus the end of the request gives no gap line for no content.
   */
  responseLost(time: string, cause: LostCause): void {
    this.addGap(time, RequestGap.lostResponse(cause));
    this.writeLines();
  }

  /**
   * No more events come for the answer after `time`: the capture stopped,
   * or the page replaced its document and did not subscribe to the topic of
   * the hand-off again (see `AnswerTopics`, ticket ER11). The exchange
   * writes the lines that wait, in the thread `new:` and the message ID if
   * the conversation ID did not come. An answer that has not ended is cut
   * off: its response line has the text so far, and is not complete. If the
   * answer has no text, its response line gets this time. A cut-off answer
   * gets no gap line for no content, and the app requests no final response
   * of a subagent.
   */
  cutOff(time: string): void {
    this.useNewThread();
    this.close(time, "cut-off");
    this.writeLines();
  }

  /** The capture stopped at `time`: the answer is cut off (see `cutOff()`). */
  captureStopped(time: string): void {
    this.cutOff(time);
  }

  /**
   * The lines of an event of the answer stream passed the limit of the app
   * at `time`, before the event ended (ticket ER28, owner's decision of 17
   * December 2026). The parser holds nothing and gives no later event, so
   * the exchange reads no more of the answer: also no stream item of the
   * topic after a hand-off, because the items go through the same parser. A
   * later event can depend on the event that the parser dropped, so the
   * exchange does not read on. An answer that has not ended is cut off (see
   * `cutOff()`): its response line has the text so far and is not complete.
   * It also gets an unreadable-response gap line with this time, if it has no
   * gap line. As the gap line of a late topic, the line takes its seq when it
   * is written, and it does not take the place of the response line. An
   * answer that ended gets no line. After a hand-off, the topics forget the
   * topic of the answer and its wait, also when the answer ended: no later
   * item of the topic can end it, and after a stop the page sends no `done`
   * (see `AnswerTopics.release()`).
   */
  private eventTooLarge(time: string): void {
    const topic = this.stream.handoffTopic;
    if (this.handedOff && topic !== undefined) this.topics.release(topic, this);
    if (this.ending !== undefined) return;
    if (this.gap === undefined) {
      const endpoint = this.responseEndpoint;
      const line = (threadId: string) => RequestGap.tooLargeEvent.line(this.lines.stamp(time, this.actor), endpoint, { threadId });
      this.gap = { line, replacesResponse: false };
    }
    this.cutOff(time);
  }

  /** The topic of the hand-off sent `done` at `time`. The answer ends here, if it did not end before. */
  topicDone(time: string): void {
    this.endAnswer(time, true);
  }

  /**
   * No stream item that the reader can read and no `done` came on the topic
   * of the hand-off at `handoff` in 60 seconds. The answer gets a gap line with the time of the
   * hand-off, if it has no gap line and has not ended. A stop is not a gap:
   * after a stop, the page unsubscribes from the topic, and the user-stopped
   * error line tells why the answer is missing. The line takes its seq when
   * it is written. It does not take the place of the response line, because
   * the exchange still reads the topic if it comes later. If the topic then
   * comes in a form that the reader cannot read, the answer keeps this one
   * gap line, and its response line has the text so far.
   *
   * The gap line depends on the topic, and the response line depends on the
   * text. Thus an answer with text before the hand-off gets both lines when
   * its topic gives nothing, also when the answer is then cut off at a new
   * document of the page or at a stop of the capture (owner's decision of
   * 17 December 2026, ticket ER11).
   */
  topicLate(handoff: string): void {
    if (this.gap !== undefined || this.ending !== undefined || this.stopped) return;
    const endpoint = this.responseEndpoint;
    const line = (threadId: string) => ConversationExchange.lateTopic.line(this.lines.stamp(handoff, this.actor), endpoint, { threadId });
    this.gap = { line, replacesResponse: false };
    this.writeLines();
  }

  private update(time: string): void {
    const conversationId = this.stream.conversationId;
    if (this.thread === undefined && conversationId !== undefined) this.writePrompt(conversationId);
    const { problem } = this.stream;
    if (problem !== undefined && this.ending === undefined) this.addGap(time, new RequestGap("unreadable-response", problem));
    const topic = this.stream.handoffTopic;
    if (!this.handedOff && topic !== undefined) {
      this.handedOff = true;
      this.topics.add(topic, this, time, this.document);
    }
    this.thinking.update(time, this.ending !== undefined);
    this.tools.stamp(time);
    this.subagents.stamp(time);
    const text = this.stream.answerText;
    if (text !== undefined && text !== "") this.stampAnswer(time);
    if (this.stream.complete || this.stream.interrupted) this.endAnswer(time, true);
    this.writeLines();
  }

  /**
   * The request ended at `time`. After a hand-off, this does not end the
   * answer: it continues on the topic. `endedNormally` is false when the
   * request failed, the page aborted it, or a redirect ended it.
   */
  private end(time: string, endedNormally: boolean): void {
    this.useNewThread();
    if (!this.handedOff) this.endAnswer(time, endedNormally);
    this.writeLines();
  }

  /** If the conversation ID did not come, the thread is `new:` and the message ID: writes the prompt line in that thread. */
  private useNewThread(): void {
    if (this.thread === undefined && this.request.messageId !== undefined) this.writePrompt(`${ConversationExchange.newThread}${this.request.messageId}`);
  }

  /**
   * The answer ended at `time`, if it did not end before. The answer is
   * complete when the stream has `message_stream_complete`. If not, the
   * answer ended with no completion. This occurs when the request ends with
   * no hand-off, when the answer gets finish_details of the type
   * "interrupted", or when the topic of the hand-off sends `done`.
   *
   * When the answer ended normally with no answer message, no tool message
   * and no subagent marker, it gets a gap line at the time of the end. A
   * stop, a failed request, an abort and a redirect do not give this gap
   * line (`endedNormally` is false for the last three). Then the app
   * requests the final response of each subagent that the stream started.
   */
  private endAnswer(time: string, endedNormally: boolean): void {
    if (!this.close(time, this.stream.complete ? "complete" : "incomplete")) return;
    if (endedNormally && !this.stopped && !this.stream.hasContent) this.addGap(time, ConversationExchange.noContent);
    this.subagents.end(time, this.conversationId);
    this.writeLines();
  }

  /**
   * The answer ends at `time` in this way, if it did not end before. Each
   * entry of the scratch pad takes its seq. If the answer has no text at
   * that time, its response line gets the time of the end. Gives false when
   * the answer ended before.
   */
  private close(time: string, ending: AnswerEnding): boolean {
    if (this.ending !== undefined) return false;
    this.ending = ending;
    this.thinking.update(time, true);
    if (this.stream.answerText !== undefined) this.stampAnswer(time);
    this.forgetStop();
    return true;
  }

  /**
   * A complete answer gives no user-stopped error line at a later stop. A
   * cut-off answer gives none either, because the reader did not get the end
   * of the answer. Thus, after such an end, the latest answers forget the
   * answer, if it is still the latest answer of its thread (ticket ER17).
   * After an end with no completion, they keep its `UserStop`, for a stop
   * that comes after the end.
   */
  private forgetStop(): void {
    if (this.userStop !== undefined && (this.ending === "complete" || this.ending === "cut-off")) this.answers.forget(this.userStop);
  }

  /**
   * The reader cannot read the answer, from the event at `time`. The answer
   * gets this gap line with the time of the event, if it has no gap line.
   * The gap line takes the place of the response line. If the text of the
   * answer took its seq already, the gap line takes that seq, so that no seq
   * is lost.
   */
  private addGap(time: string, gap: RequestGap): void {
    if (this.gap !== undefined) return;
    const stamp = this.answerStamp === undefined ? this.lines.stamp(time, this.actor) : { ...this.answerStamp, time };
    const endpoint = this.responseEndpoint;
    this.gap = { line: (threadId) => gap.line(stamp, endpoint, { threadId }), replacesResponse: true };
  }

  /** The response line takes its seq at `time`, if it has none, and if no gap line takes its place. */
  private stampAnswer(time: string): void {
    if (this.answerStamp === undefined && this.gap?.replacesResponse !== true) this.answerStamp = this.lines.stamp(time, this.actor);
  }

  /**
   * Writes the prompt line and the attachment line, when the thread ID is
   * known. From then on, the answer is the latest answer of the thread. The
   * answer can end before its thread ID comes: then the latest answers keep
   * it only when it ended with no completion (see `forgetStop()`).
   *
   * A `new:` thread is not a latest answer: a stop request names the AI
   * product's conversation ID, so it can never name this thread (ticket
   * ER17). The lines of the answer keep the `new:` thread.
   */
  private writePrompt(threadId: string): void {
    this.thread = threadId;
    if (this.conversationId !== undefined) {
      this.userStop = new UserStop(this.lines, threadId, this.request.endpoint);
      this.answers.set(this.userStop);
      this.forgetStop();
    }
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
   * thinking lines, the tool lines, the gap line, and then the response line,
   * once, when the answer has ended. The text of the response line has
   * ChatGPT's markers in a readable form. When the gap line takes the place
   * of the response line, the answer has no response line.
   */
  private writeLines(): void {
    const { threadId } = this;
    if (threadId === undefined) return;
    this.thinking.write(threadId);
    this.tools.write(threadId, this.ending !== undefined);
    this.subagents.write(threadId);
    if (this.gap !== undefined && !this.gapWritten) {
      this.gapWritten = true;
      this.lines.write(this.gap.line(threadId));
    }
    const text = this.stream.answerText;
    if (this.responseWritten || this.ending === undefined || text === undefined || this.answerStamp === undefined || this.gap?.replacesResponse === true) return;
    this.responseWritten = true;
    const complete = this.ending === "complete";
    this.lines.write({ ...this.answerStamp, type: "response", threadId, text: ChatGptMarkers.readable(text), complete });
  }
}

/** The wait of a topic for a stream item that the reader can read, or for `done`. */
interface TopicWait {
  /** The time from which the topic has 60 seconds: of its hand-off, or of the last new document of the page. */
  readonly since: string;
  /**
   * The time of the hand-off, while no stream item that the reader can read
   * and no `done` came on the topic since then, and the topic has no gap
   * line. Then the end of the wait gives the gap line of a late topic.
   */
  readonly handoff: string | undefined;
  /**
   * The number of the document of the page from which the wait has its 60
   * seconds, when the wait is for a new document of the page. Then only a
   * frame of a WebSocket of that document ends the wait, and the end of the
   * 60 seconds cuts the answer off. Undefined for the wait after a hand-off
   * on the same document.
   */
  readonly document: number | undefined;
}

/**
 * The WebSocket topics of the answers after a hand-off, and the exchange of
 * each topic. The section "The answer hand-off" of
 * test/fixtures/chatgpt/README.md gives the form of the frames. Each frame is
 * a JSON array of messages. A message of a topic in the map has a stream
 * item or `done`. A stream item continues the answer stream of the exchange,
 * and `done` ends the topic and the answer. The stream item that gives the
 * answer finish_details of the type "interrupted" also ends the topic: after
 * a stop, ChatGPT sends no more of the answer, the page unsubscribes, and no
 * `done` comes (ticket ER17). The reader reads the topic until that item,
 * also after the stop request. An event over the limit of the app also ends
 * the topic: the exchange reads no later item, also not that last item (see
 * `release()`, ticket ER28). The reply to a subscribe command
 * has the messages that came before the subscription, in its `catchups`. The
 * topics ignore the other messages, for example heartbeats, presence replies
 * and the messages of other topics.
 *
 * A stream item that the reader can read, or `done`, must come on a topic in
 * 60 seconds after its hand-off (plan, rule 13). The reader can read a stream
 * item that has a `stream_item_id` and an `encoded_item`. The topics check this limit at each event that
 * the reader gets (see `checkLimit()`), so the capture needs no timer.
 *
 * When the page replaces its document, for example at a reload, the new
 * document does not have the subscriptions of the old one. If ChatGPT's new
 * page subscribes to a topic again, the reply has the items so far in its
 * catchups, and then the rest of the answer comes. Thus the topics then
 * start the 60 seconds again for each topic that has not ended, also for a
 * topic that had items (ticket ER11). A stream item that the reader can
 * read, or `done`, in that time continues the answer as before. If none
 * comes, the answer is cut off at the time of the new document, and the
 * topic is forgotten (see `ConversationExchange.cutOff()`). The cut-off
 * gives no gap line. Only a topic on which nothing that the reader can read
 * came since its hand-off first gets the gap line of a late topic, with the
 * time of the hand-off, as with no new document. If the answer has text
 * from before the hand-off, it then also gets its response line (see
 * `ConversationExchange.topicLate()`).
 *
 * The tap can give an event of the old document after the new document: the
 * data of an old request, or a frame of an old WebSocket. Only the new page
 * can continue the answer. Thus:
 * - A hand-off on a request that started before the new document waits 60
 *   seconds from the new document, or from the hand-off if it is later, as
 *   a topic at the new document does (see `add()`). A request of the new
 *   page waits 60 seconds from its hand-off, as usual.
 * - The topics keep the document of each WebSocket: the document at its
 *   first frame (see `socketDocument()`). A frame of a WebSocket of the old
 *   document adds its stream items to the answer, and its `done` ends the
 *   answer, but it does not end the wait for the new page. A stream item on
 *   a WebSocket of the new page ends the wait, also an item that the
 *   exchange has already, for example in the catchups of a subscription.
 */
export class AnswerTopics {
  /** The time in which a stream item that the reader can read, or `done`, must come on a topic after its hand-off, in ms. */
  private static readonly limit = 60_000;

  private readonly exchanges = new Map<string, ConversationExchange>();
  /** The wait of each topic on which no stream item that the reader can read and no `done` came since its hand-off, or since the last new document of the page. */
  private readonly waiting = new Map<string, TopicWait>();
  /** The number of the document of the page: see `document`. */
  private current = 0;
  /** The time of the last new document of the page, if one came. */
  private replaced: string | undefined;
  /** The number of the document of each WebSocket of the last two documents of the page: see `socketDocument()`. */
  private readonly sockets = new Map<string, number>();

  /** The number of the document of the page: 0 for the first document, and one more at each new document. */
  get document(): number {
    return this.current;
  }

  /** The number of topics whose answer the reader still reads (ticket ER17). */
  get size(): number {
    return this.exchanges.size;
  }

  /**
   * The answer of the exchange continues on the topic, after the hand-off at
   * `time`. The topic stays until its `done` message, until the stream
   * item that interrupts the answer, or until an event over the limit of the
   * app (see `release()`), also after the request ends.
   * `document` is the number of the document of the page at the
   * request. If the page replaced that document, the topic waits as a topic
   * at the last new document (see `documentReplaced()`), from the time of
   * that document, or from `time` if it is later.
   */
  add(topic: string, exchange: ConversationExchange, time: string, document: number): void {
    this.exchanges.set(topic, exchange);
    const { replaced } = this;
    if (document === this.current || replaced === undefined) {
      this.waiting.set(topic, { since: time, handoff: time, document: undefined });
      return;
    }
    const since = Date.parse(time) > Date.parse(replaced) ? time : replaced;
    this.waiting.set(topic, { since, handoff: time, document: this.current });
  }

  /**
   * The page replaced its document at `time`. Each topic that has not ended
   * waits 60 seconds from `time`, for a stream item that the reader can read
   * on a WebSocket of the new document, or for `done`. A topic that still
   * waits since its hand-off keeps the time of its hand-off for its gap line.
   * The topics forget the WebSockets of the documents before the old one:
   * these closed at the last new document, so their frames came before.
   */
  documentReplaced(time: string): void {
    this.current += 1;
    this.replaced = time;
    for (const [socket, document] of this.sockets) {
      if (document < this.current - 1) this.sockets.delete(socket);
    }
    for (const topic of this.exchanges.keys()) {
      const handoff = this.waiting.get(topic)?.handoff;
      this.waiting.set(topic, { since: time, handoff, document: this.current });
    }
  }

  /**
   * An event came at `time`. When no stream item that the reader can read
   * and no `done` came on a topic in more than 60 seconds, its wait ends.
   * If nothing that the reader can read came since the hand-off, the
   * exchange of the topic gets its gap line, with the time of the hand-off.
   * When the wait started at the hand-off, the topic stays, so the exchange
   * still reads it if it comes later. When the wait started at a new
   * document of the page, the exchange then cuts its answer off at the time
   * of that document, and the topics forget the topic.
   */
  checkLimit(time: string): void {
    const now = Date.parse(time);
    for (const [topic, { since, handoff, document }] of this.waiting) {
      const late = now - Date.parse(since) > AnswerTopics.limit;
      if (!late) continue;
      this.waiting.delete(topic);
      const exchange = this.exchanges.get(topic);
      if (handoff !== undefined) exchange?.topicLate(handoff);
      if (document === undefined) continue;
      this.exchanges.delete(topic);
      exchange?.cutOff(since);
    }
  }

  /**
   * The capture stopped at `time`. Cuts off the answer of each topic (see
   * `ConversationExchange.cutOff()`), and forgets the topics. The
   * reader checks the limit first, so that the gap line of each topic that
   * is late comes before.
   */
  captureStopped(time: string): void {
    for (const exchange of this.exchanges.values()) exchange.cutOff(time);
    this.exchanges.clear();
    this.waiting.clear();
  }

  /**
   * Takes the text of a frame that the page received at `time` on the
   * WebSocket with the browser's ID `socket`. Ignores a frame that is not a
   * JSON array.
   */
  receive(time: string, socket: string, frame: string): void {
    const document = this.socketDocument(socket);
    for (const value of JsonObject.parseArray(frame) ?? []) {
      const message = JsonObject.from(value);
      const reply = message?.object("reply");
      if (message?.string("type") === "reply" && reply?.string("type") === "subscribe") {
        for (const catchup of reply.array("catchups") ?? []) this.receiveMessage(time, document, JsonObject.from(catchup));
      } else {
        this.receiveMessage(time, document, message);
      }
    }
  }

  /**
   * The number of the document that opened the WebSocket. The tap gives no
   * frame of a WebSocket before it opens, and a document opens a WebSocket
   * only after it replaced the old document. Thus the topics take the
   * document at the first frame of the WebSocket. A WebSocket of the old
   * document whose first frame comes only after the new document counts as
   * a WebSocket of the new document.
   */
  private socketDocument(socket: string): number {
    const known = this.sockets.get(socket);
    if (known !== undefined) return known;
    this.sockets.set(socket, this.current);
    return this.current;
  }

  /**
   * A stream item that the reader can read came on the topic, on a
   * WebSocket of the document `document`. The wait of the topic ends,
   * unless it waits for a later document. Then the topic still waits for
   * the new page, but it gets no gap line, because its topic came.
   */
  private itemCame(topic: string, document: number): void {
    const wait = this.waiting.get(topic);
    if (wait === undefined) return;
    if (wait.document === undefined || document >= wait.document) this.waiting.delete(topic);
    else this.waiting.set(topic, { ...wait, handoff: undefined });
  }

  private receiveMessage(time: string, document: number, message: JsonObject | undefined): void {
    const topic = message?.string("topic_id");
    const exchange = topic === undefined ? undefined : this.exchanges.get(topic);
    const item = message?.object("payload")?.object("payload");
    if (message?.string("type") !== "message" || topic === undefined || exchange === undefined || item === undefined) return;
    switch (item.string("type")) {
      case "stream-item": {
        const id = item.string("stream_item_id");
        const text = item.string("encoded_item");
        // A stream item with no ID or no text does not stop the limit.
        if (id === undefined || text === undefined) return;
        this.itemCame(topic, document);
        exchange.streamItem(time, id, text);
        if (exchange.interrupted) this.forget(topic);
        return;
      }
      case "done":
        this.forget(topic);
        exchange.topicDone(time);
        return;
    }
  }

  /**
   * The exchange reads no more of its answer, because an event over the limit
   * of the app stopped its parser (ticket ER28). The topic ends: the topics
   * forget it and its wait, as at the stream item that interrupts the answer.
   * A topic of another exchange stays.
   */
  release(topic: string, exchange: ConversationExchange): void {
    if (this.exchanges.get(topic) === exchange) this.forget(topic);
  }

  /** The topic ended: the topics forget it and its exchange. */
  private forget(topic: string): void {
    this.waiting.delete(topic);
    this.exchanges.delete(topic);
  }
}

/**
 * A request of the AI product that the reader reads. A resume asks for the
 * rest of an answer whose stream broke (ticket T34). An unknown request is
 * another POST to the origin of the AI product: the reader names it only to
 * find an answer at an unknown address (plan, rule 13).
 */
type RequestKind = "conversation" | "resume" | "stop" | "account" | "upload" | "unknown";

/** A response event of the network tap. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/** A request that the reader reads, from the request to its end. */
interface OpenRequest {
  /** The method, the origin and the path. The error line of the request has it. */
  readonly endpoint: string;
  /** The exchange that reads the rest of the request, if any. */
  readonly exchange: Exchange | undefined;
  /** False for an unknown request, which never gives an error line. */
  readonly errorLine: boolean;
  /** The user at the request event: the error line names it (ticket ER07). */
  readonly actor: Actor;
}

/**
 * Changes the network events of ChatGPT's Chat mode into prompt,
 * attachment, response, tool-call, tool-response, thinking, file-upload, gap
 * and error lines. It reads these requests of the AI product, each with only
 * the bodies that it needs: the conversation request, the resume request
 * that continues an answer stream that broke (see `AnswerResumes`, ticket
 * T34), the stop request, the account request, and the upload requests (see
 * `ChatGptUploads`). It also
 * reads the PUT of an upload to the upload address that the AI product
 * gives, with no body, and the frames of the WebSockets to the host of the
 * AI product and its subdomains, for the answers after a hand-off. Each line
 * names the email of the account, or "unknown" until the account request
 * gives it. A late response of an earlier account request does not undo a
 * sign-out or a change of account (ticket ER06, see `AccountOrder`). A line
 * names the user that the reader knew when its work started (ticket ER07,
 * see `LineWriter`). When the account changes, the reader tells the shell,
 * so that a request for a subagent that waits does not go with the sign-in
 * of the new account (see `ProductRequests.accountChanged()`). While an
 * account request is open, the shell sends no request for a subagent (see
 * `AccountExchange`). A
 * failed request gives an error line (see `RequestFailure`),
 * unless the failure loses no data (see `failed()`). The reader also sends
 * its own requests for the final responses of the subagents (see
 * `SubagentResponses`).
 *
 * The reader writes a gap line for a request or an answer that it cannot
 * read (plan, rule 13). To find an answer at an address that it does not
 * know, it also names each other POST to the origin of the AI product, with
 * no body (see `UnknownRequest`). A redirect ends a request that the reader
 * reads, and is never an error. The request to the new address is a new
 * request.
 *
 * A body that the tap could not get gives a not-available gap line (plan,
 * rule 14). When the capture stops, the reader writes the lines that it
 * holds, and forgets the open requests (see `captureStopped()`). When the
 * page replaces its document, the reader waits 60 seconds again for the
 * topic of each answer after a hand-off, also of a hand-off that comes later
 * on a request of the old document. Only the new page can end that wait. If
 * it does not, the reader cuts the answer off (see `AnswerTopics`, ticket
 * ER11).
 */
export class ChatGptReader implements NetworkReader {
  /** The bodies that the reader reads of each request, apart from the upload requests. The stop request and the account request need only one body. */
  private static readonly bodies: Readonly<Record<Exclude<RequestKind, "upload">, ReadBodies>> = {
    conversation: { requestBody: true, responseBody: true },
    resume: { requestBody: true, responseBody: true },
    stop: { requestBody: true, responseBody: false },
    account: { requestBody: false, responseBody: true },
    unknown: { requestBody: false, responseBody: false },
  };

  private readonly conversationUrl: string;
  private readonly resumeUrl: string;
  private readonly stopUrl: string;
  private readonly accountUrl: string;
  /** A POST that streams, but is not a prompt. The reader does not name it as an unknown request. */
  private readonly processUploadUrl: string;
  private readonly productOrigin: string;
  private readonly productHost: string;
  private readonly lines: LineWriter;
  /** The order of the account requests. */
  private readonly accounts: AccountOrder;
  /** The requests that the app sends itself. An account request is an account check of them. */
  private readonly ownRequests: ProductRequests;
  /** The requests that the reader reads and that have not ended, by the browser's request ID. */
  private readonly requests = new Map<string, OpenRequest>();
  /** The request event with no body that waits for the next event: see `HeldRequest`. */
  private readonly held = new HeldRequest((event) => this.start(event));
  private readonly uploads: ChatGptUploads;
  private readonly subagents: SubagentResponses;
  /** The answers whose stream broke, and that wait for a resume (ticket T34). */
  private readonly resumes = new AnswerResumes();

  /**
   * `id` is the ID of the AI product on each line: `ChatGptProduct` gives it,
   * as a value. `product` is the address of the AI product. `accountPath` is
   * the path of the account request, from the declaration of the product
   * (`OwnRequests.accountCheckPath`). The reader reads
   * only requests to its origin, and the PUT of an upload to the upload
   * address that the AI product gives, for example on a storage host. Each line
   * takes its seq from `sequence`, the counter of the app, which the event
   * log also uses. The reader sends its own requests for the final responses
   * of the subagents through `requests`.
   *
   * An error in a call to the reader goes to the caller. An error that
   * occurs after the end of the reader's own request goes to `reportError`,
   * for example when `sink` cannot write the line of the result.
   *
   * `answers` keeps the latest answer of each thread for the stop requests
   * (see `LatestAnswers`). `topics` keeps the answers that continue on a
   * WebSocket topic after a hand-off (see `AnswerTopics`). A test can give
   * its own, to read their sizes (ticket ER17).
   */
  constructor(
    id: Product,
    product: URL,
    accountPath: string,
    sink: RecordSink,
    sequence: SeqCounter,
    requests: ProductRequests,
    reportError: (error: unknown) => void,
    private readonly answers = new LatestAnswers(),
    private readonly topics = new AnswerTopics(),
  ) {
    this.conversationUrl = new URL("/backend-api/f/conversation", product.origin).href;
    this.resumeUrl = new URL("/backend-api/f/conversation/resume", product.origin).href;
    this.stopUrl = new URL("/backend-api/stop_conversation", product.origin).href;
    this.accountUrl = new URL(accountPath, product.origin).href;
    this.processUploadUrl = new URL("/backend-api/files/process_upload_stream", product.origin).href;
    this.productOrigin = product.origin;
    this.productHost = product.hostname;
    this.lines = new LineWriter(sink, sequence, id);
    this.accounts = new AccountOrder(this.lines, () => requests.accountChanged());
    this.ownRequests = requests;
    this.uploads = new ChatGptUploads(product, this.lines);
    this.subagents = new SubagentResponses(product, requests, this.lines, reportError);
  }

  reads(method: string, url: string): ReadBodies | undefined {
    const kind = this.requestKind(method, url);
    if (kind === "upload") return this.uploads.reads(method, url);
    return kind === undefined ? undefined : ChatGptReader.bodies[kind];
  }

  /** True for a ws or wss address on the host of the AI product or on one of its subdomains, for example ws.chatgpt.com. */
  readsSocket(url: string): boolean {
    const address = URL.canParse(url) ? new URL(url) : undefined;
    const host = address?.protocol === "ws:" || address?.protocol === "wss:" ? address.hostname : undefined;
    return host !== undefined && (host === this.productHost || host.endsWith(`.${this.productHost}`));
  }

  receive(event: NetworkEvent): void {
    const lostBody = this.held.release(event);
    // The reader checks the time limits of the hand-off topics and of the resumes at each event, so the capture needs no timer.
    this.topics.checkLimit(event.time);
    this.resumes.checkLimit(event.time);
    if (lostBody !== undefined) {
      this.start(lostBody.request, lostBody.lost);
      return;
    }
    if (event.kind === "request") {
      this.request(event);
      return;
    }
    if (event.kind === "frame") {
      this.topics.receive(event.time, event.requestId, event.data);
      return;
    }
    if (event.kind === "document-replaced") {
      this.topics.documentReplaced(event.time);
      return;
    }
    const request = this.requests.get(event.requestId);
    if (request === undefined) return;
    switch (event.kind) {
      case "response":
        this.response(request, event);
        return;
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
      case "lost":
        // A lost request body comes only right after its request event (see `HeldRequest`), so the reader ignores it here.
        if (event.body === "response") request.exchange?.responseLost(event.time, event.cause);
        return;
    }
  }

  /**
   * The capture stopped at `time` (plan, rule 14). No more events come for
   * the open requests. After a detach or a failed `Network.enable`, frames
   * can come again on a WebSocket that the page kept open: the reader
   * ignores the later messages of the topics that it forgets here, and reads
   * the topic of each new hand-off. The reader first starts the request that
   * waits for the next event, and writes the gap line of each hand-off topic
   * that is late. Then it tells the shell, so that no own request that waits
   * goes (see `ProductRequests.captureStopped()`). It does this before the
   * account checks end, because the end of a check lets the requests that
   * wait go. Then it cuts off each open answer, and writes the lines
   * that it holds (see `ConversationExchange.captureStopped()` and
   * `ChatGptUploads.captureStopped()`). It forgets the open requests, the
   * topics and the uploads. A cut-off answer is no longer the latest answer
   * of its thread for a stop. The latest answers keep only the answers that
   * ended with no completion before the stop, for a later stop (see
   * `LatestAnswers`, ticket ER17). Then, for each cause other than a quit,
   * it writes a capture-stopped gap line with this time, with no thread.
   * The reader keeps the user, and reads new requests as usual.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    this.held.release();
    this.topics.checkLimit(time);
    this.ownRequests.captureStopped();
    for (const { exchange } of this.requests.values()) exchange?.captureStopped(time);
    this.requests.clear();
    this.topics.captureStopped(time);
    this.resumes.captureStopped();
    this.uploads.captureStopped();
    const stop = StopGap.of(cause);
    if (stop !== undefined) this.lines.write(stop.line(this.lines.stamp(time)));
  }

  /**
   * The browser sent a request. When the event has no body, but the reader
   * reads the request body, the request waits for the next event (see
   * `HeldRequest`). Another request starts at once. A conversation request
   * whose body is not lost, but missing, gives the gap line of a request
   * with no body, at the time of the request.
   */
  private request(event: RequestSent): void {
    this.held.request(event, this.reads(event.method, event.url)?.requestBody === true);
  }

  /**
   * Starts a request that the reader names. The tap gives no other request.
   * When the tap could not get the request body, `lost` is the lost event
   * (see `bodyLost()`).
   */
  private start(event: RequestSent, lost?: BodyLost): void {
    const kind = this.requestKind(event.method, event.url);
    if (kind === undefined) return;
    const endpoint = `${event.method} ${event.url}`;
    const actor = this.lines.actor();
    const exchange = lost === undefined ? this.exchangeOf(kind, event, endpoint) : this.bodyLost(kind, event, endpoint, lost);
    this.requests.set(event.requestId, { endpoint, exchange, errorLine: kind !== "unknown", actor });
  }

  /**
   * The tap could not get the request body of the request `event`. The
   * request gives a not-available gap line with the time of `lost`, the
   * message of its cause (ticket ER22), its endpoint and the links that the
   * reader knows. The gap line takes the place of the lines that need the
   * body: for a conversation request, the prompt line and the response line.
   * The reader reads no more of the request, but a failure of the request
   * gives its error line. A resume is not such a request: a try that fails
   * gives no line, so its gap line waits for its response (see
   * `ResumeExchange`, ticket T34).
   */
  private bodyLost(kind: RequestKind, event: RequestSent, endpoint: string, lost: BodyLost): Exchange {
    if (kind === "resume") return new ResumeExchange(ResumeRequest.lostBody(lost.cause), endpoint, this.lines, this.resumes);
    const links = kind === "upload" ? this.uploads.requestLost(event) : {};
    this.lines.write(RequestGap.lostRequest(lost.cause).line(this.lines.stamp(lost.time), endpoint, links));
    return new LinkedRequest(links);
  }

  /**
   * The response of a request started. A redirect ends the request: the end
   * of the request comes next, and the reader ignores it. An HTTP error ends
   * the request when its status comes, and the reader does not read the body
   * of the error. Another response goes to the exchange.
   */
  private response(request: OpenRequest, { requestId, time, status, contentType }: ResponseStarted): void {
    const head = new ResponseHead(status, contentType);
    if (head.isRedirect) {
      this.requests.delete(requestId);
      request.exchange?.redirected(time);
      return;
    }
    const failure = RequestFailure.ofStatus(status);
    if (failure === undefined) request.exchange?.response(time, head);
    else this.failed(requestId, request, time, failure);
  }

  /**
   * The request ended at `time` with no complete response. The exchange ends
   * first, so that the lines that it writes then come before the error line.
   * Then the reader writes the error line of the failure, which names the
   * user at the request event (ticket ER07). It writes nothing
   * when the page aborted the request (`failure` is undefined), when the
   * request gives no error line, or when the failure loses no data (see
   * `Exchange.failureLosesNoData`). The reader reads that property before the
   * exchange ends.
   *
   * A failed connection of an answer stream can make the answer wait for a
   * resume (see `BreakingExchange.broke()`, ticket T34). Then the answer
   * holds the error line, and writes it if no resume continues the answer.
   * The error line takes its seq when it is written.
   */
  private failed(requestId: string, request: OpenRequest, time: string, failure: RequestFailure | undefined): void {
    this.requests.delete(requestId);
    const { exchange } = request;
    const writeError = () => {
      if (failure !== undefined) this.lines.write(failure.line(this.lines.stamp(time, request.actor), request.endpoint, exchange ?? {}));
    };
    const breaking = exchange instanceof ConversationExchange || exchange instanceof ResumeExchange;
    if (failure !== undefined && breaking && exchange.broke(time, writeError)) return;
    const losesNoData = exchange?.failureLosesNoData === true;
    exchange?.failed(time);
    if (request.errorLine && !losesNoData) writeError();
  }

  /**
   * Takes the request event of a request of this kind. Gives the exchange
   * that reads the rest of the request, if any.
   */
  private exchangeOf(kind: RequestKind, event: RequestSent, endpoint: string): Exchange | undefined {
    switch (kind) {
      case "conversation":
        return this.conversation(event, endpoint);
      case "resume":
        return new ResumeExchange(ResumeRequest.read(event), endpoint, this.lines, this.resumes);
      case "account":
        return new AccountExchange(endpoint, this.lines, this.accounts.request(), this.ownRequests.startAccountCheck());
      case "stop":
        return this.stop(event);
      case "upload":
        return this.uploads.start(event);
      case "unknown":
        return new UnknownRequest(endpoint, this.lines);
    }
  }

  /**
   * `POST /backend-api/f/conversation`: the prompt and its answer (see
   * `ConversationExchange`). A request that the reader cannot read gives an
   * unreadable-request gap line at once, in the thread of its
   * `conversation_id`, if the body has one. Then the reader reads no more of
   * the request, but a failure of the request gives its error line in the
   * same thread.
   */
  private conversation(event: RequestSent, endpoint: string): Exchange {
    const request = ConversationRequest.read(event);
    if (request instanceof ConversationRequest) return new ConversationExchange(request, event.time, this.lines, this.topics, this.answers, this.subagents, this.resumes);
    const { gap, threadId } = request;
    this.lines.write(gap.line(this.lines.stamp(event.time), endpoint, { threadId }));
    return new LinkedRequest({ threadId });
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
    if (method === "POST" && url === this.resumeUrl) return "resume";
    if (method === "POST" && url === this.stopUrl) return "stop";
    if (method === "GET" && url === this.accountUrl) return "account";
    if (this.uploads.reads(method, url) !== undefined) return "upload";
    if (method === "POST" && url.startsWith(`${this.productOrigin}/`) && url !== this.processUploadUrl) return "unknown";
    return undefined;
  }
}
