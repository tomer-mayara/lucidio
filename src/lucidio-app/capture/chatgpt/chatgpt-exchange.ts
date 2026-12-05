import type { CaptureRecord, RecordBase, RecordSink } from "../../audit-log/capture-record.ts";
import type { ErrorLinks } from "../request-failure.ts";

/** Gives each line its time, seq and user when its event occurs, and writes the lines. */
export class LineWriter {
  private static readonly unknownUser = "unknown";

  private seq = 0;
  private user = LineWriter.unknownUser;

  constructor(private readonly sink: RecordSink) {}

  /** The email of the account. An empty email gives "unknown". */
  setUser(email: string): void {
    this.user = email === "" ? LineWriter.unknownUser : email;
  }

  /** The fields of a line whose event occurs now, at `time`. */
  stamp(time: string): RecordBase {
    this.seq += 1;
    return { formatVersion: 1, time, seq: this.seq, product: "chatgpt", user: this.user };
  }

  write(record: CaptureRecord): void {
    this.sink.write(record);
  }
}

/**
 * One request that the reader reads, from the request to its end. The links
 * that it knows go on the error line of the request, if the request fails.
 */
export interface Exchange extends ErrorLinks {
  /** Takes the next piece of the response body. */
  data(time: string, text: string): void;
  /** The response body is complete at `time`. */
  finished(time: string): void;
  /**
   * The request ended at `time` with no complete response: it failed, or the
   * page aborted it. The exchange gets no more events. When the request
   * failed, the reader writes the error line after this call.
   */
  failed(time: string): void;
}

/**
 * A request whose response body the reader does not read, for example the
 * stop request or the PUT of an upload. It gives only the links of its error
 * line.
 */
export class LinkedRequest implements Exchange {
  readonly threadId: string | undefined;
  readonly fileId: string | undefined;

  constructor({ threadId, fileId }: ErrorLinks) {
    this.threadId = threadId;
    this.fileId = fileId;
  }

  data(): void {}

  finished(): void {}

  failed(): void {}
}
