import { ChatGptReader } from "../../src/lucidio-app/capture/chatgpt/chatgpt-reader.ts";
import { ChatGptFixtures } from "./chatgpt/chatgpt-fixtures.ts";
import { NetworkEventFeed } from "./network-event-feed.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";

/**
 * A ChatGptReader for chatgpt.com that writes to a recording sink, and a feed
 * that gives it network events, as the network tap does.
 */
export class ChatGptReaderHarness {
  static readonly product = new URL("https://chatgpt.com/");
  static readonly conversationPath = "/backend-api/f/conversation";
  static readonly accountPath = "/backend-api/me";

  readonly sink = new RecordingRecordSink();
  readonly reader = new ChatGptReader(ChatGptReaderHarness.product, this.sink);
  readonly feed = new NetworkEventFeed(this.reader, ChatGptReaderHarness.product.origin);

  /** Sends a conversation request with the body of a request fixture. Gives the time of the request. */
  sendPrompt(requestId: string, fixture: string): string {
    return this.feed.request(requestId, "POST", ChatGptReaderHarness.conversationPath, ChatGptFixtures.text(fixture));
  }

  /** Sends the events of an answer stream, one event in each piece of data. Gives the time of each event. */
  stream(requestId: string, events: readonly string[]): string[] {
    return events.map((event) => this.feed.data(requestId, event));
  }

  /** Sends the request and the response of GET /backend-api/me. The body comes in two pieces. */
  sendAccount(requestId: string, fixture: string): void {
    const body = ChatGptFixtures.text(fixture);
    this.feed.request(requestId, "GET", ChatGptReaderHarness.accountPath);
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, body.slice(0, 20));
    this.feed.data(requestId, body.slice(20));
    this.feed.finished(requestId);
  }
}
