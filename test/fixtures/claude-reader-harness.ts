import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ClaudeReader } from "../../src/lucidio-app/capture/claude/claude-reader.ts";
import type { NetworkReader } from "../../src/lucidio-app/capture/network-event.ts";
import { ZlibMessageCompression } from "../../src/lucidio-app/shell/message-compression.ts";
import { NetworkEventFeed } from "./network-event-feed.ts";
import { RecordingRecordSink } from "./recording-record-sink.ts";

/**
 * A ClaudeReader that writes to a recording sink, and a feed that gives it
 * network events, as the network tap does. The reader gets a test address of
 * Claude: no test opens Claude. It gets the compression class of the app, as
 * from the product catalog.
 */
export class ClaudeReaderHarness {
  /** The address of Claude that the reader gets. */
  static readonly product = new URL("https://claude.example/");

  readonly sink = new RecordingRecordSink();
  /** The reader, as the network tap sees it. */
  readonly reader: NetworkReader = new ClaudeReader("claude-webapp", ClaudeReaderHarness.product, this.sink, new RecordSequence(), new ZlibMessageCompression());
  readonly feed = new NetworkEventFeed(this.reader, ClaudeReaderHarness.product.origin);
}
