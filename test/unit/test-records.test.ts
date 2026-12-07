import assert from "node:assert/strict";
import { test } from "node:test";
import { TestRecords } from "../../src/test-relay/tool-server/test-records.ts";

// The test records in the memory of the laptop part (plan of Phase 0 task 6, rule 6). All records are fake.

/** IDs that no record has. */
const unknownIds = ["R-0", "R-21", "r-1", "R1", "R-01", " R-1", "R-1 ", "", "constructor", "__proto__", "toString"];

test("a new instance has the records R-1 to R-20, each with a fixed fake title and the status open", () => {
  const records = new TestRecords();

  for (let number = 1; number <= 20; number++) {
    assert.deepEqual(records.lookup(`R-${number}`), { recordId: `R-${number}`, title: `Test record ${number}`, status: "open" });
  }
});

test("no other ID has a record: the ID must be the same, also in capital letters", () => {
  const records = new TestRecords();

  for (const recordId of unknownIds) {
    assert.equal(records.lookup(recordId), undefined, recordId);
  }
});

test("setStatus sets the status of the record, keeps its title, and gives the record as it was before the change", () => {
  const records = new TestRecords();

  const first = records.setStatus("R-3", "closed");
  assert.deepEqual(first, { recordId: "R-3", title: "Test record 3", status: "open" });
  assert.deepEqual(records.lookup("R-3"), { recordId: "R-3", title: "Test record 3", status: "closed" });
  assert.deepEqual(records.setStatus("R-3", "archived"), { recordId: "R-3", title: "Test record 3", status: "closed" });
  assert.deepEqual(records.lookup("R-3"), { recordId: "R-3", title: "Test record 3", status: "archived" });
  assert.equal(first?.status, "open", "A later change changed the record that setStatus gave before");
});

test("setStatus changes only the record with the ID, and gives the same status again when the status does not change", () => {
  const records = new TestRecords();

  records.setStatus("R-1", "closed");

  assert.deepEqual(records.setStatus("R-1", "closed"), { recordId: "R-1", title: "Test record 1", status: "closed" });
  for (let number = 2; number <= 20; number++) assert.equal(records.lookup(`R-${number}`)?.status, "open", `R-${number}`);
});

test("setStatus with an ID that no record has gives undefined, and adds no record", () => {
  const records = new TestRecords();

  for (const recordId of unknownIds) {
    assert.equal(records.setStatus(recordId, "closed"), undefined, recordId);
    assert.equal(records.lookup(recordId), undefined, recordId);
  }
});

test("each instance keeps its own records: after changes in one instance, a new instance has each record with the status open", () => {
  const changed = new TestRecords();
  for (let number = 1; number <= 20; number++) changed.setStatus(`R-${number}`, "archived");

  const fresh = new TestRecords();

  for (let number = 1; number <= 20; number++) {
    assert.equal(changed.lookup(`R-${number}`)?.status, "archived", `R-${number}`);
    assert.equal(fresh.lookup(`R-${number}`)?.status, "open", `R-${number}`);
  }
});
