import type { CaptureRecord, RecordBase } from "../audit-log/capture-record.ts";
import type { BodyLost, CaptureStop, LostCause } from "./network-event.ts";
import type { ErrorLinks } from "./request-failure.ts";

/** A gap line. */
type GapRecord = Extract<CaptureRecord, { type: "gap" }>;

/**
 * A gap line about a request that the reader cannot read (plan, rules 13 and
 * 14): its reason, and its message for people. The message is a fixed text.
 * It names field names and URL paths only, never a value from the traffic.
 */
export class RequestGap {
  /**
   * The gap line of a body that the tap could not get (plan, rule 14), for
   * each body and each cause of the loss (ticket ER22). The message tells the
   * cause, and only a timeout names a time. The line takes the place of the
   * lines that the reader cannot write without the body.
   */
  private static readonly lostBodies: Readonly<Record<BodyLost["body"], Readonly<Record<LostCause, RequestGap>>>> = {
    request: {
      timeout: new RequestGap("not-available", "The browser did not give the request body in 5 seconds."),
      browser: new RequestGap("not-available", "The browser did not give the request body."),
      encoding: new RequestGap("not-available", "The request body has a content encoding that the app cannot read."),
      size: new RequestGap("not-available", "The request body is larger than 16 MiB."),
    },
    response: {
      timeout: new RequestGap("not-available", "The browser did not give the response body in 5 seconds."),
      browser: new RequestGap("not-available", "The browser did not give the response body."),
      encoding: new RequestGap("not-available", "The response body has a content encoding that the app cannot read."),
      size: new RequestGap("not-available", "The response body is larger than 16 MiB."),
    },
  };

  constructor(
    private readonly reason: Exclude<GapRecord["reason"], "capture-stopped">,
    private readonly message: string,
  ) {}

  /** The gap line of a request body that the tap could not get, for `cause` (ticket ER22). */
  static lostRequest(cause: LostCause): RequestGap {
    return RequestGap.lostBodies.request[cause];
  }

  /** The gap line of a response body that the tap could not get, for `cause` (ticket ER22). */
  static lostResponse(cause: LostCause): RequestGap {
    return RequestGap.lostBodies.response[cause];
  }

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

  /**
   * The gap line of an answer stream with an event whose lines have more
   * characters than the limit of the app, `EventStreamParser.appLimit`
   * (ticket ER28, owner's decision of 17 December 2026). The reader stops
   * reading the response, and reads no later event of it.
   */
  static readonly tooLargeEvent = new RequestGap("unreadable-response", "An event of the answer stream is larger than 4 MiB.");
}

/**
 * A capture-stopped gap line (plan, rule 14): the capture stopped, so the
 * reader did not get all the events. Its message is a fixed text. The line
 * has no thread and no endpoint.
 */
export class StopGap {
  /** The gap line of each cause of a stop other than a quit. Its message names the cause. */
  private static readonly causes: Readonly<Record<Exclude<CaptureStop, "quit">, StopGap>> = {
    crash: new StopGap("The page crashed."),
    detach: new StopGap("The debugger of the page detached."),
    enable: new StopGap("The command Network.enable failed or did not end in 5 seconds."),
  };

  constructor(private readonly message: string) {}

  /**
   * The gap line that each reader writes when the capture stops for `cause`,
   * after the lines that it holds. A quit gives no gap line: undefined.
   */
  static of(cause: CaptureStop): StopGap | undefined {
    return cause === "quit" ? undefined : StopGap.causes[cause];
  }

  /** The gap line with the fields of `stamp`, and with the file ID when the gap is about an upload. */
  line(stamp: RecordBase, fileId?: string): GapRecord {
    return { ...stamp, type: "gap", reason: "capture-stopped", message: this.message, ...(fileId === undefined ? {} : { fileId }) };
  }
}
