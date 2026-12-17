import type { CaptureRecord, RecordBase } from "../../audit-log/capture-record.ts";
import { JsonObject } from "../json-object.ts";
import type { ProductRequests, ProductResponse } from "../product-request.ts";
import { RequestFailure } from "../request-failure.ts";
import type { Actor, LineWriter } from "../line-writer.ts";
import { ChatGptMarkers } from "./chatgpt-markers.ts";

/** The kind of a marker: the start or the end of a subagent. */
type MarkerKind = "started" | "completed";

/** The subagent that a marker names. */
interface MarkedSubagent {
  /** The name of the subagent, for example "/root/story_review". */
  readonly agentPath: string;
  /** The thread of the subagent. */
  readonly agentThreadId: string;
}

/**
 * A message of the answer stream that marks the start or the end of a
 * subagent (plan, rule 18). It is an assistant message to a recipient that
 * ends in `SubAgentActivityThreadItem.started` or
 * `SubAgentActivityThreadItem.completed`. The recipient gives the kind of
 * the marker. The `metadata.codex_sub_agent_activity` of the message names
 * the subagent: it has the `agentPath` and the `agentThreadId` as texts,
 * and the same `kind`. If it does not, the app cannot read the marker, and
 * the marker names no subagent.
 *
 * The class has two rules for recipients:
 *
 * - A marker goes to a recipient in `markerRecipients`. Only a marker gives
 *   lines (see `SubagentLines`).
 * - A thread item goes to a recipient that ends in one of
 *   `threadItemRecipients` (see `isThreadItem()`). ChatGPT sends thread
 *   items for subagents, for example `CollabAgentToolCallThreadItem.wait`.
 *   No thread item is a tool call. Each marker is a thread item, but the
 *   other thread items are not markers, and they give no line.
 *
 * The app reads a marker only in the message that an event adds. A later
 * change of the metadata of the message does not change the marker.
 */
export class SubagentMarker {
  /** The message of the gap line of a marker that the app cannot read. It names field names only. */
  static readonly unreadable =
    "A message of the answer marks the start or the end of a subagent, but its metadata.codex_sub_agent_activity has no agentPath, no agentThreadId or another kind.";
  /** The end of the recipient of a marker, for each kind of marker. */
  private static readonly markerRecipients: readonly { readonly kind: MarkerKind; readonly end: string }[] = [
    { kind: "started", end: "SubAgentActivityThreadItem.started" },
    { kind: "completed", end: "SubAgentActivityThreadItem.completed" },
  ];
  /** The ends of the recipients of the thread items: the start of an item, its end, and the wait for a subagent. */
  private static readonly threadItemRecipients: readonly string[] = ["ThreadItem.started", "ThreadItem.completed", "ThreadItem.wait"];

  private constructor(
    readonly kind: MarkerKind,
    /** The subagent that the marker names. Undefined when the app cannot read the `codex_sub_agent_activity` of the marker. */
    readonly subagent: MarkedSubagent | undefined,
  ) {}

  /**
   * True when a message to this recipient is a thread item: the recipient
   * ends in one of `threadItemRecipients`. Such a message is not a tool
   * call. Only some thread items are markers (see `of()`).
   */
  static isThreadItem(recipient: string): boolean {
    return SubagentMarker.threadItemRecipients.some((end) => recipient.endsWith(end));
  }

  /** The marker of the message of an event, or undefined for a message that is not a marker. */
  static of(fields: JsonObject): SubagentMarker | undefined {
    const recipient = fields.string("recipient") ?? "";
    const kind = SubagentMarker.markerRecipients.find(({ end }) => recipient.endsWith(end))?.kind;
    if (kind === undefined || fields.object("author")?.string("role") !== "assistant") return undefined;
    const activity = fields.object("metadata")?.object("codex_sub_agent_activity");
    const agentPath = activity?.text("agentPath");
    const agentThreadId = activity?.text("agentThreadId");
    if (activity?.string("kind") !== kind || agentPath === undefined || agentThreadId === undefined) return new SubagentMarker(kind, undefined);
    return new SubagentMarker(kind, { agentPath, agentThreadId });
  }
}

/**
 * The final response of a subagent, from the JSON body of
 * `GET /backend-api/flora/subagent/thread/turns`: the `text` of the last item
 * of `data[0].items` with `type: "agentMessage"` and `phase: "final_answer"`.
 * If no item has that phase, it is the `text` of the last `agentMessage`, as
 * the page shows it.
 */
class FinalResponse {
  private constructor(
    /** The text, with ChatGPT's markers in a readable form. */
    readonly text: string,
    /** True when the turn of the subagent has the status `completed`. */
    readonly complete: boolean,
  ) {}

  /** The final response in the body, or undefined when the body has no `data[0]`, or no `agentMessage` with a text. */
  static from(body: string): FinalResponse | undefined {
    const turn = JsonObject.from(JsonObject.parse(body)?.array("data")?.[0]);
    const messages = (turn?.array("items") ?? []).flatMap((item) => {
      const fields = JsonObject.from(item);
      const text = fields?.string("text");
      return fields?.string("type") === "agentMessage" && text !== undefined ? [{ text, final: fields.string("phase") === "final_answer" }] : [];
    });
    const message = messages.findLast(({ final }) => final) ?? messages.at(-1);
    if (turn === undefined || message === undefined) return undefined;
    return new FinalResponse(ChatGptMarkers.readable(message.text), turn.string("status") === "completed");
  }
}

/** A reason of a gap line. */
type GapReason = Extract<CaptureRecord, { type: "gap" }>["reason"];

/** Why the app sent no request. */
type NotSentReason = Extract<ProductResponse, { kind: "not-sent" }>["reason"];

/**
 * The thread of a subagent, and the thread of the turn that started it. Each
 * line in the thread of the subagent links to the thread of the turn.
 */
class SubagentThread {
  constructor(
    /** The thread of the subagent. */
    readonly threadId: string,
    /** The thread of the turn that started the subagent. */
    readonly parentThreadId: string,
  ) {}

  /** A gap line in the thread of the subagent. `endpoint` is the request that the gap is about, if any. */
  gap(stamp: RecordBase, reason: GapReason, message: string, endpoint?: string): CaptureRecord {
    const { threadId, parentThreadId } = this;
    return { ...stamp, type: "gap", reason, message, threadId, parentThreadId, ...(endpoint === undefined ? {} : { endpoint }) };
  }

  /** The response line of the final response of the subagent. */
  response(stamp: RecordBase, { text, complete }: FinalResponse): CaptureRecord {
    return { ...stamp, type: "response", threadId: this.threadId, parentThreadId: this.parentThreadId, text, complete };
  }
}

/**
 * The app's own requests for the final responses of the subagents (plan,
 * rules 1 and 18), through the port `ProductRequests`. The app sends
 * `GET /backend-api/flora/subagent/thread/turns`, with the query that the
 * page uses. Each call of `request()` sends one request: `SubagentLines`
 * makes one call for each subagent of an answer. When the request ends, the
 * app writes one line in the thread of the subagent, with the thread of the
 * turn as its parent. The line takes its seq then:
 *
 * - An HTTP status from 200 to 299 gives a response line with the final
 *   response (see `FinalResponse`), at the time of the end of the subagent.
 *   A body with no final response gives an unreadable-response gap line.
 * - An HTTP status from 400 to 599 gives an error line (see
 *   `RequestFailure`).
 * - Another HTTP status gives an unreadable-response gap line, with a
 *   message for that status.
 * - A failed request gives a network error line, with the browser's error
 *   text. The page cannot abort the app's own request, so this is also
 *   true for the text net::ERR_ABORTED.
 * - When the shell sent no request, a not-available gap line tells why. A
 *   request that waited when the account of the page changed does not go
 *   (ticket ER07, see `ProductRequests.accountChanged()`).
 * - A request that waited when the capture of the page stopped does not go,
 *   and gives no line (owner's decision of 17 December 2026, see
 *   `ProductRequests.captureStopped()`). Only a stop for a crash, a detach
 *   or a failed enable gives the capture-stopped gap line of the stop, which
 *   tells that the work of the page after the stop is missing.
 * - At the close of the window of the page and at the quit, the stop has the
 *   cause `quit`, which gives no gap line (see `StopGap.of()`). Then a
 *   request that waited, or that the app asks for after the start of the
 *   close or the quit, does not go and gives no line, and no line tells
 *   that it is missing (ticket ER14, owner's decision 8 of 17 December
 *   2026). A request that went ends as usual, and gives its line before the
 *   end of the capture of the page (see `ProductRequests.get()`).
 * - When the account of the page changed after the prompt of the turn, the
 *   app sends no request when the answer ends, and a not-available gap line
 *   tells why: the request would go with the sign-in of another account
 *   (ticket ER07, owner's decision of 17 December 2026). The first account
 *   of the page is not a change (see `LineWriter.setUser()`). The gap line
 *   has the time of the end of the answer.
 *
 * The lines other than the response line have the time when the request
 * ended. Each line names the user of the turn that started the subagent,
 * also after a change of the account or a sign-out (ticket ER07). No line
 * has the query of the request, and no gap message has a value from the
 * traffic. If the line cannot be written, for example
 * because the event log is closed, the error goes to `reportError`.
 */
export class SubagentResponses {
  private static readonly path = "/backend-api/flora/subagent/thread/turns";
  /** The message of the gap line when the app does not know the conversation of the turn, so it sends no request. */
  static readonly noThread = `The app does not know the thread of the turn, so it did not send GET ${SubagentResponses.path}.`;
  private static readonly noFinalResponse = `The response of GET ${SubagentResponses.path} has no agentMessage in data[0].items.`;
  private static readonly otherStatus = `The response of GET ${SubagentResponses.path} has an HTTP status that is not a success or an error.`;
  private static readonly notSent: Readonly<Record<Exclude<NotSentReason, "capture-stopped">, string>> = {
    "no-sign-in": `The app has no sign-in of the page, so it did not send GET ${SubagentResponses.path}.`,
    "not-allowed": `The app may not send GET ${SubagentResponses.path}.`,
    "account-changed": "The account of the page changed before the app asked for this result.",
  };

  private readonly url: string;
  /** The method, the origin and the path of the request, with no query. Its error lines and gap lines have it. */
  private readonly endpoint: string;

  /** `product` is the address of the AI product. `reportError` gets each error that occurs after a request ends. */
  constructor(
    product: URL,
    private readonly requests: ProductRequests,
    private readonly lines: LineWriter,
    private readonly reportError: (error: unknown) => void,
  ) {
    this.url = new URL(SubagentResponses.path, product.origin).href;
    this.endpoint = `GET ${this.url}`;
  }

  /**
   * Requests the final response of the subagent with the thread
   * `agentThreadId`, in the conversation `conversationId`. `ended` is the
   * time of the end of the subagent: the response line has this time.
   * `asked` is the time of the end of the answer, when the app asks.
   * `actor` is the user of the turn: the line of the result names it. When
   * the account of the page changed after the start of the turn, the app
   * sends no request.
   */
  request(agentThreadId: string, conversationId: string, ended: string, asked: string, actor: Actor): void {
    const query = new URLSearchParams({ conversationId, threadId: agentThreadId, limit: "1" });
    const thread = new SubagentThread(agentThreadId, conversationId);
    const changed: ProductResponse = { kind: "not-sent", time: asked, reason: "account-changed" };
    const result = this.lines.isCurrent(actor) ? this.requests.get(`${this.url}?${query.toString()}`) : Promise.resolve(changed);
    void result
      .then((done) => {
        const line = this.line(done, thread, ended, actor);
        if (line !== undefined) this.lines.write(line);
      })
      .catch((error: unknown) => this.reportError(error));
  }

  /**
   * The line of the result of the request, with its stamp, in the thread of
   * the subagent. A request that the stop of the capture cancelled gives no
   * line: undefined.
   */
  private line(result: ProductResponse, thread: SubagentThread, ended: string, actor: Actor): CaptureRecord | undefined {
    switch (result.kind) {
      case "response": {
        const succeeded = result.status >= 200 && result.status <= 299;
        const response = succeeded ? FinalResponse.from(result.body) : undefined;
        if (response !== undefined) return thread.response(this.lines.stamp(ended, actor), response);
        const stamp = this.lines.stamp(result.time, actor);
        const failure = RequestFailure.ofStatus(result.status);
        if (failure !== undefined) return failure.line(stamp, this.endpoint, thread);
        return thread.gap(stamp, "unreadable-response", succeeded ? SubagentResponses.noFinalResponse : SubagentResponses.otherStatus, this.endpoint);
      }
      case "failed":
        // The page cannot abort the app's own request. Thus each failure gives an error line, also with the text net::ERR_ABORTED.
        return RequestFailure.ofFailedConnection(result.errorText).line(this.lines.stamp(result.time, actor), this.endpoint, thread);
      case "not-sent":
        if (result.reason === "capture-stopped") return undefined;
        return thread.gap(this.lines.stamp(result.time, actor), "not-available", SubagentResponses.notSent[result.reason]);
    }
  }
}

/** What the subagent lines use of the answer stream. */
interface MarkedStream {
  /** The markers of the start and the end of each subagent of the stream, in their order. These include the markers that the app cannot read. */
  readonly subagentMarkers: readonly SubagentMarker[];
}

/** A line that has its stamp, and waits for the thread of the turn. */
type WaitingLine = (threadId: string) => CaptureRecord;

/**
 * The lines of the subagents of one answer stream (plan, rule 18). A start
 * marker gives a tool-call line in the thread of the turn. Right after it,
 * the start marker gives a not-available gap line in the thread of the
 * subagent. The gap line tells that ChatGPT does not give the task and the
 * steps of a subagent. An end marker gives a tool-response line in the
 * thread of the turn. A marker that the app cannot read gives only an
 * unreadable-response gap line in the thread of the turn, with no endpoint
 * (see `SubagentMarker`). Each line has the time of the event that added its
 * marker, and takes its seq then. As the prompt line, the lines wait for the
 * thread of the turn.
 *
 * When the answer ends, the app requests the final response of each
 * subagent that a start marker or an end marker names (see
 * `SubagentResponses`). It sends one request for each subagent, in the
 * order of the first marker of the subagent. This is also true when the
 * stream names the subagent again, or when the answer ends again. A later
 * answer that names the same subagent sends its own request, because the
 * subagent can work again. The request needs the conversation ID of the
 * turn. Without it, the app sends no request, and a not-available gap line
 * in the thread of the subagent tells why. The gap line has the time of the
 * end of the answer, takes its seq then, and waits for the thread of the
 * turn. Each line names the user of the turn (ticket ER07).
 */
export class SubagentLines {
  private static readonly tool = "subagent";
  private static readonly noTask = "ChatGPT does not give the task and the steps of a subagent to the browser.";

  /** The number of markers of the stream whose lines have their stamps. */
  private stamped = 0;
  /**
   * The thread of each subagent that a marker names, in the order of the
   * first marker of the subagent. The value is the time of the last end
   * marker of the subagent, or undefined when no end marker came.
   */
  private readonly lastEnds = new Map<string, string | undefined>();
  /** True when the answer ended. Then the app requested the final responses. */
  private ended = false;
  private waiting: WaitingLine[] = [];

  constructor(
    private readonly stream: MarkedStream,
    private readonly lines: LineWriter,
    /** The user at the prompt of the turn. */
    private readonly actor: Actor,
    private readonly responses: SubagentResponses,
  ) {}

  /** Gives the lines of each marker that the last event added the stamps of that event, at `time`. */
  stamp(time: string): void {
    for (const { kind, subagent } of this.stream.subagentMarkers.slice(this.stamped)) {
      this.stamped += 1;
      const stamp = this.lines.stamp(time, this.actor);
      if (subagent === undefined) {
        this.waiting.push((threadId) => ({ ...stamp, type: "gap", reason: "unreadable-response", message: SubagentMarker.unreadable, threadId }));
        continue;
      }
      const { agentPath, agentThreadId } = subagent;
      // A subagent keeps the place of its first marker in the map.
      this.lastEnds.set(agentThreadId, kind === "completed" ? time : this.lastEnds.get(agentThreadId));
      const tool = { tool: SubagentLines.tool, subagent: agentPath, subagentThreadId: agentThreadId };
      if (kind === "completed") {
        this.waiting.push((threadId) => ({ ...stamp, type: "tool-response", threadId, ...tool }));
        continue;
      }
      const gap = this.lines.stamp(time, this.actor);
      this.waiting.push(
        (threadId) => ({ ...stamp, type: "tool-call", threadId, ...tool }),
        (threadId) => new SubagentThread(agentThreadId, threadId).gap(gap, "not-available", SubagentLines.noTask),
      );
    }
  }

  /**
   * The answer ended at `time`. Requests the final response of each subagent
   * that a marker of the stream names. `conversationId` is the AI product's
   * ID of the thread of the turn, if the app knows it. The response line has
   * the time of the last end marker of the subagent, or `time` when no end
   * marker came. A second end of the answer does nothing.
   */
  end(time: string, conversationId: string | undefined): void {
    if (this.ended) return;
    this.ended = true;
    for (const [agentThreadId, lastEnd] of this.lastEnds) {
      if (conversationId === undefined) {
        const stamp = this.lines.stamp(time, this.actor);
        this.waiting.push((threadId) => new SubagentThread(agentThreadId, threadId).gap(stamp, "not-available", SubagentResponses.noThread));
        continue;
      }
      this.responses.request(agentThreadId, conversationId, lastEnd ?? time, time, this.actor);
    }
  }

  /** Writes the lines that have their stamps. `threadId` is the thread of the turn. */
  write(threadId: string): void {
    for (const line of this.waiting) this.lines.write(line(threadId));
    this.waiting = [];
  }
}
