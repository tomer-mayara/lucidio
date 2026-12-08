import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type OtlpRecord, OtlpLogsJson } from "./otlp-logs-json.ts";
import { Poll } from "./poll.ts";
import { LocalServer } from "./test-site/local-server.ts";
import { RequestBody } from "./test-site/request-body.ts";

/** An answer of the receiver to one request. */
export interface ReceiverAnswer {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** A request that the receiver got. */
export interface ReceivedOtlpRequest {
  readonly method: string;
  /** The path and the query, as in the request line. */
  readonly target: string;
  /**
   * The headers, with the names in small letters. They can have the key of a
   * policy: a test must compare them, and never show their values.
   */
  readonly headers: IncomingHttpHeaders;
  /** The records of the body. */
  readonly records: readonly OtlpRecord[];
  /** Each place where the request breaks a rule of OTLP. A problem names the rule and the field, never a value. */
  readonly problems: readonly string[];
  /** The status of the answer of the receiver. */
  readonly status: number;
}

/**
 * The test receiver: it acts as the OTEL of the company (plan of the policy
 * file and the OTEL records, question 4). It uses only `node:http` and
 * `node:zlib`, and listens on 127.0.0.1, on a free port.
 *
 * - It accepts `POST /v1/logs`, and checks each request against the rules of
 *   OTLP/HTTP that one request shows: O1 and O2 (JSON, with
 *   `Content-Type: application/json`), O3 (the method and the path), O4
 *   (gzip), O8 (a `User-Agent`) and O9 (a log record of the data model). It
 *   keeps each problem. The tests check O5 to O7 through the answers.
 * - By default, it accepts each request with 200 and an empty JSON object, a
 *   full success (O5). It then keeps the records of the request.
 * - A test can give the answers to the next requests, for example each status
 *   of rule 11, `Retry-After`, a 200 with an HTML page, a redirect, or a
 *   partial success. A request that gets another answer than 200 does not
 *   add its records.
 * - A test can tell it to stop answering. Then it closes each connection
 *   with no answer, as an address that the app cannot reach.
 *
 * It writes nothing to the console. Thus no header value of a request goes
 * to the output of the test.
 */
export class OtelReceiver {
  /** The path of the logs endpoint (O3). */
  static readonly path = "/v1/logs";
  /** The answer of a full success. */
  static readonly accepted: ReceiverAnswer = OtelReceiver.json(200, "{}");
  /** The longest wait for records, in ms: more than the 5 seconds of the send time of the app (rule 11), with time for a slow CI runner. */
  private static readonly recordTimeout = 20_000;

  private readonly received: ReceivedOtlpRequest[] = [];
  /** The answers to the next requests, in their order. */
  private readonly planned: ReceiverAnswer[] = [];
  /** False when the receiver closes each connection with no answer. */
  private answering = true;

  private constructor(
    private readonly server: Server,
    /** The address of the server, for example `http://127.0.0.1:53211/`. */
    private readonly address: URL,
  ) {}

  /** Starts a receiver on a free port. */
  static async start(): Promise<OtelReceiver> {
    let receiver: OtelReceiver | undefined;
    const server = createServer((request, response) => void receiver?.receive(request, response));
    receiver = new OtelReceiver(server, await LocalServer.listen(server));
    server.on("connection", (socket) => {
      if (receiver?.answering === false) socket.destroy();
    });
    return receiver;
  }

  /** An answer with a JSON body, or another body, with `Content-Type: application/json`. */
  static json(status: number, body: string, headers: Readonly<Record<string, string>> = {}): ReceiverAnswer {
    return { status, headers: { "Content-Type": "application/json", ...headers }, body };
  }

  /** The full address of the logs endpoint, for example `http://127.0.0.1:53211/v1/logs`. */
  get logsEndpoint(): string {
    return new URL(OtelReceiver.path, this.address).href;
  }

  /** An address of the receiver with this path, for example the target of a redirect. */
  addressOf(path: string): string {
    return new URL(path, this.address).href;
  }

  /** Each request that the receiver got, in the order of their ends. */
  get requests(): readonly ReceivedOtlpRequest[] {
    return this.received;
  }

  /** The records of each request that got the answer 200, in the order of the requests. */
  get records(): OtlpRecord[] {
    return this.received.filter((request) => request.status === 200).flatMap((request) => request.records);
  }

  /** Each problem of each request against the rules of OTLP. Empty when each request was correct. */
  get problems(): string[] {
    return this.received.flatMap((request, index) => request.problems.map((problem) => `request ${index + 1}: ${problem}`));
  }

  /** The receiver gives these answers to the next requests, one to each request. Then it accepts each request again. */
  answerNext(...answers: readonly ReceiverAnswer[]): void {
    this.planned.push(...answers);
  }

  /** The receiver closes each next connection with no answer, as an address that the app cannot reach. */
  stopAnswering(): void {
    this.answering = false;
  }

  /** The receiver answers again. */
  answerAgain(): void {
    this.answering = true;
  }

  /** Waits until the receiver has `count` records or more. Resolves with all its records. */
  async waitForRecords(count: number): Promise<OtlpRecord[]> {
    try {
      return await Poll.until(`${count} records at the test receiver`, () => (this.records.length >= count ? this.records : undefined), OtelReceiver.recordTimeout);
    } catch (error) {
      throw new Error(`The test receiver has ${this.records.length} records, not ${count}. Problems: [${this.problems.join("; ")}].`, { cause: error });
    }
  }

  /** Stops the receiver, and closes its connections at once. */
  close(): Promise<void> {
    return LocalServer.close(this.server);
  }

  private async receive(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.answering) {
      request.socket.destroy();
      return;
    }
    let body: Buffer;
    try {
      body = await RequestBody.of(request);
    } catch {
      // The client stopped the request. Then the client gets no answer.
      return;
    }
    const problems = OtelReceiver.headerProblems(request);
    const logs = OtlpLogsJson.fromGzip(body);
    const answer = this.planned.shift() ?? OtelReceiver.accepted;
    this.received.push({
      method: request.method ?? "",
      target: request.url ?? "",
      headers: request.headers,
      records: logs.records,
      problems: [...problems, ...logs.problems],
      status: answer.status,
    });
    response.writeHead(answer.status, answer.headers);
    response.end(answer.body);
  }

  /** The problems of the method, the path and the headers of a request. A problem names no value. */
  private static headerProblems(request: IncomingMessage): string[] {
    const problems: string[] = [];
    if (request.method !== "POST") problems.push("O3: the method is not POST");
    if (new URL(request.url ?? "", "http://receiver.invalid").pathname !== OtelReceiver.path) problems.push(`O3, O8: the path is not ${OtelReceiver.path}`);
    const [mediaType = ""] = (request.headers["content-type"] ?? "").split(";");
    if (mediaType.trim().toLowerCase() !== "application/json") problems.push("O1, O2: the Content-Type is not application/json");
    if (request.headers["content-encoding"] !== "gzip") problems.push("O4: the Content-Encoding is not gzip");
    if (!/^Lucidio\/[0-9A-Za-z.+-]+$/.test(request.headers["user-agent"] ?? "")) problems.push("O8: the User-Agent is not Lucidio/<version>");
    return problems;
  }
}
