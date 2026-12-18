import type { RecordBase } from "../../audit-log/capture-record.ts";
import { RequestGap } from "../gap-line.ts";
import type { Actor, LineWriter } from "../line-writer.ts";
import type { AnswerEvent, ConversationFact, MessageList } from "./claude-answer-stream.ts";
import { ClaudeThinkingLines } from "./claude-thinking-lines.ts";
import { ClaudeToolLines } from "./claude-tool-lines.ts";

/**
 * How a try of a prompt ended (ticket ER10): it finished after a status from
 * 200 to 299, it failed, or its result is not known. The result is not known
 * after an abort by the page, a redirect, or a finish after another status
 * or with no status.
 */
export type TryResult = "succeeded" | "failed" | "unknown";

/**
 * One answer of Claude, from its prompt request to its end (ticket T15, and
 * "The answer of a prompt" in the plan of more AI products). The prompt
 * names its answer message in `2.2`. The events of the answer are in a
 * stream of its conversation: its message, its groups and its blocks have
 * the ID of the answer message (F22). The answer takes its text only from
 * the text blocks of the groups of the answer message, so the text of the
 * prompt in the stream is not text of the answer. A block is a text block in
 * an event when it has 2 in `1.1.5.10.1` (ticket T39): another block, for
 * example the tool block of a command with its output in `.9`, gives no text
 * of the answer.
 *
 * The text of a block is its last `1.1.5.9`, and each part `1.2.2` of the
 * block that comes after it, in order (F21). A part counts only for a block
 * that an event of the answer gave as a text block, also the same event
 * (ticket T39). The text of the answer is the text of each block that has
 * text, in the order of their first text that is not empty, with an empty
 * line between two blocks (ticket ER13). The response line has the time of
 * the first text that is not empty, and takes its seq then (rule 12). A
 * response line with no text has the time of the first event of the answer
 * message.
 *
 * Each tool block of the answer gives tool lines (ticket T20): see
 * `ClaudeToolLines`. Each thinking block with text gives a thinking line
 * (ticket T21): see `ClaudeThinkingLines`. In one event, the thinking comes
 * first, so a thinking line that the event writes takes its seq before the
 * other lines of the event. At each end of the answer, the answer writes the
 * thinking lines that wait, then the tool lines that wait, and then its
 * response line or the gap line that takes its place.
 *
 * The answer starts at its prompt request. Each line of the answer names the
 * user of its prompt line, also when the reader writes the line after a change
 * of the account or a sign-out (ticket ER07): the response line, the
 * thinking lines, the tool lines, and the gap lines that end the answer. The
 * user-stopped error line names the user at the stop request.
 *
 * The employee can stop the answer (ticket T17). No field of the stream
 * marks a stopped answer (F23), so the answer knows a stop only from the
 * stop request: see `stop()`.
 *
 * A prompt with no ID of its answer message opens an answer with no ID
 * (ticket T19). No event can name such an answer. An answer that no event
 * names gives an unreadable-response gap line at the next prompt of its
 * conversation, unless it is a stopped answer: see `endAtNextPrompt()`.
 *
 * The page can send the prompt again with the same IDs (F9). Each prompt
 * request with the ID of the answer message is a try of the answer, and the
 * tries share the answer. A failed try ends an answer that did not start
 * only when no other try is pending and none succeeded (ticket ER10): see
 * `tryEnded()`.
 */
export class ClaudeAnswer {
  /** The gap lines of an answer that the stream does not name, and of an answer with no ID (ticket T19). */
  private static readonly unnamed = new RequestGap("unreadable-response", "No event of the answer stream names the answer message of the prompt.");
  private static readonly noId = new RequestGap(
    "unreadable-response",
    "The prompt has no ID of the answer message in field 2.2, so no event of the answer stream can name the answer.",
  );

  /** The IDs of the groups of the answer message. */
  private readonly groups = new Set<string>();
  /** The IDs of the blocks of these groups. */
  private readonly blocks = new Set<string>();
  /** The IDs of the blocks that an event of the answer gave as a text block (ticket T39). */
  private readonly textBlocks = new Set<string>();
  /** The text of each block that has text, by its block ID, in the order of their first text that is not empty (ticket ER13). */
  private readonly texts = new Map<string, string>();
  /** The time of the first event of the answer message, or undefined before it. */
  private firstEvent: string | undefined;
  /** The fields of the response line, from the time of the first text. */
  private textStamp: RecordBase | undefined;
  /** The tool lines of the tool blocks of the answer (ticket T20). */
  private readonly tools: ClaudeToolLines;
  /** The thinking lines of the thinking blocks of the answer (ticket T21). */
  private readonly thinking: ClaudeThinkingLines;
  /** The count of the stop requests of the answer that did not fail. The answer is a stopped answer when the count is not 0. */
  private stops = 0;
  /** The endpoint of the last stream of the conversation that gave an event after the prompt request, or undefined when no stream gave one. */
  private streamEndpoint: string | undefined;
  /** True when a stream of the conversation failed after the prompt request. */
  private streamFailed = false;
  /** The count of the tries of the prompt that did not end. The prompt request that opens the answer is its first try (ticket ER10). */
  private pendingTries = 1;
  /** True when a try of the prompt succeeded (ticket ER10). */
  private succeededTry = false;
  /** True when a try of the prompt failed (ticket ER10). */
  private failedTry = false;

  constructor(
    /** The ID of the answer message, in `2.2` of the prompt, or undefined when the prompt has no `2.2` or an empty one (ticket T19). */
    readonly answerId: string | undefined,
    /** The conversation ID. It is the thread ID of the response line and of the user-stopped error line. */
    readonly conversationId: string,
    /** The method, the origin and the path of the prompt request: the endpoint of the user-stopped error line. */
    private readonly endpoint: string,
    private readonly lines: LineWriter,
    /** The user of the prompt line of the answer: the user at the prompt request, or the user of the last prompt line when the page sent that prompt again (ticket ER07). */
    private readonly actor: Actor,
  ) {
    this.tools = new ClaudeToolLines(conversationId, lines, this.actor);
    this.thinking = new ClaudeThinkingLines(conversationId, lines, this.actor);
  }

  /** True when an event of the answer message came. */
  get started(): boolean {
    return this.firstEvent !== undefined;
  }

  /**
   * Takes an event of the stream `streamEndpoint` of the conversation, at
   * `time`. Gives true when the event ends the answer (`1.1.3.7` = 1). An
   * event never names an answer with no ID.
   */
  take(time: string, event: AnswerEvent, streamEndpoint: string): boolean {
    this.streamEndpoint = streamEndpoint;
    if (this.answerId === undefined) return false;
    const message = event.message?.id === this.answerId ? event.message : undefined;
    let ofAnswer = message !== undefined;
    for (const group of event.groups) {
      if (group.messageId !== this.answerId) continue;
      this.groups.add(group.id);
      ofAnswer = true;
    }
    const blocks = event.blocks.filter((block) => this.groups.has(block.groupId));
    for (const block of blocks) this.blocks.add(block.id);
    const part = event.part !== undefined && this.blocks.has(event.part.blockId) ? event.part : undefined;
    if (blocks.length > 0 || part !== undefined) ofAnswer = true;
    // The thinking first: a thinking line takes its seq before the other lines of the event (ticket T21).
    this.thinking.take(time, blocks, part);
    for (const block of blocks) {
      if (block.textBlock) this.textBlocks.add(block.id);
      if (block.text !== undefined) this.setText(time, block.id, block.text);
      if (block.tool !== undefined) this.tools.take(time, block.id, block.tool);
    }
    if (part?.text !== undefined && this.textBlocks.has(part.blockId)) this.setText(time, part.blockId, (this.texts.get(part.blockId) ?? "") + part.text);
    if (ofAnswer) this.firstEvent ??= time;
    return message?.end === true;
  }

  /**
   * The answer ends: it writes the thinking lines that wait (ticket T21),
   * then the tool lines that wait (ticket T20), and then the response line,
   * with all the text so far. `complete` is true at the event that ends the
   * answer. A stopped answer is never complete. An answer with no event of
   * its answer message writes no line.
   */
  end(complete: boolean): void {
    if (this.firstEvent === undefined) return;
    this.thinking.end();
    this.tools.end();
    const stamp = this.textStamp ?? this.lines.stamp(this.firstEvent, this.actor);
    const text = [...this.texts.values()].filter((blockText) => blockText !== "").join("\n\n");
    this.lines.write({ ...stamp, type: "response", threadId: this.conversationId, text, complete: complete && this.stops === 0 });
  }

  /**
   * The employee stopped the open answer with a stop request at `time`
   * (ticket T17, and rule 12). From now on, the answer is a stopped answer:
   * the text that comes after the stop is text of the answer, and the
   * response line at the end is not complete. A stop of an answer that is
   * not a stopped answer writes the user-stopped error line, with this time,
   * the conversation ID as the thread ID, and the endpoint of the prompt
   * request. A stop of a stopped answer writes no second line.
   */
  stop(time: string): void {
    this.stops += 1;
    if (this.stops > 1) return;
    this.lines.write({ ...this.lines.stamp(time), type: "error", threadId: this.conversationId, category: "user-stopped", endpoint: this.endpoint });
  }

  /**
   * A stop request of the answer failed (ticket T17). When each stop request
   * of the answer failed, the answer is not a stopped answer: its response
   * line is complete when its end comes, and the next stop writes its own
   * user-stopped error line. The user-stopped error lines stay in the log.
   */
  stopFailed(): void {
    this.stops = Math.max(0, this.stops - 1);
  }

  /** A stream of the conversation failed after the prompt request: its error line covers the answer (ticket T19). */
  failedStream(): void {
    this.streamFailed = true;
  }

  /** The page sent the prompt again with the same ID of the answer message (fact F9): one more try is pending (ticket ER10). */
  triedAgain(): void {
    this.pendingTries += 1;
  }

  /**
   * A try of the prompt ended with `result` (ticket ER10). Gives true when
   * the answer ends with no line: no event of the answer message came, a try
   * failed, no try is pending, and no try succeeded. Thus a failed try ends
   * the answer only when no other try is pending and none succeeded. A try
   * with no known result (see `TryResult`) is not a failure: it ends the
   * answer only as the last pending try after a failed try. A try that ends
   * after the answer ended changes nothing.
   */
  tryEnded(result: TryResult): boolean {
    this.pendingTries -= 1;
    if (result === "succeeded") this.succeededTry = true;
    if (result === "failed") this.failedTry = true;
    return !this.started && this.failedTry && this.pendingTries === 0 && !this.succeededTry;
  }

  /**
   * The next prompt of the conversation came, at `time`, and the answer
   * ends with no completion. An answer that started writes its response
   * line, which is not complete. When no event named the answer, the answer
   * writes one unreadable-response gap line, with this time, the endpoint of
   * the stream and the conversation ID as the thread ID (ticket T19). It
   * writes it on two conditions: a stream of the conversation gave an event
   * after the prompt request, and no stream of the conversation failed after
   * it. The message of the gap line of an answer with no ID names field
   * `2.2`. A stopped answer writes no gap line: its user-stopped error line
   * shows why it has no response line (version 21 of the plan). When each
   * stop request of the answer failed, the answer is not a stopped answer.
   * After a failed try, the answer writes the gap line only when a try
   * succeeded: an open try or a try with no known result does not show that
   * Claude accepted the prompt (ticket ER10, the owner's decision of 17
   * December 2026).
   */
  endAtNextPrompt(time: string): void {
    if (this.started) {
      this.end(false);
      return;
    }
    if (this.failedTry && !this.succeededTry) return;
    if (this.streamEndpoint === undefined || this.streamFailed || this.stops > 0) return;
    const gap = this.answerId === undefined ? ClaudeAnswer.noId : ClaudeAnswer.unnamed;
    this.lines.write(gap.line(this.lines.stamp(time, this.actor), this.streamEndpoint, { threadId: this.conversationId }));
  }

  /**
   * The answer ends at `time` with a gap line in the place of its response
   * line (ticket T19). It writes the thinking lines that wait (ticket T21),
   * then the tool lines that wait (ticket T20), and gives the fields of the
   * gap line. When the text of the answer took a seq, the gap line takes that
   * seq, so that no seq is lost (rule 13 of the browser capture plan). Then
   * a line that waited has a higher seq than the gap line.
   */
  endWithGap(time: string): RecordBase {
    this.thinking.end();
    this.tools.end();
    return this.textStamp === undefined ? this.lines.stamp(time, this.actor) : { ...this.textStamp, time };
  }

  /**
   * An event over the limit of the app stopped the reading of a stream of
   * the conversation at `time` (ticket ER28). The answer ends with no
   * completion, as at the end of its stream (see `end()`): an answer that
   * started writes its thinking lines, its tool lines and its response line,
   * with the text so far. An answer that did not start writes no line. Gives
   * the fields of the gap line that comes after these lines: it takes the
   * next seq, and names the user of the prompt (ticket ER07).
   */
  endAtLimit(time: string): RecordBase {
    this.end(false);
    return this.lines.stamp(time, this.actor);
  }

  /**
   * The block has this text now. The first text that is not empty gives the
   * time and the seq of the response line. An empty text does not give a new
   * block its place in the order of the blocks (ticket ER13).
   */
  private setText(time: string, blockId: string, text: string): void {
    if (text === "" && !this.texts.has(blockId)) return;
    this.texts.set(blockId, text);
    if (text !== "") this.textStamp ??= this.lines.stamp(time, this.actor);
  }
}

/**
 * A stream of a conversation whose events the reader does not read: its
 * endpoint, and the gap line of a prompt whose answer can come only in it
 * (see `ClaudeConversations.lostStreamGap()`).
 */
export interface LostStream {
  readonly endpoint: string;
  readonly gap: RequestGap;
}

/**
 * How a stream leaves the readable streams of its conversation (see
 * `ClaudeConversations.streamLeft()`). The stream request tells it one time.
 */
export type StreamExit =
  /** The HTTP end, failure or abort of the request. `unread` is the stream when a loss came first. */
  | { readonly way: "closed"; readonly unread: LostStream | undefined }
  /** The frame with the flag 2 or 3 (ticket ER12): a normal end of the stream. */
  | { readonly way: "last-frame" }
  /** A loss: the reader reads no more event of the open stream (tickets ER28 and ER09). */
  | { readonly way: "lost"; readonly stream: LostStream };

/** What the reader knows of one conversation. */
interface Conversation {
  /** The last model that the page named for the conversation. */
  model: string | undefined;
  /** The open answer of the conversation. */
  answer: ClaudeAnswer | undefined;
  /** The count of the open streams of the conversation whose events the reader reads. */
  streams: number;
  /**
   * The open streams of the conversation whose events the reader does not
   * read any more (tickets ER28 and ER09, see `streamLeft()`). Each stays
   * here until its end, for the rule of a stop of the capture (ticket T19).
   */
  unreadStreams: Set<LostStream>;
  /** The endpoint of the last stream request of the conversation, or undefined before its first stream request. */
  streamEndpoint: string | undefined;
  /**
   * The stream of the conversation that was open at the last stop of the
   * capture (ticket T19), or an open stream whose events the reader does not
   * read when no readable stream of the conversation is left (tickets ER28
   * and ER09), until the next stream request of the conversation: a lost
   * stream. When both happen, the newer one is the lost stream. Else
   * undefined.
   */
  lostStream: LostStream | undefined;
  /**
   * The lost stream at a stream request of the conversation, while no stream
   * of the conversation has given its response after that request (ticket
   * ER09): the loss waits for the response of its replacement (see
   * `streamOpened()`). Else undefined.
   */
  waitingLoss: LostStream | undefined;
  /** True when the reader wrote the gap line of an event that it cannot read after the last prompt of the conversation (ticket T19). */
  unreadable: boolean;
}

/**
 * What the reader of Claude knows of each conversation, by its conversation
 * ID (ticket T15): the last model, the open answer, and the count of its open
 * streams that the reader reads. A stop finds the open answer by the ID of
 * its answer message (ticket T17). The reader keeps the last model for each
 * conversation (the owner's decision 1 after T30). An open answer ends with
 * no completion in three cases: an event of its answer message came, and
 * then its conversation has no open stream that the reader reads any more;
 * the next prompt of its conversation comes; or the capture stops. Then its response line has the text so far and is not
 * complete. An answer with no event of its answer message gives no response
 * line, and stays open when a stream ends: the page can open a new stream
 * before the answer starts. At the next prompt, such an answer can give a
 * gap line (see `ClaudeAnswer.endAtNextPrompt()`).
 *
 * The answers that the reader cannot read (ticket T19): an event that the
 * reader cannot read gives a gap line, and ends the open answer of its
 * conversation (see `unreadableEvent()`). A stream that was open when the
 * capture stopped is a lost stream: the reader cannot read the answers in
 * it (see `lostStreamGap()`). An event over the limit of the app ends the
 * open answer with its response line, and gives a gap line (ticket ER28,
 * see `tooLargeEvent()`). The reader reads no more event of its stream, so
 * the stream no longer counts as a readable stream of the conversation. A
 * stream whose response body the tap lost is the same (ticket ER09). When
 * no readable stream of the conversation is left, such a stream is a lost
 * stream, with a gap line of its own for each prompt (see `streamLeft()`).
 */
export class ClaudeConversations {
  /** The gap line of a prompt in a conversation with a lost stream (ticket T19). */
  private static readonly lostStream = new RequestGap(
    "not-available",
    "The answer stream of the conversation was open when the app stopped reading. The app cannot read this answer.",
  );
  /** The message of the gap line of a list while an answer of the conversation is open (ticket T37). */
  private static readonly listWhileAnswer = "The stream lists the messages of the conversation while an answer is open.";

  private readonly conversations = new Map<string, Conversation>();

  constructor(private readonly lines: LineWriter) {}

  /** The last model that the page named for the conversation, or undefined when it named none. */
  model(conversationId: string): string | undefined {
    return this.conversations.get(conversationId)?.model;
  }

  /** The page named this model for the conversation: in a prompt, in a change of the model, or in a conversation event. */
  setModel(conversationId: string, model: string): void {
    this.of(conversationId).model = model;
  }

  /**
   * A prompt of the conversation at `time`, with the ID of its answer
   * message, sent to `endpoint`. The open answer of the conversation ends
   * with no completion, unless it has the same ID: the page sends a prompt
   * again with the same IDs (see `ClaudeAnswer.endAtNextPrompt()`). Then the
   * prompt is one more try of the open answer (ticket ER10). Such a
   * prompt after the end of its answer opens a new answer with the same ID,
   * so that the reader records an answer that Claude sends again (version 21
   * of the plan). A prompt
   * with no ID of its answer message opens an answer with no ID, and never
   * keeps an open answer (ticket T19). Gives the open answer of the prompt.
   * In a conversation with a lost stream, the prompt opens no answer, and
   * the method gives undefined (see `lostStreamGap()`). Each line of a new
   * answer names `actor` (ticket ER07).
   */
  prompt(conversationId: string, answerId: string | undefined, endpoint: string, time: string, actor: Actor): ClaudeAnswer | undefined {
    const conversation = this.of(conversationId);
    conversation.unreadable = false;
    const { answer } = conversation;
    if (answer !== undefined && answerId !== undefined && answer.answerId === answerId) {
      answer.triedAgain();
      return answer;
    }
    answer?.endAtNextPrompt(time);
    conversation.answer = conversation.lostStream === undefined ? new ClaudeAnswer(answerId, conversationId, endpoint, this.lines, actor) : undefined;
    return conversation.answer;
  }

  /**
   * The gap line of a prompt of the conversation at `time`, when the
   * conversation has a lost stream. The page keeps a stream after a detach
   * of the debugger or a failed `Network.enable`, and the answers of the
   * conversation come in it, but the reader reads no event of a stream that
   * was open at a stop of the capture: the gap line is not-available (ticket
   * T19). The reader also reads no event of a stream after an event over the
   * limit of the app: the gap line is unreadable-response (ticket ER28). The
   * line has the time of the prompt request, the endpoint of the lost stream
   * request and the conversation ID as its thread ID. The reader writes it
   * right after the prompt line. A conversation with no lost stream gives no
   * line.
   */
  lostStreamGap(conversationId: string, time: string): void {
    const lost = this.conversations.get(conversationId)?.lostStream;
    if (lost !== undefined) this.lines.write(lost.gap.line(this.lines.stamp(time), lost.endpoint, { threadId: conversationId }));
  }

  /**
   * The employee stopped the answer with this ID of the answer message, at
   * `time` (ticket T17). When an open answer of a conversation has this ID,
   * it is a stopped answer from now on, and it writes its user-stopped error
   * line when it was not a stopped answer (see `ClaudeAnswer.stop()`). The
   * method gives it. A stop for an answer that is not open does nothing, and
   * gives undefined: for example a stop after the end of the answer.
   */
  stop(answerId: string, time: string): ClaudeAnswer | undefined {
    for (const { answer } of this.conversations.values()) {
      if (answer?.answerId !== answerId) continue;
      answer.stop(time);
      return answer;
    }
    return undefined;
  }

  /**
   * A try of the prompt of the answer ended with `result` (ticket ER10). A
   * failed try ends an answer with no event of its answer message only when
   * no other try is pending and none succeeded: then the answer gives no
   * response line (see `ClaudeAnswer.tryEnded()`). An answer that started
   * stays open: its events come in the stream, and it ends as each other
   * answer does, with its response line (ticket T15, version 18 of the
   * plan). An abort of the request by the page is not a failure.
   */
  tryEnded(answer: ClaudeAnswer, result: TryResult): void {
    const conversation = this.conversations.get(answer.conversationId);
    if (answer.tryEnded(result) && conversation?.answer === answer) conversation.answer = undefined;
  }

  /** True when the conversation has an open answer. */
  hasOpenAnswer(conversationId: string): boolean {
    return this.conversations.get(conversationId)?.answer !== undefined;
  }

  /**
   * A stream request of the conversation to `endpoint` came. The conversation
   * no longer has a lost stream, but the loss waits (ticket ER09). When a
   * stream of the conversation gives its response, the loss goes away (see
   * `streamResponded()`). When each new stream request fails, or the page
   * aborts it, before its response, and no readable stream of the
   * conversation is left, the conversation has the lost stream again, with
   * its gap line (see `streamLeft()`).
   */
  streamOpened(conversationId: string, endpoint: string): void {
    const conversation = this.of(conversationId);
    conversation.streams += 1;
    conversation.streamEndpoint = endpoint;
    conversation.waitingLoss = conversation.lostStream ?? conversation.waitingLoss;
    conversation.lostStream = undefined;
  }

  /** A stream of the conversation gave its response: a status that is not an HTTP error and not a redirect, and its headers. The loss that waited goes away (ticket ER09). */
  streamResponded(conversationId: string): void {
    this.of(conversationId).waitingLoss = undefined;
  }

  /**
   * An event of the stream `endpoint` of the conversation `conversationId`,
   * at `time`. The model of a conversation event is the model of the
   * conversation in the event. The open answer of the stream's conversation
   * takes the event, and writes its response line at its end.
   */
  streamEvent(conversationId: string, endpoint: string, time: string, event: AnswerEvent): void {
    this.namedModel(event.conversation);
    const conversation = this.of(conversationId);
    if (conversation.answer?.take(time, event, endpoint) !== true) return;
    conversation.answer.end(true);
    conversation.answer = undefined;
  }

  /**
   * An event of the stream `endpoint` of the conversation `conversationId`,
   * at `time`, that lists the messages of a conversation (ticket T37). The
   * page shows these messages again, and Claude did not send them as a new
   * answer: the list gives no line. The model in the list is the model of its
   * conversation, as in a conversation event. When the conversation of the
   * stream has an open answer, from its prompt to its end, the list is an
   * event that the reader cannot read: it gives one unreadable-response gap
   * line, and the answer ends with no response line (see
   * `unreadableEvent()`). The gap line names `actor`, the user at the stream
   * request, when the conversation has no open answer.
   */
  listEvent(conversationId: string, endpoint: string, time: string, list: MessageList, actor: Actor): void {
    this.namedModel(list.conversation);
    if (this.hasOpenAnswer(conversationId)) this.unreadableEvent(conversationId, endpoint, time, ClaudeConversations.listWhileAnswer, actor);
  }

  /**
   * An event of the stream `endpoint` of the conversation that the reader
   * cannot read, at `time`, for `cause` (ticket T19). The reader writes one
   * unreadable-response gap line, with this time, the endpoint, the
   * conversation ID as the thread ID, and the cause as its message. It takes
   * the seq of the first text of the open answer, when the text took one
   * (see `ClaudeAnswer.endWithGap()`). The open answer of the conversation
   * ends, and gives no response line: it writes the thinking lines that
   * wait (ticket T21), then the tool lines that wait (ticket T20), and then
   * the gap line. The reader writes no second such gap line for the
   * conversation before its next prompt. The gap line names the user of the
   * prompt of the open answer, or `actor`, the user at the stream request,
   * when the conversation has no open answer (ticket ER07).
   */
  unreadableEvent(conversationId: string, endpoint: string, time: string, cause: string, actor: Actor): void {
    const conversation = this.of(conversationId);
    if (conversation.unreadable) return;
    conversation.unreadable = true;
    const stamp = conversation.answer?.endWithGap(time) ?? this.lines.stamp(time, actor);
    this.lines.write(new RequestGap("unreadable-response", cause).line(stamp, endpoint, { threadId: conversationId }));
    conversation.answer = undefined;
  }

  /**
   * The lines of an event of the stream `endpoint` of the conversation
   * passed the limit of the app at `time` (ticket ER28, owner's decision of
   * 17 December 2026). The reader reads no later event of that stream. The
   * open answer of the conversation ends: an answer that started writes its
   * response line with the text so far, not complete, as at the end of its
   * stream, and an answer that did not start writes no line, as at a stop of
   * the capture (see `ClaudeAnswer.endAtLimit()`). Then the reader writes one
   * unreadable-response gap line, with this time, the endpoint, the
   * conversation ID as the thread ID, and a fixed message that names the
   * limit. The gap line names the user of the prompt of the open answer, or
   * `actor`, the user at the stream request, when the conversation has no
   * open answer. As for an event that the reader cannot read, the reader
   * writes no second such gap line for the conversation before its next
   * prompt (see `unreadableEvent()`). The page keeps the stream, and the
   * next answers can come in it: the stream request then tells that the
   * stream is lost (see `streamLeft()`).
   */
  tooLargeEvent(conversationId: string, endpoint: string, time: string, actor: Actor): void {
    const conversation = this.of(conversationId);
    if (conversation.unreadable) return;
    conversation.unreadable = true;
    const stamp = conversation.answer?.endAtLimit(time) ?? this.lines.stamp(time, actor);
    conversation.answer = undefined;
    this.lines.write(RequestGap.tooLargeEvent.line(stamp, endpoint, { threadId: conversationId }));
  }

  /** A stream request of the conversation failed. Its error line covers the open answer of the conversation (ticket T19). */
  streamFailed(conversationId: string): void {
    this.conversations.get(conversationId)?.answer?.failedStream();
  }

  /**
   * A stream of the conversation leaves its readable streams, in one of
   * four ways (see `StreamExit`). The stream request tells this one time,
   * with the first way. A later way of the same stream changes the count no
   * more: only the HTTP end of a lost stream tells that it is closed.
   *
   * - **The HTTP end, failure or abort of the request** (ticket T15). When
   *   no readable stream is left, an answer that started ends with no
   *   completion. The HTTP end of a lost stream changes nothing else.
   * - **The frame with the flag 2 or 3** (ticket ER12). The stream no longer
   *   counts for the rule of a stop of the capture (ticket T19), from that
   *   frame. The open answer stays open: the page aborts the ended stream
   *   and opens the next stream at the same time, and the answer can go on
   *   in it.
   * - **A loss**: the reader reads no more event of the open stream. An
   *   event over the limit of the app stopped it (ticket ER28), or the tap
   *   lost its response body (ticket ER09). The stream stays open until its
   *   HTTP end, for the rule of a stop of the capture (see
   *   `captureStopped()`). When no readable stream is left, an answer that
   *   started ends with no completion, as at the next prompt (see
   *   `ClaudeAnswer.endAtNextPrompt()`).
   *
   * When no readable stream of the conversation is left, the answers of the
   * conversation can come only in an open stream whose events the reader
   * does not read, or in a new stream. Then the newest open stream that the
   * reader does not read is the lost stream of the conversation, until its
   * next stream request (see `lostStreamGap()`). When no such stream is open,
   * and a loss waits because no new stream request gave its response, that
   * loss is the lost stream again (ticket ER09, see `streamOpened()`).
   */
  streamLeft(conversationId: string, exit: StreamExit): void {
    const conversation = this.of(conversationId);
    if (exit.way === "closed" && exit.unread !== undefined) {
      conversation.unreadStreams.delete(exit.unread);
      return;
    }
    conversation.streams = Math.max(0, conversation.streams - 1);
    if (exit.way === "lost") conversation.unreadStreams.add(exit.stream);
    if (conversation.streams > 0) return;
    const lost = [...conversation.unreadStreams].at(-1) ?? conversation.waitingLoss;
    conversation.waitingLoss = undefined;
    if (lost !== undefined) conversation.lostStream = lost;
    if (exit.way === "last-frame" || conversation.answer?.started !== true) return;
    conversation.answer.end(false);
    conversation.answer = undefined;
  }

  /**
   * The capture stopped. Each open answer ends with no completion: an answer
   * that started writes its response line. An answer that no event named
   * gives no gap line: the app can stop before the first event of an
   * answer. The reader forgets the open streams, so the count of the open
   * streams of each conversation is 0. After a detach or a failed
   * `Network.enable`, the page can keep its stream, but the tap and the
   * reader forget its request, and the reader reads none of its events.
   * Thus a conversation with an open stream has a lost stream from now on
   * (ticket T19, see `lostStreamGap()`), also when the reader did not read
   * the events of that stream any more (ticket ER28). After a crash, the page
   * loads again and opens a new stream before a prompt. The reader keeps the
   * last model of each conversation.
   */
  captureStopped(): void {
    for (const conversation of this.conversations.values()) {
      conversation.answer?.end(false);
      conversation.answer = undefined;
      const open = conversation.streams > 0 || conversation.unreadStreams.size > 0;
      if (open && conversation.streamEndpoint !== undefined) conversation.lostStream = { endpoint: conversation.streamEndpoint, gap: ClaudeConversations.lostStream };
      conversation.streams = 0;
      conversation.unreadStreams.clear();
      conversation.waitingLoss = undefined;
    }
  }

  /** An event named this conversation. Its model, when the event has one, is the model of that conversation. */
  private namedModel(named: ConversationFact | undefined): void {
    if (named?.model !== undefined) this.setModel(named.id, named.model);
  }

  private of(conversationId: string): Conversation {
    let conversation = this.conversations.get(conversationId);
    if (conversation === undefined) {
      conversation = {
        model: undefined,
        answer: undefined,
        streams: 0,
        unreadStreams: new Set(),
        streamEndpoint: undefined,
        lostStream: undefined,
        waitingLoss: undefined,
        unreadable: false,
      };
      this.conversations.set(conversationId, conversation);
    }
    return conversation;
  }
}
