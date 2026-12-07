import assert from "node:assert/strict";
import { test } from "node:test";
import { Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import { BodyRedaction } from "../../src/test-relay/call-record/body-redaction.ts";
import { CallRecorder, type LaptopMoment } from "../../src/test-relay/call-record/call-recorder.ts";
import type { RequestMessage, TimingMessage } from "../../src/test-relay/link/link-messages.ts";
import { RecordingCallSink } from "../fixtures/test-relay/recording-call-sink.ts";

// The lines of the call record (plan of Phase 0 task 6, rule 7). All values here are fake.

const toolCall: RequestMessage = {
  type: "request",
  id: 3,
  httpMethod: "POST",
  path: "/mcp",
  headerNames: ["content-type", "accept", "mcp-protocol-version"],
  body: '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"lookup_record","arguments":{"recordId":"R-1"}}}',
};
const reading = { era: "legacy", method: "tools/call", tool: "lookup_record" } as const;
const reply = { status: 200, contentType: "application/json", body: '{"jsonrpc":"2.0","id":2,"result":{}}' };

/**
 * The moments of a call on the laptop. The times of day differ by 500 ms, but
 * the monotonic clock gives 1.2346 ms: the durations use only the monotonic
 * clock, because the clock of the day can move (plan, rule 7).
 */
const laptopIn: LaptopMoment = { time: new Date("2026-12-06T14:05:20.101Z"), clock: 1000.1 };
const laptopOut: LaptopMoment = { time: new Date("2026-12-06T14:05:20.601Z"), clock: 1001.3346 };
const timing: TimingMessage = { type: "timing", id: 3, relayIn: "2026-12-06T14:05:20.090Z", relayOut: "2026-12-06T14:05:20.125Z", relayMs: 35.25 };

function recording() {
  const sink = new RecordingCallSink();
  return { sink, recorder: new CallRecorder(sink, new BodyRedaction(new Redaction())) };
}

test("writes a link line with the time and the event, for each event of the link", () => {
  const { sink, recorder } = recording();

  recorder.link("opened", new Date("2026-12-06T14:05:00.000Z"));
  recorder.link("closed", new Date("2026-12-06T14:06:00.000Z"));
  recorder.link("refused", new Date("2026-12-06T14:07:00.000Z"));

  assert.deepEqual(sink.lines, [
    { kind: "link", time: "2026-12-06T14:05:00.000Z", event: "opened" },
    { kind: "link", time: "2026-12-06T14:06:00.000Z", event: "closed" },
    { kind: "link", time: "2026-12-06T14:07:00.000Z", event: "refused" },
  ]);
});

test("writes a request line and then a reply line for each call, with the times of the laptop, and the bodies with no ID and no location as they came", () => {
  const { sink, recorder } = recording();

  recorder.call({ request: toolCall, reading, reply, laptopIn, laptopOut });

  assert.deepEqual(sink.lines, [
    {
      kind: "request",
      id: 3,
      laptopIn: "2026-12-06T14:05:20.101Z",
      httpMethod: "POST",
      path: "/mcp",
      headerNames: ["content-type", "accept", "mcp-protocol-version"],
      era: "legacy",
      method: "tools/call",
      tool: "lookup_record",
      body: toolCall.body,
    },
    { kind: "reply", id: 3, laptopOut: "2026-12-06T14:05:20.601Z", status: 200, body: reply.body },
  ]);
});

test("gives each request body and each reply body to the data rules, with one redaction for the whole call record", () => {
  const { sink, recorder } = recording();
  const session = "11111111-2222-4333-8444-555555555555";
  const meta = { "openai/session": session, "openai/userLocation": { city: "Lisbon" } };
  const request = { ...toolCall, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { _meta: meta } }) };
  const echo = { ...reply, body: `{"jsonrpc":"2.0","id":2,"result":{"text":"The session ${session}"}}` };

  recorder.call({ request, reading, reply: echo, laptopIn, laptopOut });
  recorder.call({ request: { ...request, id: 4 }, reading, reply: echo, laptopIn, laptopOut });

  const redactedRequest = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { _meta: { "openai/session": "<uuid-1>", "openai/userLocation": { city: "<removed>" } } } });
  const redactedReply = '{"jsonrpc":"2.0","id":2,"result":{"text":"The session <uuid-1>"}}';
  assert.deepEqual(
    sink.lines.map((line) => ("body" in line ? line.body : undefined)),
    [redactedRequest, redactedReply, redactedRequest, redactedReply],
  );
});

test("a request line has a method only when the body has one, and a tool only when the request names one", () => {
  const { sink, recorder } = recording();
  const get = { ...toolCall, id: 4, httpMethod: "GET", body: "" };

  recorder.call({ request: get, reading: { era: "none", method: undefined, tool: undefined }, reply: { status: 405, body: "" }, laptopIn, laptopOut });
  recorder.call({ request: { ...toolCall, id: 5 }, reading: { era: "modern", method: "tools/list", tool: undefined }, reply, laptopIn, laptopOut });

  const [first, , second] = sink.lines;
  assert.equal(first?.kind, "request");
  assert.ok(first !== undefined && !("method" in first) && !("tool" in first), "The request line of the GET has a method or a tool");
  assert.ok(second?.kind === "request" && second.method === "tools/list" && second.era === "modern");
  assert.ok(!("tool" in second), "The request line of tools/list has a tool");
});

test("writes a timing line with the times of the relay, the time of the tool and the time that the relay added", () => {
  const { sink, recorder } = recording();
  recorder.call({ request: toolCall, reading, reply, laptopIn, laptopOut });

  recorder.timing(timing);

  assert.deepEqual(sink.lines.at(-1), {
    kind: "timing",
    id: 3,
    relayIn: "2026-12-06T14:05:20.090Z",
    relayOut: "2026-12-06T14:05:20.125Z",
    relayMs: 35.25,
    toolMs: 1.235,
    addedMs: 34.015,
  });
});

test("writes no timing line for a request that the laptop part did not answer, and one timing line for each call", () => {
  const { sink, recorder } = recording();
  recorder.timing(timing);
  assert.equal(sink.lines.length, 0);

  recorder.call({ request: toolCall, reading, reply, laptopIn, laptopOut });
  recorder.timing(timing);
  recorder.timing(timing);

  assert.deepEqual(
    sink.lines.map((line) => line.kind),
    ["request", "reply", "timing"],
  );
});

test("keeps the calls apart: each timing line has the time of the tool of its own call", () => {
  const { sink, recorder } = recording();
  const slow = { time: laptopOut.time, clock: laptopIn.clock + 10 };
  recorder.call({ request: toolCall, reading, reply, laptopIn, laptopOut });
  recorder.call({ request: { ...toolCall, id: 4 }, reading, reply, laptopIn, laptopOut: slow });

  recorder.timing({ ...timing, id: 4 });
  recorder.timing(timing);

  const timings = sink.lines.filter((line) => line.kind === "timing");
  assert.deepEqual(
    timings.map((line) => [line.id, line.toolMs, line.addedMs]),
    [
      [4, 10, 25.25],
      [3, 1.235, 34.015],
    ],
  );
});
