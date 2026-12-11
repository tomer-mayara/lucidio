import type { CaptureRecord, Product, RecordBase, RecordSink, SeqCounter } from "../audit-log/capture-record.ts";

/**
 * Gives each line its time, seq, product and user when its event occurs, and
 * writes the lines. The seq comes from `sequence`, the counter of the app.
 * The reader gives the ID of its product, as a value (plan of more AI
 * products, "The parts").
 */
export class LineWriter {
  private static readonly unknownUser = "unknown";

  private user = LineWriter.unknownUser;

  constructor(
    private readonly sink: RecordSink,
    private readonly sequence: SeqCounter,
    /** The ID of the AI product on each line. */
    private readonly product: Product,
  ) {}

  /** The email of the account. An empty email gives "unknown". */
  setUser(email: string): void {
    this.user = email === "" ? LineWriter.unknownUser : email;
  }

  /** The fields of a line whose event occurs now, at `time`. The line takes the next seq of the counter now. */
  stamp(time: string): RecordBase {
    return { formatVersion: 2, time, seq: this.sequence.next(), product: this.product, source: "browser", user: this.user };
  }

  write(record: CaptureRecord): void {
    this.sink.write(record);
  }
}
