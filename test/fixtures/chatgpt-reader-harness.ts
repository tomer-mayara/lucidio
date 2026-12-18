import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { LatestAnswers } from "../../src/lucidio-app/capture/chatgpt/chatgpt-latest-answers.ts";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";
import { AnswerTopics, ChatGptReader } from "../../src/lucidio-app/capture/chatgpt/chatgpt-reader.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ChatGptFixtures } from "./chatgpt/chatgpt-fixtures.ts";
import { FakeProductRequests } from "./fake-product-requests.ts";
import { NetworkEventFeed } from "./network-event-feed.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";
import { UploadBackend } from "./test-site/upload-backend.ts";

/**
 * An upload flow of the section "An attached file" of
 * test/fixtures/chatgpt/README.md: the request that gives the file ID and the
 * upload address, and its fixtures.
 */
interface UploadFlow {
  /** The path of the request, on the origin of the AI product. */
  readonly path: string;
  /** The fixture of the request body, when the reader reads it. */
  readonly request?: string;
  /** The fixture of the response, with the file ID and the `upload_url`. */
  readonly response: string;
}

/**
 * A ChatGptReader for chatgpt.com that writes to a recording sink, and a feed
 * that gives it network events, as the network tap does. The requests that
 * the reader sends itself go to a fake, and end only when a test ends them.
 * The harness keeps the errors that the reader reports.
 */
export class ChatGptReaderHarness {
  static readonly product = new URL("https://chatgpt.com/");
  /** The topic of the hand-off in conversation-handoff.response.sse. */
  static readonly handoffTopic = "conversation-turn-33333333-3333-4333-8333-333333333301";
  /** The reservation flow. Its file is minutes.txt. The reader does not read the body of its request. */
  static readonly reservationFlow: UploadFlow = { path: UploadBackend.reservationsPath, response: "files-upload-reservations.response.json" };
  /** The create flow. Its file is expenses.csv. */
  static readonly createFlow: UploadFlow = { path: UploadBackend.createPath, request: "files-create.request.json", response: "files-create.response.json" };
  /** The file ID of the reservation in files-upload-reservations.response.json. */
  static readonly reservedFileId = "file_00000000000040008000000000000002";
  /** The browser's ID of the WebSocket of the page. */
  private static readonly socketId = "socket-1";

  readonly sink = new RecordingRecordSink();
  /** The counter of seq of the app. A test can take a seq from it, as the event log does for its own gap lines. */
  readonly sequence = new RecordSequence();
  readonly requests = new FakeProductRequests();
  /** The errors that the reader reported. */
  readonly errors: unknown[] = [];
  /** The latest answers of the reader: a test can read their size (ticket ER17). */
  readonly answers = new LatestAnswers();
  /** The topics of the answers after a hand-off: a test can read their size (ticket ER17). */
  readonly topics = new AnswerTopics();
  readonly reader = new ChatGptReader(
    "chatgpt-webapp",
    ChatGptReaderHarness.product,
    new ChatGptProduct().ownRequests.accountCheckPath,
    this.sink,
    this.sequence,
    this.requests,
    (error) => this.errors.push(error),
    this.answers,
    this.topics,
  );
  readonly feed = new NetworkEventFeed(this.reader, ChatGptReaderHarness.product.origin);

  /** Sends a conversation request with the body of a request fixture. Gives the time of the request. */
  sendPrompt(requestId: string, fixture: string): string {
    return this.feed.request(requestId, "POST", ChatBackend.conversationPath, ChatGptFixtures.text(fixture));
  }

  /** Sends the events of an answer stream, one event in each piece of data. Gives the time of each event. */
  stream(requestId: string, events: readonly string[]): string[] {
    return events.map((event) => this.feed.data(requestId, event));
  }

  /**
   * Sends the prompt of a request fixture, and the response with the events
   * of an answer stream fixture. The request does not end. Gives the time
   * of each event of the stream.
   */
  sendAnswer(requestId: string, requestFixture: string, responseFixture: string): string[] {
    this.sendPrompt(requestId, requestFixture);
    this.feed.response(requestId);
    return this.stream(requestId, ChatGptFixtures.events(responseFixture));
  }

  /**
   * Sends the prompt of conversation-new-chat.request.json, and a
   * conversation stream that ends with a hand-off: by default
   * conversation-handoff.response.sse. Then the page aborts the request, as
   * it does after `[DONE]`. Gives the time of the request.
   */
  sendHandoff(requestId: string, responseFixture = "conversation-handoff.response.sse"): string {
    const sent = this.sendPrompt(requestId, "conversation-new-chat.request.json");
    this.feed.response(requestId);
    this.stream(requestId, ChatGptFixtures.events(responseFixture));
    this.feed.failed(requestId, "net::ERR_ABORTED");
    return sent;
  }

  /**
   * Sends the stop request of the page, with the body of
   * stop-conversation.request.json, and the response of the AI product.
   * With `conversationId`, the body names this conversation. Gives the time
   * of the request.
   */
  sendStop(requestId: string, conversationId?: string): string {
    const fixture = "stop-conversation.request.json";
    const body = conversationId === undefined ? ChatGptFixtures.text(fixture) : ChatGptFixtures.changed(fixture, { conversation_id: conversationId });
    const sent = this.feed.request(requestId, "POST", ChatBackend.stopPath, body);
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, JSON.stringify(ChatBackend.stopResponse));
    this.feed.finished(requestId);
    return sent;
  }

  /**
   * Sends a request of the page to the resume address (ticket T34), by
   * default with the body of conversation-resume.request.json. The request
   * does not end. Gives the time of the request.
   */
  sendResume(requestId: string, body = ChatGptFixtures.text("conversation-resume.request.json")): string {
    return this.feed.request(requestId, "POST", ChatBackend.resumePath, body);
  }

  /** Sends frames that the page received on its WebSocket. Gives the time of each frame. */
  receiveFrames(frames: readonly string[]): string[] {
    return frames.map((frame) => this.feed.frame(ChatGptReaderHarness.socketId, frame));
  }

  /** A frame with one message of a topic. `item` is the item in the payload of the message, for example a stream item. */
  static topicFrame(topic: string, item: object): string {
    return JSON.stringify([{ type: "message", topic_id: topic, payload: { type: "conversation-turn-stream", payload: item, metadata: null } }]);
  }

  /**
   * The frames of the hand-off topic as the page gets them when it
   * subscribes late. The reply to the subscribe command has the messages of
   * the first `count` frames in its catchups. The other frames come after
   * the reply.
   */
  static subscribeLate(frames: readonly string[], count: number): string[] {
    const catchups = frames.slice(0, count).flatMap((frame) =>
      (JsonObject.parseArray(frame) ?? []).flatMap((value) => {
        const message = JsonObject.from(value);
        return message?.object("reply")?.array("catchups") ?? (message?.string("type") === "message" ? [value] : []);
      }),
    );
    const reply = { id: 7, type: "reply", reply: { type: "subscribe", topic_id: ChatGptReaderHarness.handoffTopic, recovered: true, catchups } };
    return [JSON.stringify([reply]), ...frames.slice(count)];
  }

  /**
   * Sends the request of an upload flow that gives the file ID and the
   * upload address, and the response of its fixture in two pieces. The first
   * piece ends inside the `upload_url`, so it is not complete JSON. As from
   * the tap, the request has a body only when the reader reads it. `changes`
   * changes the fields of that body. The request does not end. Gives the
   * time of the request.
   */
  sendUploadRequest(requestId: string, flow: UploadFlow, changes: object = {}): string {
    const sent = this.feed.request(requestId, "POST", flow.path, flow.request === undefined ? undefined : ChatGptFixtures.changed(flow.request, changes));
    this.feed.response(requestId, 200, "application/json");
    const response = ChatGptFixtures.text(flow.response);
    const cut = response.indexOf("/raw");
    if (cut === -1) throw new Error(`The upload_url of ${flow.response} has no /raw.`);
    this.feed.data(requestId, response.slice(0, cut));
    this.feed.data(requestId, response.slice(cut));
    return sent;
  }

  /**
   * Sends the request of an upload flow, and a response with this status and
   * this body. As from the tap, the request has the body of its fixture only
   * when the reader reads it. The request ends. Gives the time of its end.
   */
  sendUploadResponse(requestId: string, flow: UploadFlow, body: string, status = 200): string {
    this.feed.request(requestId, "POST", flow.path, flow.request === undefined ? undefined : ChatGptFixtures.text(flow.request));
    this.feed.response(requestId, status, "application/json");
    this.feed.data(requestId, body);
    return this.feed.finished(requestId);
  }

  /** The `upload_url` of the response of an upload flow, with its signed query. */
  static uploadUrl(flow: UploadFlow): string {
    const address = JsonObject.parse(ChatGptFixtures.text(flow.response))?.string("upload_url");
    if (address === undefined) throw new Error(`${flow.response} has no upload_url.`);
    return address;
  }

  /**
   * Sends the PUT of the file to the `upload_url` of the response of an
   * upload flow, with no body, and its response. The page sends the signed
   * query of the address, but the reader gets only its origin and its path.
   * Gives the time of the PUT.
   */
  sendPut(requestId: string, flow: UploadFlow): string {
    const sent = this.startPut(requestId, flow);
    this.feed.response(requestId, 201, "");
    this.feed.finished(requestId);
    return sent;
  }

  /** Sends the PUT of `sendPut()`, with no response. The PUT does not end. Gives the time of the PUT. */
  startPut(requestId: string, flow: UploadFlow): string {
    return this.feed.requestTo(requestId, "PUT", ChatGptReaderHarness.uploadUrl(flow));
  }

  /**
   * Sends the claim of a reservation, by default the reservation of the
   * reservation flow, with the body of files-claim-and-finish.request.json.
   * `changes` changes the fields of the body. The page aborts the response,
   * and the tap gives no response body, because the reader does not read
   * it. Gives the time of the claim.
   */
  sendClaim(requestId: string, claim: { fileId?: string; changes?: object } = {}): string {
    const sent = this.startClaim(requestId, claim);
    this.feed.response(requestId);
    this.feed.failed(requestId, "net::ERR_ABORTED");
    return sent;
  }

  /** Sends the claim of `sendClaim()`, with no response. The claim does not end. Gives the time of the claim. */
  startClaim(requestId: string, { fileId = ChatGptReaderHarness.reservedFileId, changes = {} }: { fileId?: string; changes?: object } = {}): string {
    const path = `${ChatGptReaderHarness.reservationFlow.path}/${fileId}/claim_and_finish`;
    return this.feed.request(requestId, "POST", path, ChatGptFixtures.changed("files-claim-and-finish.request.json", changes));
  }

  /** Sends the request and the response of GET /backend-api/me, with this status. The body comes in two pieces. */
  sendAccount(requestId: string, fixture: string, status = 200): void {
    const body = ChatGptFixtures.text(fixture);
    this.feed.request(requestId, "GET", ChatBackend.accountPath);
    this.feed.response(requestId, status, "application/json");
    this.feed.data(requestId, body.slice(0, 20));
    this.feed.data(requestId, body.slice(20));
    this.feed.finished(requestId);
  }
}
