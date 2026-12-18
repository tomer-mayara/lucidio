import type { CaptureRecord, Product, RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import { AccountOrder } from "../account-order.ts";
import { type Exchange, LinkedRequest, ResponseHead, UnknownRequest } from "../exchange.ts";
import { RequestGap, StopGap } from "../gap-line.ts";
import { HeldRequest } from "../held-request.ts";
import { type Actor, LineWriter } from "../line-writer.ts";
import type { BodyLost, CaptureStop, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../network-event.ts";
import type { MessageCompression } from "../protobuf-message.ts";
import { RequestFailure } from "../request-failure.ts";
import { type ClaudeAnswer, ClaudeConversations, type TryResult } from "./claude-conversations.ts";
import { ClaudePromptRequest, ModelChange, Stop, UnknownAction, UnreadablePrompt } from "./claude-prompt-request.ts";
import { ClaudeStreamRequest } from "./claude-stream-request.ts";
import { ClaudeUploadResponse } from "./claude-upload-response.ts";
import { ClaudeUserResponse } from "./claude-user-response.ts";

/** The event of the HTTP status of a response. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/** One file of a prompt, as `ClaudePromptRequest` gives it. */
type PromptFile = ClaudePromptRequest["files"][number];

/** One file of an attachment line: its name, and its file ID when the request has one. */
type AttachedFile = Extract<CaptureRecord, { type: "attachment" }>["files"][number];

/**
 * A request that the reader reads: an action on a conversation, the stream
 * of a conversation, the account request, the sign-out, the upload of a
 * file, or a POST that it does not know.
 */
type RequestKind = "action" | "stream" | "account" | "signOut" | "upload" | "unknown";

/** A request that the reader reads, from its request event to its end. */
interface OpenRequest {
  /** The exchange that reads the rest of the request. */
  readonly exchange: Exchange;
  /**
   * The method, the origin and the path of a request whose failure gives an
   * error line: a prompt request (ticket T18), a request of `PerformAction`
   * with an unreadable-request gap line or with a lost body (ticket T19), the
   * upload of a file (ticket T22), a change of the model in field 27 (ticket
   * T31), the stream request (ticket T15), and a stop (ticket T17). Absent
   * for each other request: its failure gives no error line.
   */
  readonly errorEndpoint?: string;
  /** The stream of a conversation, which reads the bytes of the response (ticket T15). */
  readonly stream?: ClaudeStreamRequest;
  /** The open answer of a prompt request. The request is a try of the answer, and its end can end the answer (tickets T15 and ER10). */
  readonly answer?: ClaudeAnswer;
  /** True when the response of the request has a status from 200 to 299. Only then is the end of a prompt request a try that succeeded (ticket ER10). */
  succeeded?: boolean;
  /** The open answer that a stop request stopped. A failure of the request no longer counts as a stop of the answer (ticket T17). */
  readonly stopped?: ClaudeAnswer;
  /** The user at the request event: the error line names it (ticket ER07). */
  readonly actor?: Actor;
}

/**
 * The values of a prompt line that the reader compares, to find a prompt
 * that the page sends again: the conversation ID, the ID of the prompt
 * message, the text, the model of the line, and the files of the prompt.
 */
interface PromptLine {
  readonly conversationId: string;
  readonly messageId: string | undefined;
  readonly text: string;
  /** The model of the request, or the last model of the conversation. Undefined when the line has no model. */
  readonly model: string | undefined;
  /**
   * The files of the prompt, as `ClaudePromptRequest` gives them: each file
   * of `2.4`, and then each file of `2.15` (ticket T38). The reader compares
   * only the field, the name and the file ID of each file.
   */
  readonly files: readonly PromptFile[];
  /** The user at the prompt request. The reader does not compare it. The answer of a try that gives no new prompt line names the user of the last prompt line (ticket ER07). */
  readonly actor: Actor;
}

/**
 * The reader of Claude (plan of more AI products, tickets T07, T14, T15, T16,
 * T17, T18, T19, T22, T23, T31, T32, T38 and T42).
 * The README of the fixtures of Claude gives the paths and the field numbers
 * that it reads. It reads these requests of the page, each with only the
 * body that it needs:
 *
 * - `POST …/ConversationService/PerformAction`: each change of a
 *   conversation. The reader reads the bytes of the request body (rule 14
 *   of the plan), and gives a prompt line for a prompt (see
 *   `ClaudePromptRequest`). The text of the line is the text that the
 *   person typed, and then each text that the person pasted, each after
 *   one new line (ticket T42). A prompt with files gives an attachment line
 *   right after its prompt line, and then a file-upload line for each file
 *   that the page sends inside the prompt (see `writePrompt()`). A failed prompt
 *   request gives an error line (see
 *   `failed()`). The action of field 27 is a change of the model inside a
 *   conversation: the reader reads its model, and writes no line. Its
 *   failure gives an error line. The action of field 3 is a stop: a stop of
 *   an open answer that is not a stopped answer gives a user-stopped error
 *   line, and its failure gives an error line (see `stop()`). A body that the reader cannot read gives
 *   an unreadable-request gap line, and an action that it does not know
 *   gives an unknown-request gap line (see `action()`). Another action
 *   gives no line.
 * - `POST …/ConversationService/StreamTimeline`: the stream of a
 *   conversation, with the answers (ticket T15). The reader reads the bytes
 *   of the request body and of the response. The frame of the request names
 *   the conversation (see `ClaudeStreamRequest`). The answer of a prompt
 *   gives a response line (see `ClaudeConversations`). A failed stream
 *   request gives an error line, and a frame that the reader cannot read
 *   gives an unreadable-request gap line (see `stream()`). An event of the
 *   answer stream that the reader cannot read, and an answer that no event
 *   names, give an unreadable-response gap line (ticket T19, see
 *   `ClaudeConversations`).
 * - `GET /edge-api/bootstrap/<organization ID>/app_start` and
 *   `GET /edge-api/bootstrap`: the account. The reader reads the email of the
 *   account from the JSON response body (see `ClaudeUserResponse`).
 * - `POST /api/auth/logout`: the sign-out. The reader reads the JSON response
 *   body.
 * - `POST /api/<organization ID>/upload`: the upload of a file. The reader
 *   reads only the JSON response body, never the request body with the
 *   file. The response gives a file-upload line (see
 *   `ClaudeUploadResponse`). A failed upload gives an error line, with no
 *   thread ID and no file ID (see `failed()`).
 * - Each other POST to the origin of Claude, with no body. To find an answer
 *   at an address that it does not know, a streamed answer to such a request
 *   gives an unknown-request gap line (see `UnknownRequest`, and rule 13 of
 *   the browser capture plan).
 *
 * The reader does not name `POST /v1/toolbox/shttp/mcp/<connector ID>`, a
 * request of the page to a connector of the account (ticket T32). The ID is
 * one segment of the path that is not empty, and nothing comes after it.
 * The page sends such requests at each load, and the response is an event
 * stream, but such a request is not a prompt. Thus the reader reads no body
 * of it and writes no line for it. Another POST under `/v1/toolbox/` is
 * still a POST that the reader does not know.
 *
 * Each line names the email of the account, or "unknown" until the first
 * response of the account request. After a sign-out, the lines name
 * "unknown" again, until the next response of the account request. A late
 * response of an earlier account request does not undo a sign-out or a
 * change of account. A successful sign-out always sets "unknown": an
 * account request that started before it does not change the user after
 * it, and one that starts after it does (ticket ER06, see `AccountOrder`).
 *
 * The prompt line has the model of its request. A prompt with no model in
 * its request gets the last model that the page named for its conversation
 * before it (the owner's decision 4 in the plan): in an earlier prompt, in
 * the action of field 27, or in a conversation event of a stream. The reader
 * keeps the last model for each conversation (the owner's decision 1 after
 * T30), and does not read the `PATCH` of `model_selector_state`: it has no
 * conversation ID. When the page named no model for the conversation, the
 * line has no model.
 *
 * The page sends a prompt again, with the same IDs, after a try that failed
 * (fact F9 of the README of the fixtures). Each try gives its own error line
 * when it fails. The tries share one answer: a failed try ends an answer
 * that did not start only when no other try is pending and none succeeded
 * (ticket ER10). A try gives no new prompt line only when that line, and
 * its files, would say the same as the last prompt line (see `prompt()`).
 * Thus the reader never drops a line that says something new. The
 * attachment line, and the file-upload line of a file inside the prompt,
 * come only with their prompt line: a try that gives no new prompt line
 * gives no new attachment line and no new file-upload line.
 *
 * A body that the tap could not get gives a not-available gap line in the
 * place of the lines that need it (see `bodyLost()` and `ClaudeUserResponse`).
 * One request gives one gap line at most.
 *
 * The reader reads no WebSocket. When the capture stops, it forgets the open
 * requests, ends the open answers, and keeps the user, the last model of
 * each conversation and the values of the last prompt line (see
 * `captureStopped()`). A conversation with an open stream at the stop has a
 * lost stream until its next stream request: each prompt of it gives a
 * not-available gap line in the place of its answer (ticket T19).
 */
export class ClaudeReader implements NetworkReader {
  /** The start of the paths of the RPC service of the chat (fact F2). */
  static readonly conversationService = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService";
  /** The bodies that the reader reads of each request. */
  private static readonly bodies: Readonly<Record<RequestKind, ReadBodies>> = {
    action: { requestBody: true, responseBody: false, bytes: true },
    stream: { requestBody: true, responseBody: true, bytes: true },
    account: { requestBody: false, responseBody: true },
    signOut: { requestBody: false, responseBody: true },
    upload: { requestBody: false, responseBody: true },
    unknown: { requestBody: false, responseBody: false },
  };
  /** The paths of the account request: with the organization ID in it, or with no organization when no account is signed in. */
  private static readonly accountPath = /^\/edge-api\/bootstrap(?:\/[^/]+\/app_start)?$/;
  /** The path of the sign-out. */
  private static readonly signOutPath = "/api/auth/logout";
  /** The path of the upload of a file, with the organization ID in it (fact F8). */
  private static readonly uploadPath = /^\/api\/[^/]+\/upload$/;
  /** The path of a request of the page to a connector, with the ID of the connector as its last segment (ticket T32). */
  private static readonly connectorPath = /^\/v1\/toolbox\/shttp\/mcp\/[^/]+$/;

  private readonly origin: string;
  private readonly lines: LineWriter;
  /** The order of the account requests and the sign-outs. */
  private readonly accounts: AccountOrder;
  /** The requests that the reader reads after their request event and that have not ended, by the browser's request ID. */
  private readonly requests = new Map<string, OpenRequest>();
  /** The last model, the open answer and the open streams of each conversation. */
  private readonly conversations: ClaudeConversations;
  /** The values of the last prompt line, or undefined before the first prompt line. */
  private lastPrompt: PromptLine | undefined;
  /** The request event with no body that waits for the next event: see `HeldRequest`. */
  private readonly held = new HeldRequest((event) => this.start(event));

  /**
   * `id` is the ID of the AI product on each line: `ClaudeProduct` gives it,
   * as a value. `product` is the address of Claude. The reader reads only
   * requests to its origin. Each line takes its seq from `sequence`, the
   * counter of the app. `compression` removes the compression of a
   * compressed frame of a stream.
   */
  constructor(
    id: Product,
    product: URL,
    sink: RecordSink,
    sequence: SeqCounter,
    private readonly compression: MessageCompression,
  ) {
    this.origin = product.origin;
    this.lines = new LineWriter(sink, sequence, id);
    this.accounts = new AccountOrder(this.lines);
    this.conversations = new ClaudeConversations(this.lines);
  }

  reads(method: string, url: string): ReadBodies | undefined {
    const kind = this.requestKind(method, url);
    return kind === undefined ? undefined : ClaudeReader.bodies[kind];
  }

  readsSocket(): boolean {
    return false;
  }

  /**
   * The reader names a response body of the account request, of the sign-out
   * and of the upload, as text, and of the stream, as bytes. It names no
   * WebSocket, so it ignores the frames. A body that the tap could not get gives
   * a not-available gap line (ticket T19, and rule 14 of the browser capture
   * plan). A request event with no body waits for the next event, to know if
   * its body is lost (see `HeldRequest`).
   */
  receive(event: NetworkEvent): void {
    const lostBody = this.held.release(event);
    if (lostBody !== undefined) {
      this.start(lostBody.request, lostBody.lost);
      return;
    }
    switch (event.kind) {
      case "request":
        this.held.request(event, this.reads(event.method, event.url)?.requestBody === true);
        return;
      case "response":
        this.response(event);
        return;
      case "data":
        this.requests.get(event.requestId)?.exchange.data(event.time, event.data);
        return;
      case "bytes":
        this.requests.get(event.requestId)?.stream?.bytes(event.time, event.bytes);
        return;
      case "finished":
        this.finished(event.requestId, event.time);
        return;
      case "failed":
        this.failed(event.requestId, event.time, RequestFailure.ofErrorText(event.errorText));
        return;
      case "lost":
        // A lost request body comes only right after its request event (see `HeldRequest`), so the reader ignores it here.
        if (event.body === "response") this.requests.get(event.requestId)?.exchange.responseLost(event.time, event.cause);
        return;
      default:
        return;
    }
  }

  /**
   * The capture stopped at `time` (rule 14 of the browser capture plan). The
   * reader first starts the request that waits for the next event: no lost
   * event came for its body. Then it forgets the open requests: an account
   * response that is not complete does not change the user, and a prompt
   * request that fails later gives no error line. Each open answer ends with
   * no completion: an answer that started writes its response line (ticket
   * T15). A conversation with an open stream gets a lost stream (ticket T19,
   * see `ClaudeConversations.captureStopped()`). The reader keeps the user,
   * the last model of each conversation and
   * the values of the last prompt line, as the page keeps them after a
   * detach. Then, for each cause other than a quit, it writes a
   * capture-stopped gap line with this time. It reads new requests as usual.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    this.held.release();
    this.requests.clear();
    this.conversations.captureStopped();
    const stop = StopGap.of(cause);
    if (stop !== undefined) this.lines.write(stop.line(this.lines.stamp(time)));
  }

  /**
   * The response of a request started. A redirect and an HTTP error end the
   * request at once, as `Exchange` says: the request gets no more events, and
   * the reader ignores the end of the request that comes next. An HTTP error
   * is a failure of the request (see `failed()`). Another response goes to
   * the request, and its data and its end come next. The reader keeps the
   * mark of a status from 200 to 299 for the end (see `finished()`).
   */
  private response({ requestId, time, status, contentType }: ResponseStarted): void {
    const head = new ResponseHead(status, contentType);
    const failure = RequestFailure.ofStatus(status);
    const request = this.requests.get(requestId);
    if (head.isRedirect) this.end(requestId, "unknown")?.exchange.redirected(time);
    else if (failure !== undefined) this.failed(requestId, time, failure);
    else if (request !== undefined) {
      request.succeeded = head.succeeded;
      request.exchange.response(time, head);
    }
  }

  /**
   * The request finished at `time`. A prompt request is a try that
   * succeeded only when its response had a status from 200 to 299. A finish
   * after another status, or with no status, is a try with no known result,
   * as an abort is (ticket ER10, the owner's decision of 17 December 2026).
   */
  private finished(requestId: string, time: string): void {
    const result = this.requests.get(requestId)?.succeeded === true ? "succeeded" : "unknown";
    this.end(requestId, result)?.exchange.finished(time);
  }

  /**
   * The request ended at `time` with no complete response. The exchange ends
   * first: the end of a stream can end an answer, with its response line. A
   * failed prompt request ends its open answer when no event of the answer
   * message came, no other try of the prompt is pending and no try
   * succeeded: that answer gives no response line (ticket ER10). An answer
   * that started stays open, and ends as each other answer does (ticket T15,
   * see `ClaudeConversations.tryEnded()`). A failed stop request no longer
   * counts as a stop of its answer (ticket T17, see
   * `ClaudeAnswer.stopFailed()`). After a failed stream request, an answer
   * of its conversation that no event named gives no gap line at the next
   * prompt: the error line covers it (ticket T19, see
   * `ClaudeConversations.streamFailed()`). A failure that loses no data has
   * no such effect, for example the failure of a stream request after its
   * frame with the flag 2 or 3 (ticket ER12, see
   * `ClaudeStreamRequest.failureLosesNoData`). An abort by the page is not a
   * failure. An abort of a stop request does not end the stop. An abort of a
   * prompt request ends its answer only as the last pending try after a
   * failed try (ticket ER10). An abort of a stream request ends the stream
   * request, but it is not a failure of the stream: the answer still gets
   * its gap line on the two conditions. Then a request
   * with an error endpoint gives the error line of `failure`, with the
   * endpoint, and with the conversation ID as the thread ID when the reader
   * knows it (tickets T15, T17, T18, T19, T22 and T31): a prompt request, a
   * request of `PerformAction` with an unreadable-request gap line, a request
   * of `PerformAction` whose body is lost, the upload of a file, a change of
   * the model in field 27, the stream request, and a stop. The error line
   * names the user at the request event (ticket ER07).
   * The error line of an upload has no thread ID and no file ID. The reader
   * writes nothing more when the page aborted the request (`failure` is
   * undefined), when the failure loses no data (`failureLosesNoData` of the
   * exchange, read before the exchange ends), and for each other request.
   */
  private failed(requestId: string, time: string, failure: RequestFailure | undefined): void {
    const request = this.end(requestId, failure === undefined ? "unknown" : "failed");
    const losesNoData = request?.exchange.failureLosesNoData === true;
    request?.exchange.failed(time);
    if (failure === undefined || request === undefined || losesNoData) return;
    if (request.stream !== undefined) this.conversations.streamFailed(request.stream.threadId);
    request.stopped?.stopFailed();
    if (request.errorEndpoint === undefined) return;
    this.lines.write(failure.line(this.lines.stamp(time, request.actor), request.errorEndpoint, request.exchange));
  }

  /**
   * Starts a request that the reader names. The reader keeps it until its
   * end, if it reads more of it. When the tap could not get the request
   * body, `lost` is the lost event (see `bodyLost()`).
   */
  private start(event: RequestSent, lost?: BodyLost): void {
    const actor = this.lines.actor();
    const request = lost === undefined ? this.open(event) : this.bodyLost(event, lost);
    if (request !== undefined) this.requests.set(event.requestId, { ...request, actor });
  }

  /**
   * The tap could not get the request body of `event`: the body of
   * `PerformAction` or of the stream request. The request gives a
   * not-available gap line with the time of `lost`, the message of its cause
   * (ticket ER22) and the endpoint, and with no thread ID. The gap line
   * takes the place of the lines that need the body: a prompt line, or a gap
   * line of a body that the reader cannot read. The reader reads no more of
   * the request: it reads no event of the stream. The request of
   * `PerformAction` can be a prompt, and the stream can have an answer, so
   * their failure still gives its error line.
   */
  private bodyLost(event: RequestSent, lost: BodyLost): OpenRequest | undefined {
    const endpoint = `${event.method} ${event.url}`;
    this.lines.write(RequestGap.lostRequest(lost.cause).line(this.lines.stamp(lost.time), endpoint));
    const kind = this.requestKind(event.method, event.url);
    return kind === "action" || kind === "stream" ? { exchange: new LinkedRequest({}), errorEndpoint: endpoint } : undefined;
  }

  /** Reads the request event of a request that the reader names. Gives the open request that reads the rest of it, if any. */
  private open(event: RequestSent): OpenRequest | undefined {
    const endpoint = `${event.method} ${event.url}`;
    switch (this.requestKind(event.method, event.url)) {
      case "action":
        return this.action(event, endpoint);
      case "stream":
        return this.stream(event, endpoint);
      case "account":
        return { exchange: ClaudeUserResponse.account(endpoint, this.lines, this.accounts.request()) };
      case "signOut":
        return { exchange: ClaudeUserResponse.signOut(endpoint, this.lines, () => this.accounts.signedOut()) };
      case "upload":
        return { exchange: new ClaudeUploadResponse(endpoint, this.lines, event.time), errorEndpoint: endpoint };
      case "unknown":
        return { exchange: new UnknownRequest(endpoint, this.lines) };
      case undefined:
        return undefined;
    }
  }

  /**
   * An action of `PerformAction` (tickets T15, T17, T19 and T31). A prompt
   * gives its prompt line (see `prompt()`), and a stop can stop an open
   * answer (see `stop()`). A change of the model inside a conversation, the
   * action of field 27, gives no line. Its model is the last model of its
   * conversation from the time of the request. Its failure gives an error
   * line, with the conversation ID as the thread ID. The next prompt has no model in its request (the third sample
   * of G1c in the README of the fixtures), so the log must show the failure
   * before the prompt lines that it can make wrong. The reader keeps the
   * model of a change that failed: after a closed connection, the server can
   * have made the change.
   *
   * A body that the reader cannot read gives an unreadable-request gap
   * line, with the cause as its message, and does not change a model. A
   * change of the model with no model or no conversation ID that the reader
   * can read is such a body. Its failure gives an error line. An action that
   * the reader does not know gives an unknown-request gap line, with the
   * number of its field in the message. Its failure gives no error line. Each gap line has the
   * time of the request, and the conversation ID as its thread ID, when the
   * reader can read it. Another action that is not a prompt gives no line.
   */
  private action(event: RequestSent, endpoint: string): OpenRequest | undefined {
    const action = ClaudePromptRequest.read(event);
    if (action instanceof ClaudePromptRequest) return this.prompt(event, action, endpoint);
    if (action instanceof Stop) return this.stop(event, action, endpoint);
    if (action instanceof ModelChange) {
      this.conversations.setModel(action.conversationId, action.model);
      return { exchange: new LinkedRequest({ threadId: action.conversationId }), errorEndpoint: endpoint };
    }
    if (action instanceof UnreadablePrompt) {
      const threadId = action.conversationId;
      this.lines.write(new RequestGap("unreadable-request", action.cause).line(this.lines.stamp(event.time), endpoint, { threadId }));
      return { exchange: new LinkedRequest({ threadId }), errorEndpoint: endpoint };
    }
    if (action instanceof UnknownAction) {
      const gap = new RequestGap("unknown-request", `The app does not know the action in field ${action.field}.`);
      this.lines.write(gap.line(this.lines.stamp(event.time), endpoint, { threadId: action.conversationId }));
    }
    return undefined;
  }

  /**
   * A prompt gives its prompt line at once, at the time of the request, with
   * the conversation ID as the thread ID, and then its attachment line, if it
   * has one, and the file-upload line of each file inside the prompt (see
   * `writePrompt()`). A model in the request is from then on
   * the last model of the conversation. The prompt opens its answer, and the
   * open answer of the conversation ends before the prompt line (see
   * `ClaudeConversations.prompt()`). In a conversation with a lost stream,
   * the prompt opens no answer, and a new prompt line comes with a
   * not-available gap line right after it, its attachment line and the
   * file-upload lines of the files inside the prompt (ticket T19, see
   * `ClaudeConversations.lostStreamGap()`).
   *
   * The page sends a prompt again after a try that failed, with the same IDs
   * (fact F9). Such a try gives no new prompt line only when the line would
   * say the same as the last prompt line, with the same files (see
   * `isLastPrompt()`). Then it also gives no attachment line and no
   * file-upload line, and a new answer of the try names the user of the
   * last prompt line, also after a change of the account (ticket ER07). The
   * error line of each try names the user at its own request event. Another
   * text, another model or other files give a new
   * prompt line, so that the log and the model rule see it, and then the
   * lines of the files.
   * The reader compares the line after it sets the last model from the
   * request. It keeps the values of the last prompt line only. A prompt with
   * no ID of the prompt message always gives a prompt line.
   *
   * Each try of a prompt gives an open request, so that its failure gives an
   * error line, and its end can end the answer of the try (ticket ER10, see
   * `ClaudeConversations.tryEnded()`). A try with the same ID of the answer
   * message keeps the open answer, and is one more try of it.
   */
  private prompt(event: RequestSent, prompt: ClaudePromptRequest, endpoint: string): OpenRequest {
    const { conversationId, messageId, text, files } = prompt;
    if (prompt.model !== undefined) this.conversations.setModel(conversationId, prompt.model);
    const line: PromptLine = { conversationId, messageId, text, model: this.conversations.model(conversationId), files, actor: this.lines.actor() };
    const logged = this.isLastPrompt(line) ? this.lastPrompt : undefined;
    const answer = this.conversations.prompt(conversationId, prompt.answerId, endpoint, event.time, (logged ?? line).actor);
    if (logged === undefined) {
      this.writePrompt(event.time, line);
      this.conversations.lostStreamGap(conversationId, event.time);
    }
    return { exchange: new LinkedRequest({ threadId: conversationId }), errorEndpoint: endpoint, ...(answer === undefined ? {} : { answer }) };
  }

  /**
   * A stop of an answer, the action of field 3 (ticket T17, and rule 12).
   * When the answer with the ID of `3.1` is open, it is a stopped answer from
   * now on. When it was not a stopped answer, it writes a user-stopped error
   * line at the time of the stop request (see `ClaudeAnswer.stop()`). A stop
   * for an answer that is not open gives no line. A failed stop request gives
   * an error line, with the conversation ID in `1.2` of the stop as the
   * thread ID (rule 11), and it no longer counts as a stop of the answer (see
   * `failed()`).
   */
  private stop(event: RequestSent, stop: Stop, endpoint: string): OpenRequest {
    const stopped = this.conversations.stop(stop.answerId, event.time);
    return { exchange: new LinkedRequest({ threadId: stop.conversationId }), errorEndpoint: endpoint, ...(stopped === undefined ? {} : { stopped }) };
  }

  /**
   * The stream of a conversation (ticket T15). Its failure gives an error
   * line, with the conversation ID as the thread ID (see
   * `ClaudeStreamRequest`). A frame that the reader cannot read gives an
   * unreadable-request gap line at the time of the request, with the cause
   * as its message and no thread ID. Then the reader reads no event of the
   * stream, and its failure gives an error line with no thread ID, as for a
   * request of `PerformAction` that the reader cannot read.
   */
  private stream(event: RequestSent, endpoint: string): OpenRequest {
    const conversationId = ClaudeStreamRequest.conversationOf(event, this.compression);
    if (typeof conversationId !== "string") {
      this.lines.write(new RequestGap("unreadable-request", conversationId.cause).line(this.lines.stamp(event.time), endpoint));
      return { exchange: new LinkedRequest({}), errorEndpoint: endpoint };
    }
    const stream = new ClaudeStreamRequest(conversationId, endpoint, this.conversations, this.lines, this.compression);
    return { exchange: stream, errorEndpoint: endpoint, stream };
  }

  /**
   * Writes the prompt line with these values, at the time of its request.
   * They are then the values of the last prompt line. Then it writes the
   * attachment line of the files (ticket T23, and rule 5 of the browser
   * capture plan): the files of `2.4`, and then the files of `2.15` (ticket
   * T38), each list in the order of the request. Each file has its name, and
   * its file ID when the request has one: a file of `2.15` has none. The
   * line has the time, the thread ID and the ID of the prompt message of the
   * prompt line, and the next seq. A prompt with no file, or with no ID of
   * the prompt message, gives no attachment line: the line needs that ID.
   *
   * Then each file of `2.15` gives a file-upload line, in the order of the
   * request (ticket T38): the page sent the file inside the prompt, with no
   * upload. The line has the name, the size and the media type of the file,
   * and the time of the prompt line, because the file went to Claude with
   * the prompt. It has no file ID and no thread ID, as the file-upload line
   * of an upload. A program links it to the file of the attachment line
   * right before it by their place and their time. A prompt with no ID of
   * the prompt message still gives these lines, right after its prompt line.
   * A file with no size in the request has the size 0 in its line: protobuf
   * can leave out a number that is 0 (see `ClaudePromptRequest`).
   */
  private writePrompt(time: string, line: PromptLine): void {
    const { conversationId, messageId, text, model, files } = line;
    this.lines.write({
      ...this.lines.stamp(time),
      type: "prompt",
      threadId: conversationId,
      ...(messageId === undefined ? {} : { messageId }),
      ...(model === undefined ? {} : { model }),
      text,
    });
    this.lastPrompt = line;
    const [first, ...others] = files.map((file) => ClaudeReader.attached(file));
    if (messageId !== undefined && first !== undefined) {
      this.lines.write({ ...this.lines.stamp(time), type: "attachment", threadId: conversationId, messageId, files: [first, ...others] });
    }
    for (const file of files) if ("sizeBytes" in file) this.lines.write({ ...this.lines.stamp(time), type: "file-upload", ...file });
  }

  /** The file in the attachment line: its name, and its file ID when it has one. A file of `2.15` has no file ID. */
  private static attached(file: PromptFile): AttachedFile {
    return "sizeBytes" in file ? { name: file.name } : file;
  }

  /**
   * True when `line` has an ID of the prompt message, and the same five
   * values as the last prompt line: the conversation ID, the ID of the
   * prompt message, the text, the model and the files. The text has the
   * pasted texts (ticket T42), so a try with another pasted text makes a new
   * prompt line. A line with no model and a line with no model have the
   * same model. See `sameFiles()` for the
   * files: a file that moved from `2.4` to `2.15`, or from `2.15` to `2.4`,
   * makes a new prompt line.
   */
  private isLastPrompt(line: PromptLine): boolean {
    const last = this.lastPrompt;
    if (line.messageId === undefined || last === undefined) return false;
    return (
      last.conversationId === line.conversationId &&
      last.messageId === line.messageId &&
      last.text === line.text &&
      last.model === line.model &&
      ClaudeReader.sameFiles(last.files, line.files)
    );
  }

  /**
   * True when the two lists of files have the same count and the same order,
   * and each file has the same field, the same name and the same file ID as
   * the file in the same place of the other list. The field is `2.4` or
   * `2.15`: a file of `2.4` and a file of `2.15` are not the same file, also
   * with the same name and no file ID, because only a file of `2.15` gives a
   * file-upload line with the prompt (ticket T38). A file with no file ID and
   * a file with no file ID have the same file ID. The reader does not compare
   * the size or the media type of a file of `2.15`.
   */
  private static sameFiles(files: PromptLine["files"], others: PromptLine["files"]): boolean {
    return files.length === others.length && files.every((file, index) => ClaudeReader.sameFile(file, others[index]));
  }

  /** True when the two files are in the same field, `2.4` or `2.15`, and have the same name and the same file ID. */
  private static sameFile(file: PromptFile, other: PromptFile | undefined): boolean {
    if (other === undefined || ("sizeBytes" in file) !== ("sizeBytes" in other)) return false;
    const [one, two] = [ClaudeReader.attached(file), ClaudeReader.attached(other)];
    return one.name === two.name && one.fileId === two.fileId;
  }

  /**
   * The open request with this ID, which ends now with `result`: the reader
   * forgets it. A prompt request is a try of its answer, and its end can end
   * the answer (ticket ER10, see `ClaudeConversations.tryEnded()`).
   */
  private end(requestId: string, result: TryResult): OpenRequest | undefined {
    const request = this.requests.get(requestId);
    this.requests.delete(requestId);
    if (request?.answer !== undefined) this.conversations.tryEnded(request.answer, result);
    return request;
  }

  private requestKind(method: string, url: string): RequestKind | undefined {
    if (!url.startsWith(`${this.origin}/`)) return undefined;
    const path = url.slice(this.origin.length);
    if (method === "POST" && path === `${ClaudeReader.conversationService}/PerformAction`) return "action";
    if (method === "POST" && path === `${ClaudeReader.conversationService}/StreamTimeline`) return "stream";
    if (method === "GET" && ClaudeReader.accountPath.test(path)) return "account";
    if (method === "POST" && path === ClaudeReader.signOutPath) return "signOut";
    if (method === "POST" && ClaudeReader.uploadPath.test(path)) return "upload";
    if (ClaudeReader.connectorPath.test(path)) return undefined;
    return method === "POST" ? "unknown" : undefined;
  }
}
