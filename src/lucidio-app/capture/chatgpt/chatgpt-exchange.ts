import type { CaptureRecord, RecordBase, RecordSink, SeqCounter } from "../../audit-log/capture-record.ts";
import type { ErrorLinks } from "../request-failure.ts";

/**
 * Gives each line its time, seq and user when its event occurs, and writes
 * the lines. The seq comes from `sequence`, the counter of the app.
 */
export class LineWriter {
  private static readonly unknownUser = "unknown";

  private user = LineWriter.unknownUser;

  constructor(
    private readonly sink: RecordSink,
    private readonly sequence: SeqCounter,
  ) {}

  /** The email of the account. An empty email gives "unknown". */
  setUser(email: string): void {
    this.user = email === "" ? LineWriter.unknownUser : email;
  }

  /** The fields of a line whose event occurs now, at `time`. The line takes the next seq of the counter now. */
  stamp(time: string): RecordBase {
    return { formatVersion: 2, time, seq: this.sequence.next(), product: "chatgpt-webapp", source: "browser", user: this.user };
  }

  write(record: CaptureRecord): void {
    this.sink.write(record);
  }
}

/** The HTTP status and the media type of a response. */
export class ResponseHead {
  private static readonly eventStreamType = "text/event-stream";
  /** The statuses of a redirect. The browser follows only these. */
  private static readonly redirects: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

  constructor(
    private readonly status: number,
    /** The media type, for example "text/event-stream". */
    private readonly contentType: string,
  ) {}

  /**
   * True for a redirect: the status 301, 302, 303, 307 or 308. Another
   * status from 300 to 399, for example 304 Not Modified, is a normal
   * response.
   */
  get isRedirect(): boolean {
    return ResponseHead.redirects.has(this.status);
  }

  /** True for a status from 200 to 299. */
  get succeeded(): boolean {
    return this.status >= 200 && this.status <= 299;
  }

  /** True when the media type is text/event-stream. Its parameters, for example the charset, do not count. */
  get isEventStream(): boolean {
    const [mediaType = ""] = this.contentType.split(";");
    return mediaType.trim().toLowerCase() === ResponseHead.eventStreamType;
  }
}

/**
 * One request that the reader reads, from the request to its end. The links
 * that it knows go on the error line of the request, if the request fails.
 */
export interface Exchange extends ErrorLinks {
  /**
   * True when a later failure of the request loses no data, so the failure
   * gives no error line. For example, the answer is complete, or it
   * continues on another connection. Absent means false.
   */
  readonly failureLosesNoData?: boolean;
  /** The response started at `time`. Its status is not an HTTP error and not a redirect: the reader ends the request for these. */
  response(time: string, head: ResponseHead): void;
  /** Takes the next piece of the response body. */
  data(time: string, text: string): void;
  /** The response body is complete at `time`. */
  finished(time: string): void;
  /**
   * The request ended at `time` with no complete response: it failed, or the
   * page aborted it. The exchange gets no more events. When the request
   * failed, the reader writes the error line after this call, unless the
   * failure loses no data (see `failureLosesNoData`).
   */
  failed(time: string): void;
  /**
   * The request got a redirect at `time`. This ends the request, and the
   * exchange gets no more events. A redirect is never an error. The request
   * to the new address is a new request.
   */
  redirected(time: string): void;
  /**
   * The tap could not get the response body, at `time`. No data of the
   * response comes. The end of the request comes as usual.
   */
  responseLost(time: string): void;
  /**
   * The capture stopped at `time`. The exchange gets no more events. It
   * writes the lines that it holds (plan, rule 14).
   */
  captureStopped(time: string): void;
}

/** A gap line. */
type GapRecord = Extract<CaptureRecord, { type: "gap" }>;

/**
 * A gap line about a request that the reader cannot read (plan, rules 13 and
 * 14): its reason, and its message for people. The message is a fixed text.
 * It names field names and URL paths only, never a value from the traffic.
 */
export class RequestGap {
  /**
   * The gap lines of a body that the tap could not get (plan, rule 14): its
   * CDP command failed or did not end in 5 seconds. The line takes the place
   * of the lines that the reader cannot write without the body.
   */
  static readonly lostRequest = new RequestGap("not-available", "The browser did not give the request body in 5 seconds.");
  static readonly lostResponse = new RequestGap("not-available", "The browser did not give the response body in 5 seconds.");

  constructor(
    private readonly reason: Exclude<GapRecord["reason"], "capture-stopped">,
    private readonly message: string,
  ) {}

  /** The gap line about the request `endpoint`, with the fields of `stamp`, and with the thread ID and the file ID when the reader knows them. */
  line(stamp: RecordBase, endpoint: string, { threadId, fileId }: Pick<ErrorLinks, "threadId" | "fileId"> = {}): GapRecord {
    return {
      ...stamp,
      type: "gap",
      reason: this.reason,
      message: this.message,
      ...(threadId === undefined ? {} : { threadId }),
      endpoint,
      ...(fileId === undefined ? {} : { fileId }),
    };
  }
}

/**
 * A capture-stopped gap line (plan, rule 14): the capture stopped, so the
 * reader did not get all the events. Its message is a fixed text. The line
 * has no thread and no endpoint.
 */
export class StopGap {
  constructor(private readonly message: string) {}

  /** The gap line with the fields of `stamp`, and with the file ID when the gap is about an upload. */
  line(stamp: RecordBase, fileId?: string): GapRecord {
    return { ...stamp, type: "gap", reason: "capture-stopped", message: this.message, ...(fileId === undefined ? {} : { fileId }) };
  }
}

/**
 * A request whose response the reader ignores. Examples are the stop
 * request, the PUT of an upload, and a request whose body the reader cannot
 * read or did not get. It gives only the links of its error line.
 */
export class LinkedRequest implements Exchange {
  readonly threadId: string | undefined;
  readonly fileId: string | undefined;

  constructor({ threadId, fileId }: ErrorLinks) {
    this.threadId = threadId;
    this.fileId = fileId;
  }

  response(): void {}

  data(): void {}

  finished(): void {}

  failed(): void {}

  redirected(): void {}

  /** A request that the reader cannot read already has its gap line, so a lost response body gives no second gap line. */
  responseLost(): void {}

  captureStopped(): void {}
}

/**
 * A POST to an address on the origin of the AI product that the reader does
 * not know. The reader names it with no body, only to find an answer at an
 * unknown address (plan, rule 13). A response with a status from 200 to 299
 * that is an event stream gives an unknown-request gap line, at the time of
 * the response, with no thread ID. Such a request never gives an error line.
 */
export class UnknownRequest implements Exchange {
  private static readonly gap = new RequestGap("unknown-request", "The response is an event stream, but the app does not read this address.");

  constructor(
    /** The method, the origin and the path of the request. */
    private readonly endpoint: string,
    private readonly lines: LineWriter,
  ) {}

  response(time: string, head: ResponseHead): void {
    if (head.succeeded && head.isEventStream) this.lines.write(UnknownRequest.gap.line(this.lines.stamp(time), this.endpoint));
  }

  data(): void {}

  finished(): void {}

  failed(): void {}

  redirected(): void {}

  /** The reader names no body of an unknown request, so the tap loses none. */
  responseLost(): void {}

  captureStopped(): void {}
}
