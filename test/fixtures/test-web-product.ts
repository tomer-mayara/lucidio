import { randomUUID } from "node:crypto";
import type { Product, RecordSink, SeqCounter } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { LineWriter } from "../../src/lucidio-app/capture/line-writer.ts";
import type { CaptureStop, NetworkEvent, NetworkReader, ReadBodies } from "../../src/lucidio-app/capture/network-event.ts";
import type { ProductRequests, ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import type { RecordingRules } from "../../src/lucidio-app/capture/recording-rules.ts";
import type { Availability, OwnRequests, WebProduct } from "../../src/lucidio-app/capture/web-product.ts";

/**
 * The reader of the test product. It reads only the prompt request, the
 * account request and the answer request of the page. For each prompt, it
 * writes a prompt line with the body as the text, and then asks for the own
 * request of the product. The body of an account request is the email of the
 * user of the page: the reader keeps it, and writes it on each next line. Of
 * an answer request, the reader keeps the events of the response, and writes
 * no line while the answer runs or when it ends. At a stop of the capture, it
 * writes the lines that it holds, as the reader of a real product does: for
 * each answer that has not ended, a response line that is not complete, with
 * the text of the data that it got.
 */
export class TestProductReader implements NetworkReader {
  private static readonly threadId = "test-thread";

  /** The result of the own request of each prompt, in the order of the prompts. */
  readonly ownResponses: Promise<ProductResponse>[] = [];
  /** The cause of each stop of the capture that the reader got, in their order. */
  readonly stops: CaptureStop[] = [];
  /** Each event of the responses of the answer requests, in their order. */
  readonly answerEvents: NetworkEvent[] = [];
  private readonly lines: LineWriter;
  private readonly promptUrl: string;
  private readonly accountUrl: string;
  private readonly answerUrl: string;
  private readonly ownRequestUrl: string;
  /** The request ID of each answer request that has not ended, with the text of the data that it got. */
  private readonly answers = new Map<string, string>();

  constructor(
    id: Product,
    address: URL,
    sink: RecordSink,
    sequence: SeqCounter,
    private readonly requests: ProductRequests,
  ) {
    this.lines = new LineWriter(sink, sequence, id);
    this.promptUrl = new URL(TestWebProduct.promptPath, address.origin).href;
    this.accountUrl = new URL(TestWebProduct.accountPath, address.origin).href;
    this.answerUrl = new URL(TestWebProduct.answerPath, address.origin).href;
    this.ownRequestUrl = new URL(TestWebProduct.ownRequestPath, address.origin).href;
  }

  reads(method: string, url: string): ReadBodies | undefined {
    if (method !== "POST") return undefined;
    if (url === this.answerUrl) return { requestBody: false, responseBody: true };
    return url === this.promptUrl || url === this.accountUrl ? { requestBody: true, responseBody: false } : undefined;
  }

  readsSocket(): boolean {
    return false;
  }

  receive(event: NetworkEvent): void {
    // The test product has no answer that a new document of the page ends.
    if (event.kind === "document-replaced") return;
    if (event.kind !== "request") {
      this.receiveAnswer(event);
      return;
    }
    if (event.url === this.answerUrl) {
      this.answers.set(event.requestId, "");
      return;
    }
    if (event.url === this.accountUrl) {
      this.lines.setUser(event.body ?? "");
      return;
    }
    this.lines.write({ ...this.lines.stamp(event.time), type: "prompt", threadId: TestProductReader.threadId, text: event.body });
    this.ownResponses.push(this.requests.get(this.ownRequestUrl));
  }

  captureStopped(time: string, cause: CaptureStop): void {
    this.stops.push(cause);
    for (const text of this.answers.values()) {
      this.lines.write({ ...this.lines.stamp(time), type: "response", threadId: TestProductReader.threadId, text, complete: false });
    }
    this.answers.clear();
  }

  /** Keeps an event of the response of an answer request that has not ended, and its data. No event of a request comes after its end. */
  private receiveAnswer(event: Exclude<NetworkEvent, { kind: "request" | "document-replaced" }>): void {
    const text = this.answers.get(event.requestId);
    if (text === undefined) return;
    this.answerEvents.push(event);
    if (event.kind === "data") this.answers.set(event.requestId, text + event.data);
    if (event.kind === "finished" || event.kind === "failed") this.answers.delete(event.requestId);
  }
}

/**
 * An AI product for the tests, with an ID of the contract, and its own name,
 * start page and availability. The default availability is released. Its
 * other facts are not the facts of ChatGPT: the start of its API paths, the
 * names of its sign-in headers, the path of its own request and its path
 * with no body. Each instance has a new storage partition, in memory only.
 * Its reader is a `TestProductReader`.
 */
export class TestWebProduct implements WebProduct {
  /** The start of the paths of the API. The page sends its sign-in on its requests to these paths. */
  static readonly apiPath = "/test-api/";
  /** The path of a prompt of the page. */
  static readonly promptPath = "/test-api/prompt";
  /** The path where the page tells the email of its user, in the body. */
  static readonly accountPath = "/test-api/account";
  /** The path of an answer to the page. The reader keeps the events of its response. */
  static readonly answerPath = "/test-api/answer";
  /** The only path that the app may request itself. */
  static readonly ownRequestPath = "/test-api/own-request";
  /** The path whose bodies the traffic recorder does not read. */
  static readonly sessionPath = "/test-api/session";
  /**
   * The names of the sign-in headers, as the page writes them: the header
   * with the Bearer token, a header with its full name, and a header whose
   * name starts with `test-`.
   */
  static readonly signInHeaders = { token: "X-Test-Token", account: "X-Test-Account", device: "Test-Device" };

  readonly startPage: URL;
  readonly partition = `test-product-${randomUUID()}`;
  /** None by default. A test can give a local server as a sign-in host (ticket T26). */
  signInHosts: readonly string[] = [];
  readonly ownRequests: OwnRequests = {
    apiPath: TestWebProduct.apiPath,
    paths: [TestWebProduct.ownRequestPath],
    accountCheckPath: TestWebProduct.accountPath,
    tokenHeader: TestWebProduct.signInHeaders.token,
    signInHeaders: [TestWebProduct.signInHeaders.account],
    signInHeaderStarts: ["test-"],
  };
  /** The readers that the product made, in their order. */
  readonly readers: TestProductReader[] = [];
  /** For each reader, in their order, the function that gets an error after the end of an own request of the reader. */
  readonly readerErrors: ((error: unknown) => void)[] = [];

  constructor(
    readonly id: Product,
    readonly name: string,
    startPage: string,
    readonly availability: Availability = "released",
    /** The default names only the path with no body, and lists no path with a body. */
    readonly recordingRules: RecordingRules = { pathsWithNoBody: [TestWebProduct.sessionPath] },
  ) {
    this.startPage = new URL(startPage);
  }

  reader(address: URL, sink: RecordSink, sequence: SeqCounter, requests: ProductRequests, reportError: (error: unknown) => void): NetworkReader {
    const reader = new TestProductReader(this.id, address, sink, sequence, requests);
    this.readers.push(reader);
    this.readerErrors.push(reportError);
    return reader;
  }
}
