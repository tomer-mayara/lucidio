import type { LogAnswer, LogRequest, LogTransport } from "../../../src/lucidio-app/audit-log/log-transport.ts";

/** What the recording transport keeps of one request and its answer. Never a header, because a header can have the key. */
interface RecordedAnswer {
  readonly status: number;
  /** The body of the answer. */
  readonly body: string;
  /** The size of the body of the request, in bytes: JSON in gzip. */
  readonly requestBytes: number;
}

/**
 * A `LogTransport` that sends each request through another transport, and
 * keeps the status and the body of each answer, and the size of each
 * request. The other transport is private with `#`, so that an inspection
 * does not show the requests that it keeps.
 */
export class RecordingLogTransport implements LogTransport {
  /** Each answer, in the order of the requests. */
  readonly answers: RecordedAnswer[] = [];
  readonly #transport: LogTransport;
  #failures = 0;

  constructor(transport: LogTransport) {
    this.#transport = transport;
  }

  /** The number of requests that got no answer. */
  get failures(): number {
    return this.#failures;
  }

  async send(request: LogRequest): Promise<LogAnswer> {
    let answer: LogAnswer;
    try {
      answer = await this.#transport.send(request);
    } catch (error) {
      this.#failures += 1;
      throw error;
    }
    this.answers.push({ status: answer.status, body: answer.body, requestBytes: request.body.length });
    return answer;
  }

  isOnline(): boolean {
    return this.#transport.isOnline();
  }
}
