import type { Exchange, ResponseHead } from "../exchange.ts";
import { RequestGap } from "../gap-line.ts";
import { JsonObject } from "../json-object.ts";
import type { Actor, LineWriter } from "../line-writer.ts";
import type { LostCause, RequestSent } from "../network-event.ts";

/**
 * An exchange whose answer stream can break and wait for a resume (ticket
 * T34): a conversation request, or a resume that continues its answer.
 */
interface BreakingExchange extends Exchange {
  /**
   * The connection of the request failed at `time`. `error` writes the error
   * line of the failure. Gives true when the answer waits for a resume: then
   * the answer holds the error line, and the exchange gets no more events.
   * Gives false when the reader ends the exchange as usual.
   */
  broke(time: string, error: () => void): boolean;
}

/** The answer of a conversation request whose stream broke, as the resumes use it. */
export interface BrokenAnswer extends BreakingExchange {
  /** The number of the events of the answer stream that the reader got. */
  readonly events: number;
  /**
   * A resume of the request `endpoint` continues the answer stream, so the
   * break lost no part of the answer: the answer forgets the error line that
   * it holds. It drops the part of an event that the break cut, because the
   * resume sends that event again. A later gap line of the answer stream
   * names `endpoint`.
   */
  resume(endpoint: string): void;
  /** No resume continues the answer: it writes the lines of a break with no resume. */
  release(): void;
  /** The capture stopped: the answer writes the lines of a break with no resume, and the app requests no final response of a subagent. */
  releaseAtStop(): void;
  /** The capture stopped while a resume continues the answer: the answer is cut off at `time`. */
  cutOff(time: string): void;
  /** The tap could not get the response body of the resume that continues the answer, at `time`, for `cause`. */
  resumeLost(time: string, cause: LostCause): void;
}

/**
 * The answers whose stream broke, and that wait for a resume, by thread
 * (ticket T34, rule 1). A resume must get its response in 60 seconds after
 * the break. As for the topic of a hand-off, the resumes check this limit at
 * each event that the reader gets, so the capture needs no timer. A thread
 * holds one answer: a resume names only the conversation, so it can
 * continue only the last answer of its thread.
 */
export class AnswerResumes {
  /** The time in which a resume must get its response after the break, in ms. */
  private static readonly limit = 60_000;

  /** The answer that waits in each thread, and the time of its break. */
  private readonly waiting = new Map<string, { readonly answer: BrokenAnswer; readonly broke: string }>();

  /** The answer of the thread `threadId` broke at `time`, and waits for a resume. An answer that waits in the thread before it gets its lines at once. */
  hold(threadId: string, answer: BrokenAnswer, time: string): void {
    this.release(threadId);
    this.waiting.set(threadId, { answer, broke: time });
  }

  /**
   * The answer that a resume of the conversation `conversationId` at the
   * offset `offset` continues, if one waits: the conversation is its thread,
   * and the offset is the number of the events of its answer stream. The
   * answer stops its wait, and reads the response of the request `endpoint`.
   */
  join(conversationId: string | undefined, offset: number | undefined, endpoint: string): BrokenAnswer | undefined {
    const wait = conversationId === undefined ? undefined : this.waiting.get(conversationId);
    if (conversationId === undefined || wait === undefined || wait.answer.events !== offset) return undefined;
    this.waiting.delete(conversationId);
    wait.answer.resume(endpoint);
    return wait.answer;
  }

  /** The answer that waits in the thread `threadId`, if one waits, gets the lines of a break with no resume, at once. */
  release(threadId: string): void {
    const wait = this.waiting.get(threadId);
    if (wait === undefined) return;
    this.waiting.delete(threadId);
    wait.answer.release();
  }

  /** An event came at `time`. Each answer that waits for more than 60 seconds since its break gets its lines. */
  checkLimit(time: string): void {
    const now = Date.parse(time);
    for (const [threadId, { broke }] of this.waiting) {
      if (now - Date.parse(broke) > AnswerResumes.limit) this.release(threadId);
    }
  }

  /** The capture stopped: each answer that waits gets its lines at once, with no request for the final response of a subagent. */
  captureStopped(): void {
    for (const { answer } of this.waiting.values()) answer.releaseAtStop();
    this.waiting.clear();
  }
}

/**
 * The body of a request to the resume address: the conversation of the
 * answer, and the number of the events that the page got before the break
 * (see "An answer after a broken stream" in test/fixtures/chatgpt/README.md).
 * A field that is not a text, or an offset that is not a whole number, is
 * absent. When the tap could not get the body, both are absent, and the
 * request has the cause of the loss.
 */
export class ResumeRequest {
  private constructor(
    readonly conversationId: string | undefined,
    readonly offset: number | undefined,
    /** The cause, when the tap could not get the body. */
    readonly lost?: LostCause,
  ) {}

  /** The body of the request event, if the tap gave one. */
  static read(event: RequestSent): ResumeRequest {
    const body = event.body === undefined ? undefined : JsonObject.parse(event.body);
    const offset = body?.number("offset");
    return new ResumeRequest(body?.text("conversation_id"), offset !== undefined && Number.isInteger(offset) && offset >= 0 ? offset : undefined);
  }

  /** A request whose body the tap could not get, for `cause`. */
  static lostBody(cause: LostCause): ResumeRequest {
    return new ResumeRequest(undefined, undefined, cause);
  }
}

/**
 * `POST /backend-api/f/conversation/resume`: the page asks for the rest of an
 * answer whose stream broke (ticket T34). The resume address never gives an
 * unknown-request gap line.
 *
 * - A response with a status from 200 to 299 that is an event stream joins
 *   the answer that waits in the thread of its `conversation_id`, if its
 *   `offset` is the number of the events of that answer stream (rule 3).
 *   Then its events are the rest of the same answer stream (rule 1).
 * - Else the reader reads no event of the resume. A response with a status
 *   from 200 to 299 then gives one unreadable-response gap line at the time
 *   of the response, in the thread of the `conversation_id`. The answer that
 *   waits in that thread then gets the lines of a break with no resume, at
 *   once. As for a late topic, the gap line does not take the place of the
 *   response line.
 * - A try that fails, or that gets another status, gives no line (rule 2):
 *   its failure loses no data.
 * - A try whose request body the tap could not get joins no answer. A
 *   response with a status from 200 to 299 then gives one not-available gap
 *   line at the time of the response, with no thread ID, in the place of the
 *   gap line of a resume that the reader cannot join (plan, rule 14). A try
 *   that fails gives no line (rule 2).
 *
 * A resume that joins the answer ends the answer as a conversation request
 * does. Its break makes the answer wait for a resume again (rule 1). A gap
 * line of the answer from an event of the resume names the resume. The gap
 * line of a resume that joins no answer names the user at the request event
 * (ticket ER07).
 */
export class ResumeExchange implements BreakingExchange {
  private static readonly notJoined = new RequestGap("unreadable-response", "The conversation_id and the offset of the request do not name an answer stream that broke.");
  private static readonly notEventStream = new RequestGap("unreadable-response", "The response is not an event stream.");

  /** The answer that the resume continues, when it joined one. */
  private answer: BrokenAnswer | undefined;
  /** The user at the request event. */
  private readonly actor: Actor;

  constructor(
    private readonly request: ResumeRequest,
    /** The method, the origin and the path of the request. */
    private readonly endpoint: string,
    private readonly lines: LineWriter,
    private readonly resumes: AnswerResumes,
  ) {
    this.actor = lines.actor();
  }

  /** The thread of the answer that the resume continues. */
  get threadId(): string | undefined {
    return this.answer?.threadId;
  }

  /** A try that continues no answer loses no data. A resume that continues an answer loses no data when the answer does not. */
  get failureLosesNoData(): boolean {
    return this.answer?.failureLosesNoData ?? true;
  }

  response(time: string, head: ResponseHead): void {
    if (!head.succeeded) return;
    const { conversationId, offset, lost } = this.request;
    this.answer = head.isEventStream ? this.resumes.join(conversationId, offset, this.endpoint) : undefined;
    if (this.answer !== undefined) return;
    this.lines.write(this.gap(head, lost).line(this.lines.stamp(time, this.actor), this.endpoint, { threadId: conversationId }));
    if (conversationId !== undefined) this.resumes.release(conversationId);
  }

  /** The gap line of a resume that joined no answer: for its lost request body, or for its response. */
  private gap(head: ResponseHead, lost: LostCause | undefined): RequestGap {
    if (lost !== undefined) return RequestGap.lostRequest(lost);
    return head.isEventStream ? ResumeExchange.notJoined : ResumeExchange.notEventStream;
  }

  data(time: string, text: string): void {
    this.answer?.data(time, text);
  }

  finished(time: string): void {
    this.answer?.finished(time);
  }

  failed(time: string): void {
    this.answer?.failed(time);
  }

  broke(time: string, error: () => void): boolean {
    return this.answer?.broke(time, error) ?? false;
  }

  /** A redirect is a status that is not from 200 to 299, so the resume joined no answer. */
  redirected(): void {}

  responseLost(time: string, cause: LostCause): void {
    this.answer?.resumeLost(time, cause);
  }

  captureStopped(time: string): void {
    this.answer?.cutOff(time);
  }
}
