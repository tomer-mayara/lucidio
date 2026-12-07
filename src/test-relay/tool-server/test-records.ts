/** The status of a test record (plan of Phase 0 task 6, rule 6). */
export type RecordStatus = "open" | "closed" | "archived";

/** One test record. Its data is fake. */
interface TestRecord {
  /** `R-1` to `R-20`. */
  readonly recordId: string;
  /** A fake title, for example `Test record 1`. */
  readonly title: string;
  /** The status of the record. Each record starts with `open`. */
  readonly status: RecordStatus;
}

/**
 * The test records in the memory of the laptop part (plan of Phase 0 task 6,
 * rule 6 and decision D4). Each new instance has the same records: `R-1` to
 * `R-20`, each with the fake title `Test record N` and the status `open`.
 * Each instance keeps its own changes. Thus each start of the laptop part
 * gives the same records, and a change stays only until the laptop part
 * stops. The records are not data of a person or of a company.
 */
export class TestRecords {
  /** The number of records. */
  private static readonly count = 20;

  /** Each record by its ID. */
  private readonly records = new Map<string, TestRecord>(
    Array.from({ length: TestRecords.count }, (_unused, index): [string, TestRecord] => {
      const recordId = `R-${index + 1}`;
      return [recordId, { recordId, title: `Test record ${index + 1}`, status: "open" }];
    }),
  );

  /** The record with this ID, or undefined when no record has it. The ID must be the same, also in capital letters: `r-1` is not `R-1`. */
  lookup(recordId: string): TestRecord | undefined {
    return this.records.get(recordId);
  }

  /**
   * Sets the status of the record with this ID, also when the record has
   * this status. Gives the record as it was before the change, or undefined,
   * with no change, when no record has the ID. The ID must be the same, as
   * for `lookup()`.
   */
  setStatus(recordId: string, status: RecordStatus): TestRecord | undefined {
    const old = this.records.get(recordId);
    if (old !== undefined) this.records.set(recordId, { ...old, status });
    return old;
  }
}
