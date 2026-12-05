import type { CaptureRecord, RecordBase, RecordSink } from "../../audit-log/capture-record.ts";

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

/** One request that the reader reads, from the request to its end. */
export interface Exchange {
  /** Takes the next piece of the response body. */
  data(time: string, text: string): void;
  /** The response body is complete at `time`. */
  finished(time: string): void;
  /** The request failed, or the page aborted it, at `time`. */
  failed(time: string): void;
}
