import type { LogAnswer, LogRequest, LogTransport } from "../../src/lucidio-app/audit-log/log-transport.ts";
import { OtlpLogsJson } from "./otlp-logs-json.ts";

/** What the fake transport does with one request: give an answer, reject as with no connection, or hold the request until the test ends it. */
type PlannedAnswer = LogAnswer | Error | "hold";

/** A request that waits for the test. */
interface HeldRequest {
  readonly request: LogRequest;
  readonly answer: (answer: LogAnswer) => void;
}

/**
 * A `LogTransport` for unit and interface tests. It keeps each request, and
 * gives the planned answers in their order: an answer of the server, an
 * error as with no connection, or a held request that the test answers
 * later. With no planned answer, it refuses a request with a line that the
 * test named in `refuseLines()`, and else gives 200 with an empty JSON
 * object, a full success. A held request rejects when its signal stops it.
 */
export class FakeLogTransport implements LogTransport {
  /** The full success of OTLP. */
  static readonly accepted: LogAnswer = FakeLogTransport.answer(200, "{}");

  /** Each request, in the order of the calls. */
  readonly requests: LogRequest[] = [];
  /** False when the transport says that the laptop is offline. */
  online = true;
  private readonly planned: PlannedAnswer[] = [];
  private readonly held: HeldRequest[] = [];
  /** The lines that the transport refuses, and the status of the refusal. */
  private refusal: { readonly lines: ReadonlySet<string>; readonly status: number } | undefined;

  /** An answer of the server. */
  static answer(status: number, body = "", retryAfter?: string): LogAnswer {
    return { status, retryAfter, body };
  }

  /** The error of a request with no answer, as with no connection. */
  static noConnection(): Error {
    return new Error("net::ERR_CONNECTION_REFUSED");
  }

  /** The transport gives these answers to the next requests, one to each request. */
  answerNext(...answers: readonly PlannedAnswer[]): void {
    this.planned.push(...answers);
  }

  /** From now, the transport answers `status` to each request that has one of these lines as the body of a record, as OTEL that cannot read them. */
  refuseLines(lines: readonly string[], status = 400): void {
    this.refusal = { lines: new Set(lines), status };
  }

  /** Answers the first held request. Throws when no request waits. */
  release(answer: LogAnswer = FakeLogTransport.accepted): void {
    const first = this.held.shift();
    if (first === undefined) throw new Error("No request waits for an answer.");
    first.answer(answer);
  }

  send(request: LogRequest): Promise<LogAnswer> {
    this.requests.push(request);
    const planned = this.planned.shift() ?? this.answerOf(request);
    if (planned instanceof Error) return Promise.reject(planned);
    if (planned !== "hold") return Promise.resolve(planned);
    return new Promise((resolve, reject) => {
      const held: HeldRequest = { request, answer: resolve };
      this.held.push(held);
      request.signal.addEventListener("abort", () => {
        this.held.splice(this.held.indexOf(held), 1);
        reject(request.signal.reason);
      });
    });
  }

  isOnline(): boolean {
    return this.online;
  }

  /** The answer with no planned answer: the refusal when the request has a refused line, else a full success. */
  private answerOf(request: LogRequest): LogAnswer {
    const refusal = this.refusal;
    if (refusal === undefined) return FakeLogTransport.accepted;
    const refused = OtlpLogsJson.fromGzip(request.body).records.some((record) => record.body !== undefined && refusal.lines.has(record.body));
    return refused ? FakeLogTransport.answer(refusal.status) : FakeLogTransport.accepted;
  }
}
