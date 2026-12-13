import type { Product, RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import { ResponseHead, UnknownRequest } from "../exchange.ts";
import { StopGap } from "../gap-line.ts";
import { JsonObject } from "../json-object.ts";
import { LineWriter } from "../line-writer.ts";
import type { CaptureStop, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../network-event.ts";
import { ClaudePromptRequest } from "./claude-prompt-request.ts";

/** The event of the HTTP status of a response. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/** A request that the reader reads: an action on a conversation, a change of the model, or a POST that it does not know. */
type RequestKind = "action" | "model" | "unknown";

/**
 * The reader of Claude (plan of more AI products, tickets T07 and T14). The
 * README of the fixtures of Claude gives the paths and the field numbers
 * that it reads. It reads these requests of the page, each with only the
 * body that it needs:
 *
 * - `POST …/ConversationService/PerformAction`: each change of a
 *   conversation. The reader reads the bytes of the request body (rule 14
 *   of the plan), and gives a prompt line for a prompt (see
 *   `ClaudePromptRequest`). Another action gives no line. Until ticket T19,
 *   a request that the reader cannot read also gives no line.
 * - `PATCH /api/organizations/<organization ID>/model_selector_state/chat`:
 *   the person selected a model. The reader reads the model of the JSON
 *   request body.
 * - Each other POST to the origin of Claude, with no body. To find an answer
 *   at an address that it does not know, a streamed answer to such a request
 *   gives an unknown-request gap line (see `UnknownRequest`, and rule 13 of
 *   the browser capture plan). Until ticket T15, the answer stream of Claude
 *   is such a request.
 *
 * The prompt line has the model of its request. A prompt with no model in
 * its request gets the last model that the page named before it: in an
 * earlier prompt, or in a change of the model (the owner's decision 4 in the
 * plan). When the page named no model yet, the line has no model.
 *
 * The reader reads no WebSocket. When the capture stops, it forgets the open
 * requests, and keeps the last model (see `captureStopped()`).
 */
export class ClaudeReader implements NetworkReader {
  /** The start of the paths of the RPC service of the chat (fact F2). */
  static readonly conversationService = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService";
  /** The bodies that the reader reads of each request. */
  private static readonly bodies: Readonly<Record<RequestKind, ReadBodies>> = {
    action: { requestBody: true, responseBody: false, bytes: true },
    model: { requestBody: true, responseBody: false },
    unknown: { requestBody: false, responseBody: false },
  };
  /** The path of a change of the model, with the organization ID in it. */
  private static readonly modelPath = /^\/api\/organizations\/[^/]+\/model_selector_state\/chat$/;

  private readonly origin: string;
  private readonly lines: LineWriter;
  /** The unknown requests that have not ended, by the browser's request ID. */
  private readonly requests = new Map<string, UnknownRequest>();
  /** The last model that the page named, or undefined when the page named no model yet. */
  private model: string | undefined;

  /**
   * `id` is the ID of the AI product on each line: `ClaudeProduct` gives it,
   * as a value. `product` is the address of Claude. The reader reads only
   * requests to its origin. Each line takes its seq from `sequence`, the
   * counter of the app.
   */
  constructor(id: Product, product: URL, sink: RecordSink, sequence: SeqCounter) {
    this.origin = product.origin;
    this.lines = new LineWriter(sink, sequence, id);
  }

  reads(method: string, url: string): ReadBodies | undefined {
    const kind = this.requestKind(method, url);
    return kind === undefined ? undefined : ClaudeReader.bodies[kind];
  }

  readsSocket(): boolean {
    return false;
  }

  /** The reader names no response body and no WebSocket, so it ignores the data, the lost bodies and the frames. */
  receive(event: NetworkEvent): void {
    switch (event.kind) {
      case "request":
        this.request(event);
        return;
      case "response":
        this.response(event);
        return;
      case "finished":
      case "failed":
        this.requests.delete(event.requestId);
        return;
      default:
        return;
    }
  }

  /**
   * The capture stopped at `time` (rule 14 of the browser capture plan). An
   * unknown request holds no line, so the reader only forgets the open
   * requests. It keeps the last model, as the page keeps it after a detach.
   * Then, for each cause other than a quit, it writes a capture-stopped gap
   * line with this time. It reads new requests as usual.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    this.requests.clear();
    const stop = StopGap.of(cause);
    if (stop !== undefined) this.lines.write(stop.line(this.lines.stamp(time)));
  }

  /**
   * Only a response with a status from 200 to 299 can give a gap line. Thus
   * the reader gives no redirect and no HTTP error to the request (see
   * `Exchange.response()`). The end of the request comes next.
   */
  private response({ requestId, time, status, contentType }: ResponseStarted): void {
    const head = new ResponseHead(status, contentType);
    if (head.succeeded) this.requests.get(requestId)?.response(time, head);
  }

  /** The browser sent a request that the reader names. */
  private request(event: RequestSent): void {
    switch (this.requestKind(event.method, event.url)) {
      case "action":
        this.action(event);
        return;
      case "model":
        this.modelChange(event);
        return;
      case "unknown":
        this.requests.set(event.requestId, new UnknownRequest(`${event.method} ${event.url}`, this.lines));
        return;
      case undefined:
        return;
    }
  }

  /**
   * An action of `PerformAction`. A prompt gives its prompt line at once, at
   * the time of the request, with the conversation ID as the thread ID. A
   * model in the request is from then on the last model of the page.
   */
  private action(event: RequestSent): void {
    const prompt = ClaudePromptRequest.read(event);
    if (!(prompt instanceof ClaudePromptRequest)) return;
    this.model = prompt.model ?? this.model;
    const { conversationId, messageId, text } = prompt;
    const { model } = this;
    this.lines.write({
      ...this.lines.stamp(event.time),
      type: "prompt",
      threadId: conversationId,
      ...(messageId === undefined ? {} : { messageId }),
      ...(model === undefined ? {} : { model }),
      text,
    });
  }

  /**
   * The page named a model in a change of the model: `{"model": …}`. The
   * reader keeps it as the last model at the time of the request. A body
   * with no model, an empty model, or a body that is not JSON does not
   * change the last model.
   */
  private modelChange(event: RequestSent): void {
    const model = event.body === undefined ? undefined : JsonObject.parse(event.body)?.text("model");
    if (model !== undefined) this.model = model;
  }

  private requestKind(method: string, url: string): RequestKind | undefined {
    if (!url.startsWith(`${this.origin}/`)) return undefined;
    const path = url.slice(this.origin.length);
    if (method === "POST" && path === `${ClaudeReader.conversationService}/PerformAction`) return "action";
    if (method === "PATCH" && ClaudeReader.modelPath.test(path)) return "model";
    return method === "POST" ? "unknown" : undefined;
  }
}
