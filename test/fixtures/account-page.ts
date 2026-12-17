import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { FakeLogTransport } from "./fake-log-transport.ts";
import type { NetworkEventFeed } from "./network-event-feed.ts";
import { OtlpLogsJson } from "./otlp-logs-json.ts";
import type { RecordingRecordSink } from "./recording-record-sink.ts";

/** An end of a response that does not change the user, as the tap gives it. */
type EndWithNoUser = (page: AccountPage, requestId: string) => void;

/**
 * The account requests and the sign-outs of a page of an AI product, as its
 * reader sees them through `feed` (ticket ER06). Each response ends only
 * when the test ends it, so a test can end the responses in another order
 * than the requests. A subclass gives the account request, the account
 * response and the prompt of its product.
 */
export class AccountPage {
  /** A fake run of the app, and a fake address of OTEL. */
  private static readonly run = { id: "00000000-0000-4000-8000-0000000e0006", appVersion: "0.2.0" };
  private static readonly otel = { logsEndpoint: "https://otel.example.com/v1/logs", headers: {} };

  constructor(
    protected readonly feed: NetworkEventFeed,
    private readonly sink: RecordingRecordSink,
  ) {}

  /**
   * The ends of a response that do not change the user: a body that is not
   * JSON, `otherForm` (a JSON body of another form), an HTTP error, a
   * failure and a lost body.
   */
  static endsWithNoUser(otherForm: string): Readonly<Record<string, EndWithNoUser>> {
    return {
      "a body that is not JSON": (page, requestId) => page.answer(requestId, "not JSON"),
      "a body of another form": (page, requestId) => page.answer(requestId, otherForm),
      "an HTTP error": (page, requestId) => page.answerError(requestId),
      "a failure": (page, requestId) => page.fail(requestId),
      "a lost body": (page, requestId) => page.loseBody(requestId),
    };
  }

  /** The page sends a request, with no response yet. */
  send(requestId: string, method: string, path: string): void {
    this.feed.request(requestId, method, path);
  }

  /** The response of the request ends, with `body`. */
  answer(requestId: string, body: string): void {
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, body);
    this.feed.finished(requestId);
  }

  /** The request ends with an HTTP error. The tap gives no body of it. */
  answerError(requestId: string): void {
    this.feed.response(requestId, 500, "application/json");
  }

  /** The request fails before its response. */
  fail(requestId: string): void {
    this.feed.failed(requestId, "net::ERR_CONNECTION_RESET");
  }

  /** The response starts with `status`, and the tap could not get its body. */
  loseBody(requestId: string, status = 200): void {
    this.feed.response(requestId, status, "application/json");
    this.feed.lost(requestId, "response");
    this.feed.finished(requestId);
  }

  /** The type and the user of each line, in their order. */
  lineUsers(): [string, string][] {
    return this.sink.records.map((record) => [record.type, record.user]);
  }

  /** The user of each prompt line, in their order. */
  promptUsers(): string[] {
    return this.prompts().map((record) => record.user);
  }

  /**
   * The `user.email` of the OTEL record of each prompt line, in their order.
   * The exporter of the app sends the prompt lines in one request to a fake
   * transport. Undefined when the record has no `user.email`: the exporter
   * leaves it out for the user "unknown".
   */
  async promptEmails(): Promise<(string | undefined)[]> {
    const transport = new FakeLogTransport();
    const lines = this.prompts().map((record) => JSON.stringify(record));
    await new OtlpLogExporter(transport, AccountPage.run.appVersion).export(AccountPage.otel, { run: AccountPage.run, lines }, new AbortController().signal);
    const [request] = transport.requests;
    if (request === undefined) throw new Error("The exporter sent no request");
    return OtlpLogsJson.fromGzip(request.body).records.map((record) => record.attributes["user.email"]);
  }

  /** The prompt lines, in their order. */
  private prompts(): CaptureRecord[] {
    return this.sink.records.filter((record) => record.type === "prompt");
  }
}
