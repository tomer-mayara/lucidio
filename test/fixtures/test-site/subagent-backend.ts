import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ChatGptFixtures } from "../chatgpt/chatgpt-fixtures.ts";
import type { SubagentMarkerKind } from "../chatgpt/chatgpt-subagent-markers.ts";
import type { PageSession } from "./page-session.ts";

/** A subagent that the AI product starts in an answer, and the final response that the subagent gives. */
export interface Subagent {
  /** The name of the subagent, for example "/root/story_review". */
  readonly path: string;
  readonly finalResponse: string;
}

/** A request for the work of a subagent that the backend received: the values of its query. The record keeps no header. */
export interface SubagentRequest {
  readonly conversationId: string | null;
  readonly threadId: string | null;
  readonly limit: string | null;
  /** True when the request had the access token of the page. */
  readonly signedIn: boolean;
}

/** A subagent that started in a turn of a conversation, with the IDs that the AI product gave it. */
export class StartedSubagent implements Subagent {
  /** The thread of the subagent: the `agentThreadId` of its markers, and the `threadId` of the request for its work. */
  readonly threadId = randomUUID();
  readonly path: string;
  readonly finalResponse: string;
  /** The turn of the subagent: the `id` of the turn in the response, and the end of the `id` of the end marker. */
  private readonly turnId = randomUUID();
  /** The ID of the call that started the subagent: the `id` of the start marker. */
  private readonly callId = `call_${randomUUID().replaceAll("-", "")}`;
  /** When the subagent started, in seconds since 1970. */
  private readonly startedAt = Math.floor(Date.now() / 1000);

  constructor(
    /** The conversation of the turn that started the subagent. */
    readonly conversationId: string,
    /** The turn of the conversation. Each subagent of the turn has it as its `rootTurnId`. */
    private readonly rootTurnId: string,
    subagent: Subagent,
  ) {
    this.path = subagent.path;
    this.finalResponse = subagent.finalResponse;
  }

  /**
   * The `id` of a marker of the subagent, as in
   * conversation-subagent.response.sse: the ID of the call for the start
   * marker, and `subagent-completed-` and the ID of the turn for the end
   * marker.
   */
  markerId(kind: SubagentMarkerKind): string {
    return kind === "started" ? this.callId : `subagent-completed-${this.turnId}`;
  }

  /**
   * The body of the response to the request for the work of the subagent, in
   * the form of subagent-thread-turns.response.json: one complete turn, with
   * one item, the final response.
   */
  turns(): string {
    const moderation = { moderated: true, display: { version: 1, mode: "show", trustedContacts: "check" } };
    const item = { moderation, id: `msg_${this.turnId.replaceAll("-", "")}`, phase: "final_answer", text: this.finalResponse, type: "agentMessage" };
    const turn = {
      completedAt: this.startedAt + 1,
      durationMs: 1000,
      error: null,
      id: this.turnId,
      items: [item],
      itemsView: "summary",
      rootTurnId: this.rootTurnId,
      startedAt: this.startedAt,
      status: "completed",
    };
    return ChatGptFixtures.changed("subagent-thread-turns.response.json", { data: [turn] });
  }
}

/**
 * The subagents of the test AI product. A test gives the subagents of the next
 * answer: see `addToNextAnswer()`. The chat backend starts them in the turn of
 * that answer, and sends the start marker and the end marker of each one in
 * the answer stream. Thus each subagent ends in the answer that starts it.
 *
 * The backend answers the request for the work of a subagent,
 * `GET /backend-api/flora/subagent/thread/turns?conversationId=…&threadId=…&limit=1`,
 * as ChatGPT did on 4 December 2026:
 *
 * - HTTP 401 when the request does not have the access token of the page in
 *   its `authorization` header: see `PageSession`. After `refuseEach()`,
 *   HTTP 401 for each request.
 * - HTTP 404 when the `threadId` is not the thread of a subagent, or the
 *   `conversationId` is not the conversation of that subagent.
 * - Else the turn of the subagent: see `StartedSubagent.turns()`.
 *
 * No sample shows the body of an HTTP error, so the backend sends a short
 * JSON body. The backend keeps each request, with or without the sign-in.
 */
export class SubagentBackend {
  static readonly path = "/backend-api/flora/subagent/thread/turns";
  /** The HTTP status of a refused request: 401, as ChatGPT gives without the sign-in of the page. */
  static readonly refusedStatus = 401;

  /** The subagents that the AI product started, in their order. */
  readonly started: StartedSubagent[] = [];
  /** The requests for the work of a subagent, in their order. */
  readonly requests: SubagentRequest[] = [];
  /** The subagents that the next answer starts. */
  private readonly next: Subagent[] = [];
  private refusing = false;

  constructor(private readonly session: PageSession) {}

  /** In the next answer, the AI product starts this subagent, and the subagent ends with its final response. */
  addToNextAnswer(subagent: Subagent): void {
    this.next.push(subagent);
  }

  /** Starts the subagents of the next answer, in a new turn of this conversation. Returns them with their IDs. */
  startInTurn(conversationId: string): StartedSubagent[] {
    const rootTurnId = randomUUID();
    const started = this.next.splice(0).map((subagent) => new StartedSubagent(conversationId, rootTurnId, subagent));
    this.started.push(...started);
    return started;
  }

  /** Refuses each next request for the work of a subagent, also with the access token of the page. */
  refuseEach(): void {
    this.refusing = true;
  }

  /** Answers a request for the work of a subagent. Returns false for another request. */
  handle(request: IncomingMessage, response: ServerResponse, url: URL): boolean {
    if (request.method !== "GET" || url.pathname !== SubagentBackend.path) return false;
    const query = url.searchParams;
    const received = { conversationId: query.get("conversationId"), threadId: query.get("threadId"), limit: query.get("limit") };
    const signedIn = this.session.signsIn(request);
    this.requests.push({ ...received, signedIn });
    const subagent = this.started.find(({ threadId, conversationId }) => threadId === received.threadId && conversationId === received.conversationId);
    if (this.refusing || !signedIn) SubagentBackend.sendError(response, SubagentBackend.refusedStatus, "The sign-in is not valid.");
    else if (subagent === undefined) SubagentBackend.sendError(response, 404, "No subagent has this thread in this conversation.");
    else response.writeHead(200, { "content-type": "application/json" }).end(subagent.turns());
    return true;
  }

  private static sendError(response: ServerResponse, status: number, detail: string): void {
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ detail }));
  }
}
