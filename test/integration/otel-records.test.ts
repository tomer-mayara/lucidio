import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { type TestContext, test } from "node:test";
import { type AppRun, BufferedEventLog } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { OtelSender } from "../../src/lucidio-app/audit-log/otel-sender.ts";
import { OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ObserveModePolicy } from "../../src/lucidio-app/policy/observe-mode-policy.ts";
import { Policy } from "../../src/lucidio-app/policy/policy.ts";
import { EventLogFile } from "../fixtures/event-log-file.ts";
import { FetchLogTransport } from "../fixtures/fetch-log-transport.ts";
import { OtelReceiver } from "../fixtures/otel-receiver.ts";
import { Poll } from "../fixtures/poll.ts";
import { TemporaryFolder } from "../fixtures/temporary-folder.ts";

// The parts of the app that send the lines, wired as main.ts wires them: the policy, the send buffer,
// the sender and the exporter. A transport with the fetch of the runtime takes the place of the network
// of Electron, and the test receiver acts as the OTEL of the company. The send time and the waits are short.

/** A placeholder key. */
const key = `Bearer test-key-${randomUUID()}`;
const earlierRun: AppRun = { id: "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10", start: new Date("2026-12-07T09:30:00.250Z"), appVersion: "0.1.0" };
const run: AppRun = { id: "9d3c41a7-6e08-4f2b-b5d1-2a7e9c0f4b86", start: new Date("2026-12-08T09:00:00.000Z"), appVersion: "0.2.0" };
const threadId = "11111111-1111-4111-8111-111111111111";

/** A prompt line with the model gpt-6-2, and a response line, with these seqs. */
function exchange(prompt: number, text: string): CaptureRecord[] {
  const base = { formatVersion: 2, time: "2026-12-08T09:31:00.000Z", product: "chatgpt-webapp", source: "browser", user: "alex@example.com" } as const;
  return [
    { ...base, seq: prompt, type: "prompt", threadId, model: "gpt-6-2", text },
    { ...base, seq: prompt + 1, type: "response", threadId, text: `The answer to ${text}`, complete: true },
  ];
}

/** A prompt line and a response line, with the next two seqs of the counter of the app, as the reader gives them. */
function nextExchange(sequence: RecordSequence, text: string): CaptureRecord[] {
  const prompt = sequence.next();
  sequence.next();
  return exchange(prompt, text);
}

/** The policy of the group, which sends to the receiver with the key. With `records`, the policy file has these record settings. */
function groupPolicy(receiver: OtelReceiver, records?: { readonly text: boolean }): Policy {
  const reading = Policy.read({
    formatVersion: 1,
    id: "finance-2026-12-07",
    ...(records === undefined ? {} : { records }),
    otel: { logsEndpoint: receiver.logsEndpoint, headers: { Authorization: key } },
    rules: [{ id: "finance-chatgpt-models", product: "chatgpt-webapp", models: ["gpt-6-2"] }],
  });
  assert.ok("policy" in reading, "The policy has errors");
  return reading.policy;
}

/** The parts of the app for `run`, in a new folder, with a new receiver. They stop when the test ends. */
async function startApp(t: TestContext, folder = TemporaryFolder.create(t)) {
  const receiver = await OtelReceiver.start();
  const sequence = new RecordSequence();
  const log = BufferedEventLog.open(folder, run, sequence);
  const errors: string[] = [];
  const sender = new OtelSender(log, new OtlpLogExporter(new FetchLogTransport(), run.appVersion), (message) => errors.push(message), { sendIntervalMs: 20, longestWaitMs: 50 });
  const policy = new ObserveModePolicy(log);
  t.after(async () => {
    // The quit order of the app: first the sender, then the event log.
    sender.stop();
    await log.close();
    await receiver.close();
  });
  return { folder, receiver, log, sequence, sender, policy, errors };
}

/** Waits until the send buffer has no line file: only run files stay. */
async function waitForEmptyBuffer(folder: string): Promise<string[]> {
  return Poll.until("send buffer with no line file", () => {
    const names = readdirSync(folder).sort();
    return names.some((name) => name.endsWith(".jsonl")) ? undefined : names;
  });
}

test("the lines of the policy go to OTEL as one record each, in order, and the send buffer deletes them", async (t) => {
  const { folder, receiver, sender, policy, errors } = await startApp(t);
  const current = groupPolicy(receiver);
  policy.use(current);
  sender.use(current.otel, current.records.text);
  sender.start();

  for (const line of exchange(1, "Hello")) policy.write(line);

  const records = await receiver.waitForRecords(2);
  assert.deepEqual(receiver.problems, []);
  const lines = records.map((record) => JSON.parse(record.body ?? "") as unknown);
  assert.deepEqual(lines, [{ ...exchange(1, "Hello")[0], policy: { decision: "permit", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" } }, exchange(1, "Hello")[1]]);
  assert.deepEqual(records[0]?.resource, { "service.name": "lucidio-app", "service.version": "0.2.0", "service.instance.id": run.id });
  assert.ok(
    receiver.requests.every((request) => request.headers.authorization === key && request.headers["user-agent"] === "Lucidio/0.2.0"),
    "A request does not have the key of the policy and the user agent of the app",
  );
  assert.deepEqual(await waitForEmptyBuffer(folder), [`2026-12-08T09-00-00.000Z_${run.id}.run.json`]);
  assert.deepEqual(errors, []);
});

test("when the policy turns off the text, the text goes neither to the send buffer nor to OTEL, and the lines say that the policy removed it", async (t) => {
  const { folder, receiver, sender, policy } = await startApp(t);
  // OTEL does not answer until the test has read the send buffer. Thus the lines stay in the send buffer until then.
  receiver.stopAnswering();
  const current = groupPolicy(receiver, { text: false });
  policy.use(current);
  sender.use(current.otel, current.records.text);
  sender.start();

  for (const line of exchange(1, "My salary is 5000")) policy.write(line);

  const buffer = await new EventLogFile(folder).text();
  assert.equal(buffer.includes("My salary is 5000"), false, "The send buffer has the text of the prompt");
  assert.equal(buffer.includes("The answer to"), false, "The send buffer has the text of the answer");
  receiver.answerAgain();
  const records = await receiver.waitForRecords(2);
  assert.deepEqual(
    records.map((record) => record.body),
    buffer.split("\n").filter((line) => line !== ""),
    "OTEL did not get the lines of the send buffer as they are",
  );
  const lines = records.map((record) => JSON.parse(record.body ?? "") as Record<string, unknown>);
  assert.deepEqual(
    lines.map((line) => [line.type, Object.hasOwn(line, "text"), line.textRemoved]),
    [
      ["prompt", false, true],
      ["response", false, true],
    ],
  );
  assert.deepEqual([lines[0]?.model, lines[0]?.policy], ["gpt-6-2", { decision: "permit", rule: "finance-chatgpt-models", policyId: "finance-2026-12-07" }]);
});

test("the lines of an earlier run go first, with the resource of their own run, and then the run file of that run goes", async (t) => {
  const folder = TemporaryFolder.create(t);
  const earlier = BufferedEventLog.open(folder, earlierRun, new RecordSequence());
  for (const line of exchange(1, "Earlier")) earlier.write(line);
  await earlier.close();
  const { receiver, sender, policy } = await startApp(t, folder);
  for (const line of exchange(1, "Later")) policy.write(line);

  const current = groupPolicy(receiver);
  sender.use(current.otel, current.records.text);
  sender.start();

  const records = await receiver.waitForRecords(4);
  assert.deepEqual(
    records.map((record) => [record.resource["service.instance.id"], record.resource["service.version"], record.scope.version]),
    [
      [earlierRun.id, "0.1.0", "0.1.0"],
      [earlierRun.id, "0.1.0", "0.1.0"],
      [run.id, "0.2.0", "0.2.0"],
      [run.id, "0.2.0", "0.2.0"],
    ],
  );
  assert.deepEqual(await waitForEmptyBuffer(folder), [`2026-12-08T09-00-00.000Z_${run.id}.run.json`]);
});

// The versions up to 0.2.0 wrote format version 1, with the product "chatgpt". After an update, such lines can wait in the send buffer.
test("a line of format version 1 with the product chatgpt, from an earlier run, goes to OTEL as it is", async (t) => {
  const folder = TemporaryFolder.create(t);
  const earlierLine = JSON.stringify({ ...exchange(1, "Earlier")[0], formatVersion: 1, product: "chatgpt" });
  const earlier = BufferedEventLog.open(folder, earlierRun, new RecordSequence());
  // The line type has only format version 2. The log writes the line with JSON.stringify(), so the file has the line as it is.
  earlier.write(JSON.parse(earlierLine) as CaptureRecord);
  await earlier.close();
  const { receiver, sender } = await startApp(t, folder);

  const current = groupPolicy(receiver);
  sender.use(current.otel, current.records.text);
  sender.start();

  const [record] = await receiver.waitForRecords(1);
  assert.equal(record?.body, earlierLine, "OTEL did not get the line of format version 1 as it is");
  assert.equal(record?.attributes["lucidio.product"], "chatgpt");
});

test("a line of the Claude web app goes to OTEL with the attribute lucidio.product claude-webapp", async (t) => {
  const app = await startApp(t);
  const current = groupPolicy(app.receiver);
  app.policy.use(current);
  app.sender.use(current.otel, current.records.text);
  app.sender.start();

  const [, response] = exchange(1, "Hello");
  app.policy.write({ ...response, product: "claude-webapp" });

  const [record] = await app.receiver.waitForRecords(1);
  assert.deepEqual(record?.attributes, { "lucidio.type": "response", "user.email": "alex@example.com", "lucidio.product": "claude-webapp" });
});

test("while OTEL cannot be reached, the lines stay; when it answers again, each line goes one time, in order", async (t) => {
  const { folder, receiver, sender, policy } = await startApp(t);
  receiver.stopAnswering();
  const current = groupPolicy(receiver);
  policy.use(current);
  sender.use(current.otel, current.records.text);
  sender.start();

  const lines = [...exchange(1, "One"), ...exchange(3, "Two"), ...exchange(5, "Three")];
  for (const line of lines) {
    policy.write(line);
    // Some send times and some tries pass between two lines, so the lines go to more than one file.
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert.equal(receiver.records.length, 0);
  assert.ok(readdirSync(folder).filter((name) => name.endsWith(".jsonl")).length > 1, "The lines are in one file");

  receiver.answerAgain();

  const records = await receiver.waitForRecords(6);
  await waitForEmptyBuffer(folder);
  assert.deepEqual(
    receiver.records.map((record) => (JSON.parse(record.body ?? "") as { seq: number }).seq),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(records.length, 6);
});

test("after 400, the halves of the file go in order; a single line that OTEL still refuses goes away with a gap line refused-by-otel, which OTEL gets", async (t) => {
  const { folder, receiver, log, sequence, sender, policy, errors } = await startApp(t);
  const current = groupPolicy(receiver);
  policy.use(current);
  for (const line of [...nextExchange(sequence, "One"), ...nextExchange(sequence, "Two")]) policy.write(line);
  log.closeOpenFile();
  const refused = OtelReceiver.json(400, "{}");
  // OTEL refuses the file of 4 lines, accepts its first half, refuses its second half, and then the line with seq 3.
  receiver.answerNext(refused, OtelReceiver.accepted, refused, refused);

  sender.use(current.otel, current.records.text);
  sender.start();

  const records = await receiver.waitForRecords(4);
  await waitForEmptyBuffer(folder);
  assert.deepEqual(
    receiver.requests.map((request) => [request.status, request.records.length]),
    [
      [400, 4],
      [200, 2],
      [400, 2],
      [400, 1],
      [200, 1],
      [200, 1],
    ],
  );
  const lines = records.map((record) => JSON.parse(record.body ?? "") as Record<string, unknown>);
  assert.deepEqual(
    lines.map((line) => line["seq"]),
    [1, 2, 4, 5],
  );
  const { time, ...gap } = lines[3] ?? {};
  assert.ok(typeof time === "string" && !Number.isNaN(Date.parse(time)), "The gap line has no time");
  assert.deepEqual(gap, {
    formatVersion: 2,
    seq: 5,
    product: "chatgpt-webapp",
    source: "browser",
    user: "alex@example.com",
    type: "gap",
    reason: "refused-by-otel",
    message: "OTEL refused the lines. The app does not send them again.",
    lostLines: 1,
  });
  assert.deepEqual(errors, []);
});
