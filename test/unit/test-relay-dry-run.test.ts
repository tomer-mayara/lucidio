import assert from "node:assert/strict";
import { test } from "node:test";
import { TimeSummary } from "../fixtures/test-relay/dry-run.ts";
import { DryRunSettings } from "../fixtures/test-relay/dry-run-settings.ts";

// The arguments of the dry run of item 6, and the summary of its times (plan
// of Phase 0 task 6, "Item 6: the relay on Render"). All values here are fake.

const relay = "https://relay.example.com/";

/** Checks that the arguments are refused with a message that names `what`, and that the message does not have the relay address. */
function assertRefused(args: readonly string[], what: RegExp): void {
  assert.throws(
    () => DryRunSettings.read(args),
    (error: unknown) => error instanceof Error && what.test(error.message) && !error.message.includes("relay.example.com"),
    `The arguments [${args.join(" ")}] were not refused with a message about ${String(what)}`,
  );
}

test("the dry run reads the relay address, and by default expects a linked laptop part and makes 20 lookups", () => {
  const settings = DryRunSettings.read([relay]);

  assert.equal(settings.relay.href, relay);
  assert.equal(settings.expectation, "linked");
  assert.equal(settings.lookups, 20);
});

test("the dry run reads --expect and --lookups before or after the address, also in the form --name=value", () => {
  const spaced = DryRunSettings.read([relay, "--expect", "unlinked", "--lookups", "5"]);
  const joined = DryRunSettings.read(["--lookups=100", "--expect=linked", "http://127.0.0.1:8080"]);

  assert.deepEqual([spaced.relay.href, spaced.expectation, spaced.lookups], [relay, "unlinked", 5]);
  assert.deepEqual([joined.relay.href, joined.expectation, joined.lookups], ["http://127.0.0.1:8080/", "linked", 100]);
});

test("the relay address is necessary, and must be one http or https address with no user and no password", () => {
  for (const args of [[], [""], ["relay.example.com"], ["wss://relay.example.com/"], ["ftp://relay.example.com/"], [relay, "https://relay.example.com/mcp"]]) {
    assertRefused(args, /relay address/);
  }
  for (const address of ["https://user@relay.example.com/", "https://user:secret@relay.example.com/"]) {
    assertRefused([address], /no user and no password/);
  }
});

test("--expect must be linked or unlinked", () => {
  for (const value of ["", "maybe", "LINKED", "linked "]) assertRefused([relay, "--expect", value], /--expect/);
});

test("--lookups must be a whole number from 1 to 100", () => {
  assert.equal(DryRunSettings.read([relay, "--lookups", "1"]).lookups, 1);
  for (const value of ["", "0", "101", "-1", "1.5", "1e2", "0x10", " 5", "twenty"]) assertRefused([relay, "--lookups", value], /--lookups/);
});

test("an unknown option, or an option with no value, is refused", () => {
  for (const args of [[relay, "--fast"], [relay, "-e", "linked"], [relay, "--help"], [relay, "--expect"], [relay, "--lookups", "--expect", "linked"]]) {
    assertRefused(args, /option/);
  }
});

test("the usage names the address and the two options, and has no real relay address", () => {
  assert.match(DryRunSettings.usage, /^Usage: node dist\/test\/manual\/test-relay-dry-run\.js <relay address> \[--expect linked\|unlinked\] \[--lookups <1 to 100>\]$/);
});

test("the summary of times gives the median, the 90th percentile and the maximum, with 1 decimal", () => {
  const oneToTwenty = Array.from({ length: 20 }, (_unused, index) => 20 - index);

  assert.equal(TimeSummary.of(oneToTwenty).text(), "median 10.5 ms, 90th percentile 18.1 ms, maximum 20.0 ms");
  assert.equal(TimeSummary.of([4.04, 1, 3, 2]).text(), "median 2.5 ms, 90th percentile 3.7 ms, maximum 4.0 ms");
  assert.equal(TimeSummary.of([7.26]).text(), "median 7.3 ms, 90th percentile 7.3 ms, maximum 7.3 ms");
});

test("a percentile is the linear interpolation between the two closest ranks", () => {
  // With 11 times, the 90th percentile is at the rank 9 of 0 to 10: no interpolation. With 3 times, it is at 1.8 of 0 to 2.
  assert.equal(TimeSummary.of([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]).text(), "median 50.0 ms, 90th percentile 90.0 ms, maximum 100.0 ms");
  assert.equal(TimeSummary.of([10, 30, 20]).text(), "median 20.0 ms, 90th percentile 28.0 ms, maximum 30.0 ms");
});

test("a summary needs one time or more", () => {
  assert.throws(() => TimeSummary.of([]), /one time or more/);
});
