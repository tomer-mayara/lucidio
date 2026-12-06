import type { CaptureRecord, RecordBase } from "../audit-log/capture-record.ts";

/** An error line. */
type ErrorRecord = Extract<CaptureRecord, { type: "error" }>;

/** The category of a failed request. The user-stopped category is not a failed request. */
type FailureCategory = Exclude<ErrorRecord["category"], "user-stopped">;

/** What links the error line of a request to other lines, when the reader knows it. */
export interface ErrorLinks {
  /** The thread of the request. */
  readonly threadId?: string | undefined;
  /** The thread of the turn that started a subagent, for the app's own request for the final response of the subagent. `threadId` is then the thread of the subagent. */
  readonly parentThreadId?: string | undefined;
  /** The AI product's ID of the file of an upload request. */
  readonly fileId?: string | undefined;
}

/**
 * Why a request failed (plan, rule 11): a request that a reader reads, or a
 * request that the app sends itself. The AI product answered with an HTTP
 * status from 400 to 599, or the connection failed. The page's own abort of
 * a request that a reader reads is not a failure (see `ofErrorText()`).
 */
export class RequestFailure {
  /** The browser's error text when the page aborts a request, for example after the end of an answer, or at a reload. */
  private static readonly aborted = "net::ERR_ABORTED";

  private constructor(
    private readonly category: FailureCategory,
    /** The HTTP status, or the browser's error text. */
    private readonly cause: { readonly httpStatus: number } | { readonly detail: string } | undefined,
  ) {}

  /** The failure of a response with this HTTP status. Undefined for a status that is not from 400 to 599. */
  static ofStatus(status: number): RequestFailure | undefined {
    if (!Number.isInteger(status) || status < 400 || status > 599) return undefined;
    return new RequestFailure(RequestFailure.categoryOf(status), { httpStatus: status });
  }

  /**
   * The failure of a request whose connection failed, with this error text
   * of the browser. The category is network. A text that is empty or has
   * only white space gives no detail. Another text is the detail, with no
   * change. The page cannot abort the app's own request. Thus each failed
   * connection of that request gives this failure, also with the text
   * net::ERR_ABORTED.
   */
  static ofFailedConnection(errorText: string): RequestFailure {
    return new RequestFailure("network", errorText.trim() === "" ? undefined : { detail: errorText });
  }

  /**
   * The failure of a request that a reader reads, when the request ended
   * with this error text of the browser: the connection failed (see
   * `ofFailedConnection()`). Undefined when the page aborted the request.
   */
  static ofErrorText(errorText: string): RequestFailure | undefined {
    return errorText === RequestFailure.aborted ? undefined : RequestFailure.ofFailedConnection(errorText);
  }

  /** The error line of the failure of the request `endpoint`, with the fields of `stamp`, and with the links that the reader knows. */
  line(stamp: RecordBase, endpoint: string, { threadId, parentThreadId, fileId }: ErrorLinks): ErrorRecord {
    return {
      ...stamp,
      type: "error",
      ...(threadId === undefined ? {} : { threadId }),
      ...(parentThreadId === undefined ? {} : { parentThreadId }),
      category: this.category,
      endpoint,
      ...this.cause,
      ...(fileId === undefined ? {} : { fileId }),
    };
  }

  /** The category of an HTTP status from 400 to 599. */
  private static categoryOf(status: number): FailureCategory {
    if (status === 401 || status === 403) return "auth";
    if (status === 429) return "rate-limit";
    return status >= 500 ? "server" : "other";
  }
}
