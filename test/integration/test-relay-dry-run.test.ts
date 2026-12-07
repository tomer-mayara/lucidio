import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test, type TestContext } from "node:test";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";
import { DryRun, type DryRunExpectation } from "../fixtures/test-relay/dry-run.ts";
import { McpRequests } from "../fixtures/test-relay/mcp-requests.ts";
import { RecordingConsole } from "../fixtures/test-relay/recording-console.ts";
import { TestClient, type ClientExchange } from "../fixtures/test-relay/test-client.ts";
import { TestRelayRun } from "../fixtures/test-relay/test-relay-run.ts";

// The dry run of item 6 against the relay and the laptop part from dist/
// (plan of Phase 0 task 6, "Item 6: the relay on Render"). All values here
// are fake.

/** The longest time of a test that starts programs, in ms. Bun stops a test after 5 seconds by default. */
const programTimeout = 30_000;

/** A line of the dry run for one request: `<n> <label> <status> <ms> ms`. */
const requestLineForm = /^(\d+) ([a-z/_]+(?: [a-z_]+)?) (\S+) (\d+\.\d) ms$/;
/** The last line of the dry run. */
const summaryForm =
  /^Summary: (\d+) requests, (\d+) with the expected status\. Client time of the (\d+) lookup_record calls? between the two writes: median (\d+\.\d) ms, 90th percentile (\d+\.\d) ms, maximum (\d+\.\d) ms\.$/;

/** The label of a `lookup_record` call in a line of the dry run. */
const lookupLabel = "tools/call lookup_record";
/** The label of an `update_record_status` call in a line of the dry run. */
const writeLabel = "tools/call update_record_status";

/** What a dry run wrote and sent. */
interface DryRunOutput {
  /** True when each request got its expected status. */
  readonly passed: boolean;
  /** The lines that the dry run wrote, in their order. */
  readonly lines: readonly string[];
  /** Each request that got a reply, with its reply, in their order. */
  readonly exchanges: readonly ClientExchange[];
}

/** One line of the dry run for a request. */
interface RequestLine {
  readonly number: number;
  readonly label: string;
  readonly status: string;
  readonly ms: number;
}

/** The numbers of the summary line. */
interface Summary {
  readonly requests: number;
  readonly expected: number;
  readonly lookups: number;
  readonly median: number;
  readonly p90: number;
  readonly max: number;
}

/** Starts the relay from dist/, with no laptop part. The relay and each laptop part stop when the test ends. */
async function startRun(t: TestContext): Promise<TestRelayRun> {
  const run = await TestRelayRun.start();
  t.after(() => run.close());
  return run;
}

/** Runs the dry run against the relay at this address, with a new test client. Resolves with what it wrote and sent. */
async function dryRun(relay: URL, expectation: DryRunExpectation, lookups: number): Promise<DryRunOutput> {
  const client = new TestClient(relay);
  const output = new RecordingConsole();
  const passed = await new DryRun(client, output, { expectation, lookups }).run();
  return { passed, lines: output.lines, exchanges: client.exchanges };
}

/** The labels of the requests of a dry run with this number of lookups, in their order. */
function expectedLabels(lookups: number): string[] {
  const afterStart = ["tools/list", lookupLabel];
  return [
    "initialize",
    "notifications/initialized",
    ...afterStart,
    "server/discover",
    ...afterStart,
    writeLabel,
    ...Array.from({ length: lookups }, () => lookupLabel),
    writeLabel,
  ];
}

/** The lines of the requests: each line except the last. Fails when a line does not have the form of a request line. */
function requestLines({ lines }: DryRunOutput): RequestLine[] {
  return lines.slice(0, -1).map((line) => {
    const [, number = "", label = "", status = "", ms = ""] = requestLineForm.exec(line) ?? [];
    assert.notEqual(label, "", `The line "${line}" does not have the form of a request line`);
    return { number: Number(number), label, status, ms: Number(ms) };
  });
}

/** The numbers of the last line. Fails when the last line does not have the form of the summary. */
function summaryOf({ lines }: DryRunOutput): Summary {
  const last = lines.at(-1) ?? "";
  const match = summaryForm.exec(last);
  assert.ok(match, `The last line "${last}" does not have the form of the summary`);
  const [requests = NaN, expected = NaN, lookups = NaN, median = NaN, p90 = NaN, max = NaN] = match.slice(1).map(Number);
  return { requests, expected, lookups, median, p90, max };
}

/**
 * Fails when the lines do not give each request of a dry run with this
 * number of lookups, in their order, with these statuses, and a summary
 * that counts the requests with the expected status. The summary gives the
 * times of the lookups between the two writes.
 */
function assertLines(output: DryRunOutput, lookups: number, statuses: readonly string[], expected: number): void {
  const requests = requestLines(output);
  assert.deepEqual(
    requests.map(({ number }) => number),
    requests.map((_unused, index) => index + 1),
    "The lines do not number the requests from 1",
  );
  assert.deepEqual(
    requests.map(({ label }) => label),
    expectedLabels(lookups),
  );
  assert.deepEqual(
    requests.map(({ status }) => status),
    statuses,
  );
  const summary = summaryOf(output);
  assert.deepEqual([summary.requests, summary.expected, summary.lookups], [requests.length, expected, lookups]);
  const firstLookup = requests.findIndex(({ label }) => label === writeLabel) + 1;
  const lookupTimes = requests.slice(firstLookup, firstLookup + lookups).map(({ ms }) => ms);
  assert.ok(summary.median <= summary.p90 && summary.p90 <= summary.max, `The summary times are not in their order: ${output.lines.at(-1)}`);
  assert.equal(summary.max, Math.max(...lookupTimes), "The maximum is not the longest time of the lookups between the two writes");
}

/**
 * Fails when a line has a body, a header value, a `_meta` value, the link
 * key or the address of the relay. The labels have the method and the tool
 * name, thus the values of `Mcp-Method` and `Mcp-Name` do not count. No
 * message shows a value.
 */
function assertNoPrivateValue({ lines, exchanges }: DryRunOutput, relay: URL, hasLinkKey: (text: string) => boolean = () => false): void {
  const output = lines.join("\n");
  const bodies = exchanges.flatMap(({ request, reply }) => [request.body, reply.body]).filter((body) => body !== "");
  const { city, timezone } = McpRequests.userLocation;
  const values = {
    "the session ID": McpRequests.session,
    "the subject ID": McpRequests.subject,
    "the organization ID": McpRequests.organization,
    "the user agent": McpRequests.userAgent,
    "the city of the location": city,
    "the time zone of the location": timezone,
    "the name of the client": "lucidio-test-client",
    "the modern protocol version": "2026-07-28",
    "the legacy protocol version": "2025-11-25",
    "the value of the header Accept": "text/event-stream",
    "the address of the relay": relay.host,
  };
  for (const [what, value] of Object.entries(values)) assert.ok(!output.includes(value), `A line of the dry run has ${what}`);
  assert.ok(bodies.length > 0, "The dry run got no body");
  assert.ok(!bodies.some((body) => output.includes(body)), "A line of the dry run has a body");
  assert.ok(!hasLinkKey(output), "A line of the dry run has the link key");
}

/**
 * The structured content of the result of each `lookup_record` call of the
 * dry run, in their order. Only for a dry run in which each request got a
 * reply: then the requests of the lines and of the exchanges are the same.
 */
function lookupResults(output: DryRunOutput): unknown[] {
  const labels = requestLines(output).map(({ label }) => label);
  return output.exchanges.flatMap(({ reply }, index) => {
    if (labels[index] !== lookupLabel) return [];
    const message: unknown = JSON.parse(reply.body);
    const result: unknown = typeof message === "object" && message !== null && "result" in message ? message.result : undefined;
    return [typeof result === "object" && result !== null && "structuredContent" in result ? result.structuredContent : undefined];
  });
}

/** An address on this computer where nothing listens: the port of a server that has closed. */
async function closedAddress(): Promise<URL> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null, "The server has no TCP address");
  server.close();
  await once(server, "close");
  return new URL(`http://127.0.0.1:${address.port}/`);
}

/** How the program ended, and what it wrote. */
interface ProgramEnd {
  /** The exit code, or undefined when a signal stopped the program. */
  readonly code: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the dry run from dist/ with these arguments, with the runtime of the test, as a person does. */
function runProgram(args: readonly string[]): Promise<ProgramEnd> {
  const program = RepositoryFolder.path("dist", "test", "manual", "test-relay-dry-run.js");
  return new Promise((resolve) => {
    execFile(process.execPath, [program, ...args], (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === "number" ? error.code : undefined;
      resolve({ code, stdout, stderr });
    });
  });
}

test(
  "with a linked laptop part, each request of the dry run gets 200, or 202 for the notification, and a second dry run gets the same results",
  { timeout: programTimeout },
  async (t) => {
    const run = await startRun(t);
    await run.linkLaptop();
    const lookups = 20;
    const statuses = expectedLabels(lookups).map((label) => (label === "notifications/initialized" ? "202" : "200"));

    const first = await dryRun(run.relayUrl, "linked", lookups);
    const second = await dryRun(run.relayUrl, "linked", lookups);

    for (const output of [first, second]) {
      assert.equal(output.passed, true, `The dry run failed: [${output.lines.join(" | ")}]. ${run.report}`);
      assertLines(output, lookups, statuses, statuses.length);
      assert.match(output.lines.at(-1) ?? "", /^Summary: 29 requests, 29 with the expected status\. Client time of the 20 lookup_record calls between /);
      assertNoPrivateValue(output, run.relayUrl, (text) => run.hasLinkKey(text));
    }
    // The write sets R-1 to closed, and the last write sets it back to open. Thus the second dry run starts from the same state.
    const open = { recordId: "R-1", title: "Test record 1", status: "open" };
    const closed = { ...open, status: "closed" };
    assert.deepEqual(lookupResults(first), [open, open, ...Array.from({ length: lookups }, () => closed)]);
    assert.deepEqual(lookupResults(second), lookupResults(first));
  },
);

test("with no laptop part, each request of the dry run gets 503, and the dry run with --expect unlinked passes", { timeout: programTimeout }, async (t) => {
  const run = await startRun(t);
  const lookups = 3;
  const statuses = expectedLabels(lookups).map(() => "503");

  const output = await dryRun(run.relayUrl, "unlinked", lookups);

  assert.equal(output.passed, true, `The dry run failed: [${output.lines.join(" | ")}]. ${run.report}`);
  assertLines(output, lookups, statuses, statuses.length);
  assertNoPrivateValue(output, run.relayUrl, (text) => run.hasLinkKey(text));
});

test("with no laptop part, the dry run with --expect linked fails", { timeout: programTimeout }, async (t) => {
  const run = await startRun(t);
  const lookups = 2;
  const statuses = expectedLabels(lookups).map(() => "503");

  const output = await dryRun(run.relayUrl, "linked", lookups);

  assert.equal(output.passed, false, "The dry run passed with no laptop part");
  assertLines(output, lookups, statuses, 0);
  assertNoPrivateValue(output, run.relayUrl, (text) => run.hasLinkKey(text));
});

test("when nothing listens at the address, each request gets the error code of the runtime as its status, the dry run fails, and no line has the address", async () => {
  const relay = await closedAddress();
  const lookups = 1;

  const output = await dryRun(relay, "unlinked", lookups);

  assert.equal(output.passed, false, "The dry run passed with no relay");
  const statuses = requestLines(output).map(({ status }) => status);
  // "failed" also has the form of an error code, but it is the fallback when the runtime gives no code.
  assert.ok(
    statuses.every((status) => /^[A-Za-z][A-Za-z0-9_]*$/.test(status) && status !== "failed"),
    `A request with no reply has a status that is not an error code of the runtime: ${statuses.join(" ")}`,
  );
  assertLines(output, lookups, statuses, 0);
  assert.match(output.lines.at(-1) ?? "", / the 1 lookup_record call between /);
  assert.ok(!output.lines.join("\n").includes(relay.host), "A line of the dry run has the address");
});

test(
  "the program writes the lines to stdout, and ends with exit code 0 when each request got its expected status, 1 when not, and 2 with the usage after a wrong argument",
  { timeout: programTimeout },
  async (t) => {
    const run = await startRun(t);
    const address = run.relayUrl.href;

    const wrong = await runProgram([address, "--expect", "maybe"]);
    const failed = await runProgram([address, "--lookups", "1"]);
    await run.linkLaptop();
    const passed = await runProgram([address, "--lookups", "1"]);

    assert.deepEqual([wrong.code, wrong.stdout], [2, ""], `The wrong argument did not end with exit code 2 and no output: ${wrong.stderr}`);
    assert.match(wrong.stderr, /--expect/);
    assert.match(wrong.stderr, /^Usage: /m);
    for (const [end, code] of [
      [failed, 1],
      [passed, 0],
    ] as const) {
      assert.deepEqual([end.code, end.stderr], [code, ""], `The dry run did not end with exit code ${code} and no error output: ${end.stdout}`);
      const lines = end.stdout.split("\n");
      assert.equal(lines.pop(), "", "The output does not end with a line end");
      assert.equal(lines.length, expectedLabels(1).length + 1);
      assert.match(lines.at(-1) ?? "", summaryForm);
    }
    for (const end of [wrong, failed, passed]) assert.ok(!`${end.stdout}${end.stderr}`.includes(run.relayUrl.host), "The program wrote the address of the relay");
  },
);
