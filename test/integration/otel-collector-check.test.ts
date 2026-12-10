import assert from "node:assert/strict";
import { test } from "node:test";
import { CollectorCheck } from "../fixtures/otel-collector/collector-check.ts";
import { FakeCollector } from "../fixtures/otel-collector/fake-collector.ts";

// The whole manual check with the OpenTelemetry Collector (plan of the policy file and the OTEL records,
// item 7), with no Docker: a fake acts as the docker command line and as the Collector. The send buffer,
// the sender, the exporter and the transport are real. A person runs the check with the real Collector.

/** The first attribute `user.email` of a record, in the JSON of the exporter, with the comma after it. */
const firstEmail = '{"key":"user.email","value":{"stringValue":"alex@example.com"}},';

/** Runs the check against the fake, and gives the result and the lines of the report. */
async function runCheck(collector: FakeCollector, timeoutMs = 10_000): Promise<{ passed: boolean; lines: string[] }> {
  const lines: string[] = [];
  const check = new CollectorCheck({ docker: collector, console: { line: (text) => lines.push(text) }, timeoutMs, appVersion: "0.1.0", signal: new AbortController().signal });
  return { passed: await check.run(), lines };
}

/** The result and the name of each check, for example `PASS start`, and the summary. */
function results(lines: readonly string[]): string[] {
  return lines.map((line) => /^[0-9]+\. (PASS|FAIL) ([a-z-]+):/.exec(line)?.slice(1).join(" ") ?? line);
}

test("the check passes against a Collector that keeps each record as it got it, and removes its container", async () => {
  const collector = new FakeCollector();

  const { passed, lines } = await runCheck(collector);

  assert.deepEqual(results(lines), [
    ...["start", "buffer", "send", "answers", "wrong-key", "stop", "keep", "resume", "file", "otlp"].map((name) => `PASS ${name}`),
    ...["order", "time", "severity", "attributes", "resource", "scope", "no-key", "cleanup"].map((name) => `PASS ${name}`),
    "Summary: 18 checks, 18 passed.",
  ]);
  assert.equal(passed, true);
  assert.equal(collector.containerCount, 0);
});

test("the check fails when the Collector changes a record, and gives the record", async () => {
  const collector = new FakeCollector((json, number) => (number === 1 ? json.replace(firstEmail, "") : json));

  const { passed, lines } = await runCheck(collector);

  assert.equal(passed, false);
  assert.match(lines.find((line) => line.includes(" attributes: ")) ?? "", /^[0-9]+\. FAIL attributes: .* 1 problem: record 21: the attributes are \{"lucidio\.type":"file-upload","lucidio\.product":"chatgpt-webapp"\}, not /);
  assert.equal(lines.at(-1), "Summary: 18 checks, 17 passed.");
});

test("a Collector that does not answer stops the check, and the check removes its container", async () => {
  const collector = new FakeCollector(undefined, false);

  const { passed, lines } = await runCheck(collector, 300);

  assert.equal(passed, false);
  assert.deepEqual(results(lines), ["FAIL start", "PASS cleanup", "Summary: 2 checks, 1 passed. The check stopped after a failure."]);
  assert.match(lines[0] ?? "", /did not answer at http:\/\/127\.0\.0\.1:1\/v1\/logs in 0\.3 s/);
  assert.equal(collector.containerCount, 0);
});
