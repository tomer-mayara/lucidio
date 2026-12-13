import type { Product, RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import { type Exchange, LinkedRequest, ResponseHead, UnknownRequest } from "../exchange.ts";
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

/** A request that the reader reads, from its request event to its end. */
interface OpenRequest {
  /** The exchange that reads the rest of the request. */
  readonly exchange: Exchange;
  /**
   * The method, the origin and the path of a request whose failure gives an
   * error line. Only a prompt request has it (ticket T18). Absent for each
   * other request: its failure gives no error line.
   */
  readonly errorEndpoint?: string;
}

/**
 * The values of a prompt line that the reader compares, to find a prompt
 * that the page sends again: the conversation ID, the ID of the prompt
 * message, the text, and the model of the line.
 */
interface PromptLine {
  readonly conversationId: string;
  readonly messageId: string | undefined;
  readonly text: string;
  /** The model of the request, or the last model of the page. Undefined when the line has no model. */
  readonly model: string | undefined;
}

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
 * The reader of Claude (plan of more AI products, tickets T07, T14, T16 and
 * T18).
 * The README of the fixtures of Claude gives the paths and the field numbers
 * that it reads. It reads these requests of the page, each with only the
 * body that it needs:
 *
 * - `POST …/ConversationService/PerformAction`: each change of a
 *   conversation. The reader reads the bytes of the request body (rule 14
 *   of the plan), and gives a prompt line for a prompt (see
 *   `ClaudePromptRequest`). A failed prompt request gives an error line (see
 *   `failed()`). Another action gives no line. Until ticket T19, a request
 *   that the reader cannot read also gives no line.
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
 * The page sends a prompt again, with the same IDs, after a try that failed
 * (fact F9 of the README of the fixtures). Each try gives its own error line
 * when it fails. A try gives no new prompt line only when that line would
 * say the same as the last prompt line (see `action()`). Thus the reader
 * never drops a line that says something new.
 *
 * The reader reads no WebSocket. When the capture stops, it forgets the open
 * requests, and keeps the user, the last model and the values of the last
 * prompt line (see `captureStopped()`).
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
  private readonly requests = new Map<string, OpenRequest>();
  /** The last model that the page named, or undefined when the page named no model yet. */
  private model: string | undefined;
  /** The values of the last prompt line, or undefined before the first prompt line. */
  private lastPrompt: PromptLine | undefined;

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
        this.requests.get(event.requestId)?.exchange.data(event.time, event.data);
        return;
      case "finished":
        this.end(event.requestId)?.exchange.finished(event.time);
        return;
      case "failed":
        this.failed(event.requestId, event.time, RequestFailure.ofErrorText(event.errorText));
        return;
      default:
        return;
    }
  }

  /**
   * The capture stopped at `time` (rule 14 of the browser capture plan). An
   * open request holds no line, so the reader only forgets the open
   * requests: an account response that is not complete does not change the
   * user, and a prompt request that fails later gives no error line. The
   * reader keeps the user, the last model and the values of the last prompt
   * line, as the page keeps them after a detach. Then, for each cause other than a
   * quit, it writes a capture-stopped gap line with this time. It reads new
   * requests as usual.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    this.requests.clear();
    const stop = StopGap.of(cause);
    if (stop !== undefined) this.lines.write(stop.line(this.lines.stamp(time)));
  }

  /**
   * The response of a request started. A redirect and an HTTP error end the
   * request at once, as `Exchange` says: the request gets no more events, and
   * the reader ignores the end of the request that comes next. An HTTP error
   * is a failure of the request (see `failed()`). Another response goes to
   * the request, and its data and its end come next.
   */
  private response({ requestId, time, status, contentType }: ResponseStarted): void {
    const head = new ResponseHead(status, contentType);
    const failure = RequestFailure.ofStatus(status);
    if (head.isRedirect) this.end(requestId)?.exchange.redirected(time);
    else if (failure !== undefined) this.failed(requestId, time, failure);
    else this.requests.get(requestId)?.exchange.response(time, head);
  }

  /**
   * The request ended at `time` with no complete response. The exchange ends
   * first. Then a prompt request gives the error line of `failure`, with the
   * endpoint and the conversation ID as the thread ID (ticket T18). The
   * reader writes nothing more when the page aborted the request (`failure`
   * is undefined), and for each other request.
   */
  private failed(requestId: string, time: string, failure: RequestFailure | undefined): void {
    const request = this.end(requestId);
    request?.exchange.failed(time);
    if (failure === undefined || request?.errorEndpoint === undefined) return;
    this.lines.write(failure.line(this.lines.stamp(time), request.errorEndpoint, request.exchange));
  }

  /** The browser sent a request that the reader names. The reader keeps it until its end, if it reads more of it. */
  private request(event: RequestSent): void {
    const request = this.open(event);
    if (request !== undefined) this.requests.set(event.requestId, request);
  }

  /** Reads the request event of a request that the reader names. Gives the open request that reads the rest of it, if any. */
  private open(event: RequestSent): OpenRequest | undefined {
    switch (this.requestKind(event.method, event.url)) {
      case "action":
        return this.action(event);
      case "model":
        this.modelChange(event);
        return undefined;
      case "account":
        return { exchange: UserResponse.account(this.lines) };
      case "signOut":
        return { exchange: UserResponse.signOut(this.lines) };
      case "unknown":
        return { exchange: new UnknownRequest(`${event.method} ${event.url}`, this.lines) };
      case undefined:
        return undefined;
    }
  }

  /**
   * An action of `PerformAction`. A prompt gives its prompt line at once, at
   * the time of the request, with the conversation ID as the thread ID. A
   * model in the request is from then on the last model of the page.
   *
   * The page sends a prompt again after a try that failed, with the same IDs
   * (fact F9). Such a try gives no new prompt line only when the line would
   * say the same as the last prompt line (see `isLastPrompt()`). Another
   * text or another model gives a new prompt line, so that the log and the
   * model rule see it. The reader compares the line after it sets the last
   * model from the request. It keeps the values of the last prompt line
   * only. A prompt with no ID of the prompt message always gives a prompt
   * line.
   *
   * Each try of a prompt gives an open request, so that its failure gives an
   * error line. Another action gives no line and no open request.
   */
  private action(event: RequestSent): OpenRequest | undefined {
    const prompt = ClaudePromptRequest.read(event);
    if (!(prompt instanceof ClaudePromptRequest)) return undefined;
    this.model = prompt.model ?? this.model;
    const { conversationId, messageId, text } = prompt;
    const line: PromptLine = { conversationId, messageId, text, model: this.model };
    if (!this.isLastPrompt(line)) this.writePrompt(event.time, line);
    return { exchange: new LinkedRequest({ threadId: conversationId }), errorEndpoint: `${event.method} ${event.url}` };
  }

  /** Writes the prompt line with these values, at the time of its request. They are then the values of the last prompt line. */
  private writePrompt(time: string, line: PromptLine): void {
    const { conversationId, messageId, text, model } = line;
    this.lines.write({
      ...this.lines.stamp(time),
      type: "prompt",
      threadId: conversationId,
      ...(messageId === undefined ? {} : { messageId }),
      ...(model === undefined ? {} : { model }),
      text,
    });
    this.lastPrompt = line;
  }

  /**
   * True when `line` has an ID of the prompt message, and the same four
   * values as the last prompt line: the conversation ID, the ID of the
   * prompt message, the text and the model. A line with no model and a line
   * with no model have the same model.
   */
  private isLastPrompt(line: PromptLine): boolean {
    const last = this.lastPrompt;
    if (line.messageId === undefined || last === undefined) return false;
    return last.conversationId === line.conversationId && last.messageId === line.messageId && last.text === line.text && last.model === line.model;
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
  private end(requestId: string): OpenRequest | undefined {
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
