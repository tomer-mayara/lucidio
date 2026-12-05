import type { CaptureRecord, RecordBase } from "../../audit-log/capture-record.ts";
import { JsonObject } from "../json-object.ts";
import type { ProductRequests, ProductResponse } from "../product-request.ts";
import { RequestFailure } from "../request-failure.ts";
import type { LineWriter } from "./chatgpt-exchange.ts";
import { ChatGptMarkers } from "./chatgpt-markers.ts";

/**
 * A message of the answer stream that marks the start or the end of a
 * subagent (plan, rule 18). It is an assistant message whose `recipient`
 * ends in `ThreadItem.started` or `ThreadItem.completed`. Its
 * `metadata.codex_sub_agent_activity` has the same `kind`, the `agentPath`
 * and the `agentThreadId`. The message to a recipient that ends in
 * `ThreadItem.wait` is not a start or an end, so it is not a marker.
 */
export class SubagentMarker {
  private constructor(
    readonly kind: "started" | "completed",
    /** The name of the subagent, for example "/root/story_review". */
    readonly agentPath: string,
    /** The thread of the subagent. */
    readonly agentThreadId: string,
  ) {}

  /** The marker of the message of an event, or undefined for another message. */
  static of(fields: JsonObject): SubagentMarker | undefined {
    const activity = fields.object("metadata")?.object("codex_sub_agent_activity");
    const kind = activity?.string("kind");
    const agentPath = activity?.text("agentPath");
    const agentThreadId = activity?.text("agentThreadId");
    if (fields.object("author")?.string("role") !== "assistant" || (kind !== "started" && kind !== "completed")) return undefined;
    if (agentPath === undefined || agentThreadId === undefined || fields.string("recipient")?.endsWith(`ThreadItem.${kind}`) !== true) return undefined;
    return new SubagentMarker(kind, agentPath, agentThreadId);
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
 * page uses, at most once for each thread of a subagent. When the request
 * ends, it writes one line in the thread of the subagent, with the thread of
 * the turn as its parent. The line takes its seq then:
 *
 * - An HTTP status from 200 to 299 gives a response line with the final
 *   response (see `FinalResponse`), at the time of the end of the subagent.
 *   A body with no final response gives an unreadable-response gap line.
 * - An HTTP status from 400 to 599, or a failed connection, gives an error
 *   line (see `RequestFailure`).
 * - Another HTTP status gives an unreadable-response gap line.
 * - When the shell sent no request, a not-available gap line tells why.
 *
 * The lines other than the response line have the time when the request
 * ended. No line has the query of the request, and no gap message has a
 * value from the traffic. If the line cannot be written, for example
 * because the event log is closed, the error goes to `reportError`.
 */
export class SubagentResponses {
  private static readonly path = "/backend-api/flora/subagent/thread/turns";
  /** The message of the gap line when the app does not know the conversation of the turn, so it sends no request. */
  static readonly noThread = `The app does not know the thread of the turn, so it did not send GET ${SubagentResponses.path}.`;
  private static readonly unreadable = `The response of GET ${SubagentResponses.path} has no agentMessage in data[0].items.`;
  private static readonly notSent: Readonly<Record<NotSentReason, string>> = {
    "no-sign-in": `The app has no sign-in of the page, so it did not send GET ${SubagentResponses.path}.`,
    "not-allowed": `The app may not send GET ${SubagentResponses.path}.`,
  };

  private readonly url: string;
  /** The method, the origin and the path of the request, with no query. Its error lines and gap lines have it. */
  private readonly endpoint: string;
  /** The threads of the subagents whose final response the app requested. */
  private readonly requested = new Set<string>();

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
   * `agentThreadId`, in the conversation `conversationId`, if the app did not
   * request it before. `ended` is the time of the end of the subagent: the
   * response line has this time.
   */
  request(agentThreadId: string, conversationId: string, ended: string): void {
    if (this.requested.has(agentThreadId)) return;
    this.requested.add(agentThreadId);
    const query = new URLSearchParams({ conversationId, threadId: agentThreadId, limit: "1" });
    const thread = new SubagentThread(agentThreadId, conversationId);
    void this.requests
      .get(`${this.url}?${query.toString()}`)
      .then((result) => {
        const line = this.line(result, thread, ended);
        if (line !== undefined) this.lines.write(line);
      })
      .catch((error: unknown) => this.reportError(error));
  }

  /** The line of the result of the request, with its stamp, in the thread of the subagent. */
  private line(result: ProductResponse, thread: SubagentThread, ended: string): CaptureRecord | undefined {
    switch (result.kind) {
      case "response": {
        const response = result.status >= 200 && result.status <= 299 ? FinalResponse.from(result.body) : undefined;
        if (response !== undefined) return thread.response(this.lines.stamp(ended), response);
        const failure = RequestFailure.ofStatus(result.status);
        if (failure !== undefined) return failure.line(this.lines.stamp(result.time), this.endpoint, thread);
        return thread.gap(this.lines.stamp(result.time), "unreadable-response", SubagentResponses.unreadable, this.endpoint);
      }
      case "failed":
        // The port never gives the page's abort, net::ERR_ABORTED, which is not a failure.
        return RequestFailure.ofErrorText(result.errorText)?.line(this.lines.stamp(result.time), this.endpoint, thread);
      case "not-sent":
        return thread.gap(this.lines.stamp(result.time), "not-available", SubagentResponses.notSent[result.reason]);
    }
  }
}

/** What the subagent lines use of the answer stream. */
interface MarkedStream {
  /** The markers of the start and the end of each subagent of the stream, in their order. */
  readonly subagentMarkers: readonly SubagentMarker[];
}

/** A line that has its stamp, and waits for the thread of the turn. */
type WaitingLine = (threadId: string) => CaptureRecord;

/**
 * The lines of the subagents of one answer stream (plan, rule 18). A start
 * marker gives a tool-call line in the thread of the turn, and right after
 * it, a not-available gap line in the thread of the subagent, because
 * ChatGPT does not give the task and the steps of a subagent. An end marker
 * gives a tool-response line in the thread of the turn. Each line has the
 * time of the event that added its marker, and takes its seq then. As the
 * prompt line, the lines wait for the thread of the turn.
 *
 * When the answer ends, the app requests the final response of each subagent
 * that the stream started (see `SubagentResponses`). The request needs the
 * conversation ID of the turn. Without it, the app sends no request, and a
 * not-available gap line in the thread of the subagent tells why. The gap
 * line has the time of the end of the answer, takes its seq then, and waits
 * for the thread of the turn.
 */
export class SubagentLines {
  private static readonly tool = "subagent";
  private static readonly noTask = "ChatGPT does not give the task and the steps of a subagent to the browser.";

  /** Each marker whose lines have their stamps, with the time of the event that added it. */
  private readonly stamped: { readonly marker: SubagentMarker; readonly time: string }[] = [];
  private waiting: WaitingLine[] = [];

  constructor(
    private readonly stream: MarkedStream,
    private readonly lines: LineWriter,
    private readonly responses: SubagentResponses,
  ) {}

  /** Gives the lines of each marker that the last event added the stamps of that event, at `time`. */
  stamp(time: string): void {
    for (const marker of this.stream.subagentMarkers.slice(this.stamped.length)) {
      this.stamped.push({ marker, time });
      const subagent = { tool: SubagentLines.tool, subagent: marker.agentPath, subagentThreadId: marker.agentThreadId };
      const stamp = this.lines.stamp(time);
      if (marker.kind === "completed") {
        this.waiting.push((threadId) => ({ ...stamp, type: "tool-response", threadId, ...subagent }));
        continue;
      }
      const gap = this.lines.stamp(time);
      this.waiting.push(
        (threadId) => ({ ...stamp, type: "tool-call", threadId, ...subagent }),
        (threadId) => new SubagentThread(marker.agentThreadId, threadId).gap(gap, "not-available", SubagentLines.noTask),
      );
    }
  }

  /**
   * The answer ended at `time`. Requests the final response of each subagent
   * that the stream started, in the conversation `conversationId`: the AI
   * product's ID of the thread of the turn, if the app knows it. The
   * response line has the time of the last end marker of the subagent, or
   * `time` when no end marker came.
   */
  end(time: string, conversationId: string | undefined): void {
    const started = new Set(this.stamped.flatMap(({ marker }) => (marker.kind === "started" ? [marker.agentThreadId] : [])));
    for (const agentThreadId of started) {
      if (conversationId === undefined) {
        const stamp = this.lines.stamp(time);
        this.waiting.push((threadId) => new SubagentThread(agentThreadId, threadId).gap(stamp, "not-available", SubagentResponses.noThread));
        continue;
      }
      const ended = this.stamped.findLast(({ marker }) => marker.kind === "completed" && marker.agentThreadId === agentThreadId)?.time ?? time;
      this.responses.request(agentThreadId, conversationId, ended);
    }
  }

  /** Writes the lines that have their stamps. `threadId` is the thread of the turn. */
  write(threadId: string): void {
    for (const line of this.waiting) this.lines.write(line(threadId));
    this.waiting = [];
  }
}
