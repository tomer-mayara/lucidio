import { ChatGptReader } from "../../src/lucidio-app/capture/chatgpt/chatgpt-reader.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ChatGptFixtures } from "./chatgpt/chatgpt-fixtures.ts";
import { NetworkEventFeed } from "./network-event-feed.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";

/**
 * A ChatGptReader for chatgpt.com that writes to a recording sink, and a feed
 * that gives it network events, as the network tap does.
 */
export class ChatGptReaderHarness {
  static readonly product = new URL("https://chatgpt.com/");
  /** The topic of the hand-off in conversation-handoff.response.sse. */
  static readonly handoffTopic = "conversation-turn-33333333-3333-4333-8333-333333333301";
  /** The browser's ID of the WebSocket of the page. */
  private static readonly socketId = "socket-1";

  readonly sink = new RecordingRecordSink();
  readonly reader = new ChatGptReader(ChatGptReaderHarness.product, this.sink);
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
    const fixture = ChatGptFixtures.text("stop-conversation.request.json");
    const fields = JSON.parse(fixture) as Record<string, unknown>;
    const body = conversationId === undefined ? fixture : JSON.stringify({ ...fields, conversation_id: conversationId });
    const sent = this.feed.request(requestId, "POST", ChatBackend.stopPath, body);
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, JSON.stringify(ChatBackend.stopResponse));
    this.feed.finished(requestId);
    return sent;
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

  /** Sends the request and the response of GET /backend-api/me. The body comes in two pieces. */
  sendAccount(requestId: string, fixture: string): void {
    const body = ChatGptFixtures.text(fixture);
    this.feed.request(requestId, "GET", ChatBackend.accountPath);
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, body.slice(0, 20));
    this.feed.data(requestId, body.slice(20));
    this.feed.finished(requestId);
  }
}
