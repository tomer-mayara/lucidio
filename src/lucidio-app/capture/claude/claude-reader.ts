import type { Product, RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import { ResponseHead, UnknownRequest } from "../exchange.ts";
import { StopGap } from "../gap-line.ts";
import { LineWriter } from "../line-writer.ts";
import type { CaptureStop, NetworkEvent, NetworkReader, ReadBodies } from "../network-event.ts";

/** The event of the HTTP status of a response. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/**
 * The first reader of Claude (plan of more AI products, ticket T07). It
 * knows no address of Claude yet, so it reads no prompt and no answer. To
 * find an answer at an address that it does not know, it names each POST to
 * the origin of Claude, with no body (see `UnknownRequest`, and rule 13 of
 * the browser capture plan). A streamed answer to such a request gives an
 * unknown-request gap line. The reader reads no WebSocket. When the capture
 * stops, it forgets the open requests (see `captureStopped()`).
 */
export class ClaudeReader implements NetworkReader {
  private static readonly noBody: ReadBodies = { requestBody: false, responseBody: false };

  private readonly origin: string;
  private readonly lines: LineWriter;
  /** The requests that the reader names and that have not ended, by the browser's request ID. */
  private readonly requests = new Map<string, UnknownRequest>();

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
    return method === "POST" && url.startsWith(`${this.origin}/`) ? ClaudeReader.noBody : undefined;
  }

  readsSocket(): boolean {
    return false;
  }

  /** The reader names no body and no WebSocket, so it ignores the data, the lost bodies and the frames. */
  receive(event: NetworkEvent): void {
    switch (event.kind) {
      case "request":
        if (this.reads(event.method, event.url) !== undefined) this.requests.set(event.requestId, new UnknownRequest(`${event.method} ${event.url}`, this.lines));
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
   * requests. Then, for each cause other than a quit, it writes a
   * capture-stopped gap line with this time. It reads new requests as usual.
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
}
