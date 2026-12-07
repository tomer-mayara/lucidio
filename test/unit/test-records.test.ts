import assert from "node:assert/strict";
import { test } from "node:test";
import { TestRecords } from "../../src/test-relay/tool-server/test-records.ts";

// The test records in the memory of the laptop part (plan of Phase 0 task 6, rule 6). All records are fake.

test("a new instance has the records R-1 to R-20, each with a fixed fake title and the status open", () => {
  const records = new TestRecords();

  for (let number = 1; number <= 20; number++) {
    assert.deepEqual(records.lookup(`R-${number}`), { recordId: `R-${number}`, title: `Test record ${number}`, status: "open" });
  }
});

test("no other ID has a record: the ID must be the same, also in capital letters", () => {
  const records = new TestRecords();

  for (const recordId of ["R-0", "R-21", "r-1", "R1", "R-01", " R-1", "R-1 ", "", "constructor", "__proto__", "toString"]) {
    assert.equal(records.lookup(recordId), undefined, recordId);
  }
});
