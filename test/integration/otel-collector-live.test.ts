import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { BufferedEventLog } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { OtelSender } from "../../src/lucidio-app/audit-log/otel-sender.ts";
import { OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { FetchLogTransport } from "../fixtures/fetch-log-transport.ts";
import { FakeCollector } from "../fixtures/otel-collector/fake-collector.ts";
import { LiveCollector, type LiveConsole } from "../fixtures/otel-collector/live-collector.ts";
import { LocalPort } from "../fixtures/otel-collector/local-port.ts";
import { Poll } from "../fixtures/poll.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The whole live helper of item 8 (plan of the policy file and the OTEL records, item 8), with no Docker: a
// fake acts as the docker command line and as the Collector. The send buffer, the sender, the exporter and
// the transport of the app are real, and send lines with texts that the helper must never write. The
// owner runs the helper with the real Collector.

const name = "lucidio-collector-live";
/** The line types that the test writes. */
type LineType = "prompt" | "response" | "thinking";
/** Texts in the lines of the app that the helper must never write. */
const secrets = ["Secret prompt about the salary", "Secret answer about the salary", "Secret note of the scratch pad", "secret.person@example.com"] as const;

/** What the helper wrote: each line, and each error. */
class HelperOutput implements LiveConsole {
  readonly lines: string[] = [];
  readonly errors: string[] = [];

  line(text: string): void {
    this.lines.push(text);
  }

  error(text: string): void {
    this.errors.push(text);
  }

  /** The lines of the records: each starts with the time of its line. */
  get records(): string[] {
    return this.lines.filter((line) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(line));
  }

  /** Waits until a line matches the pattern. */
  async waitFor(pattern: RegExp): Promise<string> {
    return Poll.until(`line that matches ${String(pattern)}`, () => this.lines.find((line) => pattern.test(line)));
  }

  /** Waits until the helper wrote `count` record lines. */
  async waitForRecords(count: number): Promise<string[]> {
    return Poll.until(`${count} record lines`, () => (this.records.length >= count ? this.records : undefined));
  }
}

/** A free port of 127.0.0.1. */
async function freePort(): Promise<number> {
  const server = await listen("127.0.0.1", 0);
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  assert.ok(address !== null && typeof address === "object");
  return address.port;
}

/** A server that listens on the address. */
async function listen(host: string, port: number): Promise<Server> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  return server;
}

/** Starts the helper with the fake, on a free port, in a temporary folder. The signal stops it. */
async function startHelper(t: TestContext) {
  const collector = new FakeCollector();
  const port = await freePort();
  const output = new HelperOutput();
  const stop = new AbortController();
  const parent = TemporaryFolder.create(t);
  const helper = new LiveCollector({ docker: collector, console: output, port, signal: stop.signal, readIntervalMs: 50, temporaryParent: parent });
  const exitCode = helper.run();
  t.after(async () => {
    stop.abort();
    await exitCode;
  });
  return { port, output, stop, parent, exitCode, collector };
}

/**
 * The parts of the app that send the lines, as main.ts wires them, with the
 * key of the policy file of the live check. The lines go to the helper's
 * Collector through the fetch of the runtime.
 */
function startApp(t: TestContext, port: number): (type: LineType) => void {
  const sequence = new RecordSequence();
  const log = BufferedEventLog.open(TemporaryFolder.create(t), { id: randomUUID(), start: new Date(), appVersion: "0.1.0" }, sequence);
  const exporter = new OtlpLogExporter(new FetchLogTransport(), "0.1.0");
  const sender = new OtelSender(log, exporter, () => undefined, { sendIntervalMs: 20, longestWaitMs: 100 });
  // The policy keeps the text, so that the lines go to the Collector with the texts that the helper must never write.
  const keepsText = true;
  sender.use({ logsEndpoint: `http://127.0.0.1:${port}/v1/logs`, headers: { Authorization: `Bearer ${LiveCollector.key}` } }, keepsText);
  sender.start();
  t.after(async () => {
    sender.stop();
    await log.close();
  });
  return (type: LineType): void => {
    const base = { formatVersion: 2, time: new Date().toISOString(), seq: sequence.next(), product: "chatgpt-webapp", source: "browser", user: secrets[3], threadId: "t1" } as const;
    const lines: Readonly<Record<LineType, CaptureRecord>> = {
      prompt: { ...base, type: "prompt", model: "gpt-6-2", text: secrets[0], policy: { decision: "permit", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" } },
      response: { ...base, type: "response", text: secrets[1], complete: true },
      thinking: { ...base, type: "thinking", kind: "note", text: secrets[2] },
    };
    log.write(lines[type]);
  };
}

test("the helper shows each record with no text, keeps running while the Collector is paused, and gives the summary when it stops", async (t) => {
  const { port, output, stop, parent, exitCode, collector } = await startHelper(t);
  await output.waitFor(/^The Collector listens at /);
  const write = startApp(t, port);

  write("prompt");
  write("thinking");
  write("response");
  await output.waitForRecords(3);
  // While the helper runs, only the owner can open the temporary folder with the copies of the records.
  const [runFolder = ""] = readdirSync(parent);
  assert.equal(statSync(join(parent, runFolder)).mode & 0o777, 0o700);

  await collector.run(["pause", name]);
  await output.waitFor(/^The helper cannot read the Collector: the container is paused/);
  // The app sends during the pause. The paused Collector holds the request, and gives no answer.
  write("prompt");
  write("response");
  await Poll.until("request held by the paused Collector", () => (collector.heldRequests > 0 ? true : undefined));
  assert.equal(output.records.length, 3);
  await collector.run(["unpause", name]);
  await output.waitFor(/^The helper can read the Collector again\.$/);
  await output.waitForRecords(5);

  stop.abort(new Error("The helper got SIGINT."));
  assert.equal(await exitCode, 0);

  assert.deepEqual(
    output.records.map((line) => line.replace(/^\S+ {2}run \S+/, "<time>  run <run>")),
    [
      "<time>  run <run>  seq 1  prompt  INFO  model: gpt-6-2  decision: permit  rule: finance-chatgpt-models  policyId: finance-2026-12-07  user: known",
      "<time>  run <run>  seq 2  thinking  INFO  user: known",
      "<time>  run <run>  seq 3  response  INFO  user: known",
      "<time>  run <run>  seq 4  prompt  INFO  model: gpt-6-2  decision: permit  rule: finance-chatgpt-models  policyId: finance-2026-12-07  user: known",
      "<time>  run <run>  seq 5  response  INFO  user: known",
    ],
  );
  assert.equal(output.lines.filter((line) => line.startsWith("The helper cannot read the Collector")).length, 1);
  assert.equal(output.lines.filter((line) => line.startsWith("The helper can read the Collector again")).length, 1);
  assert.ok(output.lines.includes("  Find lost lines: seq 1 to 5, no hole. Holes with no gap line: 0. Lines that came two times or more: 0."), output.lines.join("\n"));
  assert.ok(output.lines.includes("  Records by type: prompt 2, response 2, thinking 1."), output.lines.join("\n"));
  assert.equal(output.lines.at(-1), `The container ${name} is removed, and the temporary folder is deleted.`);
  for (const text of [...output.lines, ...output.errors]) for (const secret of secrets) assert.equal(text.includes(secret), false, `The helper wrote a secret: ${text}`);
  assert.deepEqual(output.errors, []);
  assert.equal(collector.containerCount, 0);
  assert.deepEqual(readdirSync(parent), []);
});

test("at the start, the helper gives the address and the fields of the policy file, and how to pause and to stop the Collector", async (t) => {
  const { port, output } = await startHelper(t);

  await output.waitFor(/^To stop: /);

  const start = output.lines.slice(0, output.lines.findIndex((line) => line.startsWith("To stop: ")) + 1);
  assert.deepEqual(start, [
    "Lucidio: the live Collector of item 8 (plan of the policy file and the OTEL records).",
    "The image of the Collector: otel/opentelemetry-collector-contrib:0.166.0@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f",
    `The Collector listens at http://127.0.0.1:${port}/v1/logs, only on 127.0.0.1, in the container ${name}.`,
    "Use these fields in the policy file:",
    `  "otel": { "logsEndpoint": "http://127.0.0.1:${port}/v1/logs", "headers": { "Authorization": "<the value in the steps of item 8>" } }`,
    "The helper shows each record that the Collector gets, about each 2 seconds, with no text of the conversations.",
    `To make OTEL unreachable: docker pause ${name}. To make it reachable again: docker unpause ${name}.`,
    "To stop: press Ctrl+C. Then the helper shows the summary, and removes the container and its temporary folder.",
  ]);
});

test("the helper removes the container and the temporary folders of an earlier run first, and says so", async (t) => {
  const collector = new FakeCollector();
  await collector.run(["create", "--name", name, "--publish", "127.0.0.1:4318:4318"]);
  const parent = TemporaryFolder.create(t);
  mkdirSync(join(parent, "lucidio-collector-live-Ab12Cd"), { mode: 0o700 });
  writeFileSync(join(parent, "lucidio-collector-live-Ab12Cd", "records.jsonl"), "{}\n");
  const output = new HelperOutput();
  const stop = new AbortController();
  const helper = new LiveCollector({ docker: collector, console: output, port: await freePort(), signal: stop.signal, readIntervalMs: 50, temporaryParent: parent });

  const exitCode = helper.run();
  await output.waitFor(/^To stop: /);
  stop.abort();

  assert.equal(await exitCode, 0);
  assert.ok(output.lines.includes(`Removed the container ${name} of an earlier run.`), output.lines.join("\n"));
  assert.ok(output.lines.includes("Deleted 1 temporary folder of an earlier run of the helper."), output.lines.join("\n"));
  assert.deepEqual(readdirSync(parent), []);
  assert.equal(collector.containerCount, 0);
});

test("when another program uses the port, the helper writes a clear error, starts no container, and exits with code 1", async (t) => {
  const port = await freePort();
  const other = await listen("0.0.0.0", port);
  t.after(() => new Promise((resolve) => other.close(resolve)));
  const collector = new FakeCollector();
  const output = new HelperOutput();
  const parent = TemporaryFolder.create(t);

  const exitCode = await new LiveCollector({ docker: collector, console: output, port, signal: new AbortController().signal, temporaryParent: parent }).run();

  assert.equal(exitCode, 1);
  assert.deepEqual(output.errors, [
    `The port ${port} of 127.0.0.1 is in use by another program. Stop that program, or start the helper with another port: --port <1024 to 65535>. Then use that port in the address of the policy file.`,
  ]);
  assert.equal(collector.containerCount, 0);
  assert.deepEqual(readdirSync(parent), []);
});

test("a port is in use when a program listens on it on 127.0.0.1 or on each address, and free when no program listens on it", async (t) => {
  const port = await freePort();
  assert.equal(await LocalPort.inUse(port), false);

  for (const host of ["127.0.0.1", "0.0.0.0", "::"]) {
    const server = await listen(host, port);
    t.after(() => new Promise((resolve) => server.close(resolve)));
    assert.equal(await LocalPort.inUse(port), true, `A program listens on ${host}`);
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(await LocalPort.inUse(port), false);
});
