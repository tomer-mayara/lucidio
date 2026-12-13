import type { Product, RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import { type Exchange, ResponseHead, UnknownRequest } from "../exchange.ts";
import { StopGap } from "../gap-line.ts";
import { JsonObject } from "../json-object.ts";
import { LineWriter } from "../line-writer.ts";
import type { CaptureStop, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../network-event.ts";
import { RequestFailure } from "../request-failure.ts";
import { ClaudePromptRequest } from "./claude-prompt-request.ts";

/** The event of the HTTP status of a response. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/**
 * A request that the reader reads: an action on a conversation, a change of
 * the model, the account request, the sign-out, or a POST that it does not
 * know.
 */
type RequestKind = "action" | "model" | "account" | "signOut" | "unknown";

/**
 * A response that tells who is signed in to Claude (ticket T16): the
 * response of the account request or of the sign-out. At the end of the
 * response, the reader reads its JSON body, and sets the user of the next
 * lines. It keeps only the email of the account. The response of the
 * account request also has the name of the account and other data of the
 * person: the reader writes none of them to a line. A body that is not JSON,
 * or that has another form, does not change the user. A redirect and an
 * HTTP error end the request before its body (see `ClaudeReader`), so they
 * do not change the user.
 */
class UserResponse implements Exchange {
  private body = "";

  private constructor(
    /** The email in the body: an empty email when no account is signed in. Undefined when the body does not change the user. */
    private readonly email: (body: JsonObject) => string | undefined,
    private readonly lines: LineWriter,
  ) {}

  /**
   * The response of the account request (README of the fixtures of Claude,
   * app-start.response.json and bootstrap-signed-out.response.json).
   * `account.email_address` is the email of the account. `account: null`
   * means that no account is signed in, for example after a sign-out. An
   * account with no email gives the user "unknown": the reader does not know
   * who is signed in.
   */
  static account(lines: LineWriter): UserResponse {
    return new UserResponse((body) => {
      const account = body.field("account");
      if (account === null) return "";
      const object = JsonObject.from(account);
      return object === undefined ? undefined : (object.text("email_address") ?? "");
    }, lines);
  }

  /** The response of the sign-out (logout.response.json): `{"success": true}` ends the sign-in. */
  static signOut(lines: LineWriter): UserResponse {
    return new UserResponse((body) => (body.field("success") === true ? "" : undefined), lines);
  }

  response(): void {}

  data(_time: string, text: string): void {
    this.body += text;
  }

  finished(): void {
    const body = JsonObject.parse(this.body);
    const email = body === undefined ? undefined : this.email(body);
    if (email !== undefined) this.lines.setUser(email);
  }

  failed(): void {}

  redirected(): void {}

  responseLost(): void {}

  captureStopped(): void {}
}

/**
 * The reader of Claude (plan of more AI products, tickets T07, T14 and T16).
 * The README of the fixtures of Claude gives the paths and the field numbers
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
 * - `GET /edge-api/bootstrap/<organization ID>/app_start` and
 *   `GET /edge-api/bootstrap`: the account. The reader reads the email of the
 *   account from the JSON response body (see `UserResponse`).
 * - `POST /api/auth/logout`: the sign-out. The reader reads the JSON response
 *   body.
 * - Each other POST to the origin of Claude, with no body. To find an answer
 *   at an address that it does not know, a streamed answer to such a request
 *   gives an unknown-request gap line (see `UnknownRequest`, and rule 13 of
 *   the browser capture plan). Until ticket T15, the answer stream of Claude
 *   is such a request.
 *
 * Each line names the email of the account, or "unknown" until the first
 * response of the account request. After a sign-out, the lines name
 * "unknown" again, until the next response of the account request.
 *
 * The prompt line has the model of its request. A prompt with no model in
 * its request gets the last model that the page named before it: in an
 * earlier prompt, or in a change of the model (the owner's decision 4 in the
 * plan). When the page named no model yet, the line has no model.
 *
 * The reader reads no WebSocket. When the capture stops, it forgets the open
 * requests, and keeps the user and the last model (see `captureStopped()`).
 */
export class ClaudeReader implements NetworkReader {
  /** The start of the paths of the RPC service of the chat (fact F2). */
  static readonly conversationService = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService";
  /** The bodies that the reader reads of each request. */
  private static readonly bodies: Readonly<Record<RequestKind, ReadBodies>> = {
    action: { requestBody: true, responseBody: false, bytes: true },
    model: { requestBody: true, responseBody: false },
    account: { requestBody: false, responseBody: true },
    signOut: { requestBody: false, responseBody: true },
    unknown: { requestBody: false, responseBody: false },
  };
  /** The path of a change of the model, with the organization ID in it. */
  private static readonly modelPath = /^\/api\/organizations\/[^/]+\/model_selector_state\/chat$/;
  /** The paths of the account request: with the organization ID in it, or with no organization when no account is signed in. */
  private static readonly accountPath = /^\/edge-api\/bootstrap(?:\/[^/]+\/app_start)?$/;
  /** The path of the sign-out. */
  private static readonly signOutPath = "/api/auth/logout";

  private readonly origin: string;
  private readonly lines: LineWriter;
  /** The requests that the reader reads after their request event and that have not ended, by the browser's request ID. */
  private readonly requests = new Map<string, Exchange>();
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

  /**
   * The reader names a response body only of the account request and of the
   * sign-out, as text. It names no WebSocket. Thus it ignores the bytes, the
   * lost bodies and the frames. A lost body does not change the user.
   */
  receive(event: NetworkEvent): void {
    switch (event.kind) {
      case "request":
        this.request(event);
        return;
      case "response":
        this.response(event);
        return;
      case "data":
        this.requests.get(event.requestId)?.data(event.time, event.data);
        return;
      case "finished":
        this.end(event.requestId)?.finished(event.time);
        return;
      case "failed":
        this.end(event.requestId)?.failed(event.time);
        return;
      default:
        return;
    }
  }

  /**
   * The capture stopped at `time` (rule 14 of the browser capture plan). An
   * open request holds no line, so the reader only forgets the open
   * requests: an account response that is not complete does not change the
   * user. The reader keeps the user, and the last model, as the page keeps
   * them after a detach. Then, for each cause other than a quit, it writes a
   * capture-stopped gap line with this time. It reads new requests as usual.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    this.requests.clear();
    const stop = StopGap.of(cause);
    if (stop !== undefined) this.lines.write(stop.line(this.lines.stamp(time)));
  }

  /**
   * The response of a request started. A redirect and an HTTP error end the
   * request at once, as `Exchange` says: the request gets no more events, and
   * the reader ignores the end of the request that comes next. Until ticket
   * T18, an HTTP error gives no error line. Another response goes to the
   * request, and its data and its end come next.
   */
  private response({ requestId, time, status, contentType }: ResponseStarted): void {
    const head = new ResponseHead(status, contentType);
    if (head.isRedirect) this.end(requestId)?.redirected(time);
    else if (RequestFailure.ofStatus(status) !== undefined) this.end(requestId)?.failed(time);
    else this.requests.get(requestId)?.response(time, head);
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
      case "account":
        this.requests.set(event.requestId, UserResponse.account(this.lines));
        return;
      case "signOut":
        this.requests.set(event.requestId, UserResponse.signOut(this.lines));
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

  /** The open request with this ID, which ends now: the reader forgets it. */
  private end(requestId: string): Exchange | undefined {
    const request = this.requests.get(requestId);
    this.requests.delete(requestId);
    return request;
  }

  private requestKind(method: string, url: string): RequestKind | undefined {
    if (!url.startsWith(`${this.origin}/`)) return undefined;
    const path = url.slice(this.origin.length);
    if (method === "POST" && path === `${ClaudeReader.conversationService}/PerformAction`) return "action";
    if (method === "PATCH" && ClaudeReader.modelPath.test(path)) return "model";
    if (method === "GET" && ClaudeReader.accountPath.test(path)) return "account";
    if (method === "POST" && path === ClaudeReader.signOutPath) return "signOut";
    return method === "POST" ? "unknown" : undefined;
  }
}
