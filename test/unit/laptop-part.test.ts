import assert from "node:assert/strict";
import { test } from "node:test";
import { Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import { BodyRedaction } from "../../src/test-relay/call-record/body-redaction.ts";
import { CallRecorder, type LaptopMoment } from "../../src/test-relay/call-record/call-recorder.ts";
import { LaptopPart } from "../../src/test-relay/laptop/laptop-part.ts";
import type { LinkReply } from "../../src/test-relay/laptop/relay-link.ts";
import type { RequestMessage } from "../../src/test-relay/link/link-messages.ts";
import { FakeToolServer } from "../fixtures/test-relay/fake-tool-server.ts";
import { RecordingCallSink } from "../fixtures/test-relay/recording-call-sink.ts";
import { RecordingConsole } from "../fixtures/test-relay/recording-console.ts";

// The laptop part between the link, the tool server and the call record (plan of Phase 0 task 6, rules 1 and 7, and item 4). All values here are fake.

const request: RequestMessage = {
  type: "request",
  id: 4,
  httpMethod: "POST",
  path: "/mcp",
  headerNames: ["content-type", "mcp-protocol-version"],
  body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
};

/** A clock that gives these moments, one at each call, in their order. */
class FakeClock {
  private readonly moments: LaptopMoment[];

  constructor(...moments: LaptopMoment[]) {
    this.moments = moments;
  }

  now(): LaptopMoment {
    const moment = this.moments.shift();
    assert.ok(moment, "The laptop part asked for more moments than the test gave");
    return moment;
  }
}

const laptopIn: LaptopMoment = { time: new Date("2026-12-06T14:05:20.101Z"), clock: 500 };
const laptopOut: LaptopMoment = { time: new Date("2026-12-06T14:05:20.103Z"), clock: 502.5 };

function laptopPart(clock: FakeClock) {
  const server = new FakeToolServer();
  const sink = new RecordingCallSink();
  const laptopConsole = new RecordingConsole();
  return { server, sink, laptopConsole, part: new LaptopPart(server, new CallRecorder(sink, new BodyRedaction(new Redaction())), clock, laptopConsole) };
}

/** The JSON-RPC error of the laptop part when the tool server fails, with this ID. */
function serverFailure(id: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message: "The test tool server failed." } });
}

test("answers each request with the tool server, and sends the reply of the server on the link", () => {
  const { server, part } = laptopPart(new FakeClock(laptopIn, laptopOut));
  const replies: LinkReply[] = [];

  part.request(request, (reply) => replies.push(reply));

  assert.deepEqual(server.requests, [{ httpMethod: "POST", path: "/mcp", headerNames: ["content-type", "mcp-protocol-version"], body: request.body }]);
  assert.deepEqual(replies, [server.reply.reply]);
});

test("writes the request line and the reply line with the moments of the laptop, after the reply went out", () => {
  const { server, sink, part } = laptopPart(new FakeClock(laptopIn, laptopOut));

  part.request(request, () => assert.deepEqual(sink.lines, [], "The laptop part wrote a line before the reply went out"));

  assert.deepEqual(sink.lines, [
    {
      kind: "request",
      id: 4,
      laptopIn: "2026-12-06T14:05:20.101Z",
      httpMethod: "POST",
      path: "/mcp",
      headerNames: ["content-type", "mcp-protocol-version"],
      era: "modern",
      method: "tools/list",
      body: request.body,
    },
    { kind: "reply", id: 4, laptopOut: "2026-12-06T14:05:20.103Z", status: 200, body: server.reply.reply.body },
  ]);
});

test("writes the timing line when the times of the relay come, with the time of the tool on the monotonic clock", () => {
  const { sink, part } = laptopPart(new FakeClock(laptopIn, laptopOut));
  part.request(request, () => {});

  part.timing({ type: "timing", id: 4, relayIn: "2026-12-06T14:05:20.090Z", relayOut: "2026-12-06T14:05:20.120Z", relayMs: 30 });

  assert.deepEqual(sink.lines.at(-1), {
    kind: "timing",
    id: 4,
    relayIn: "2026-12-06T14:05:20.090Z",
    relayOut: "2026-12-06T14:05:20.120Z",
    relayMs: 30,
    toolMs: 2.5,
    addedMs: 27.5,
  });
});

test("writes a link line when the relay accepts the link, when the link closes, and when the relay refuses the link", () => {
  const moments = ["2026-12-06T14:00:00.000Z", "2026-12-06T14:10:00.000Z", "2026-12-06T14:20:00.000Z"];
  const { sink, part } = laptopPart(new FakeClock(...moments.map((time, index) => ({ time: new Date(time), clock: index }))));

  part.linked();
  part.closed(false);
  part.closed(true);

  assert.deepEqual(sink.lines, [
    { kind: "link", time: "2026-12-06T14:00:00.000Z", event: "opened" },
    { kind: "link", time: "2026-12-06T14:10:00.000Z", event: "closed" },
    { kind: "link", time: "2026-12-06T14:20:00.000Z", event: "refused" },
  ]);
});

test("answers HTTP 500 with the JSON-RPC error -32603 and the ID of the request when the tool server fails, records the call, and continues", () => {
  const moments = [laptopIn, laptopOut, laptopIn, laptopOut];
  const { server, sink, laptopConsole, part } = laptopPart(new FakeClock(...moments));
  const replies: LinkReply[] = [];
  const body = '{"jsonrpc":"2.0","id":"test-rpc-id-7","method":"tools/call","params":{"name":"lookup_record","arguments":{"recordId":"R-1"}}}';
  server.failure = new RangeError(`A fault with a part of the body: ${body}`);

  part.request({ ...request, body }, (reply) => replies.push(reply));
  server.failure = undefined;
  part.request({ ...request, id: 5 }, (reply) => replies.push(reply));

  assert.deepEqual(replies, [{ status: 500, contentType: "application/json", body: serverFailure("test-rpc-id-7") }, server.reply.reply]);
  assert.deepEqual(sink.lines.slice(0, 2), [
    { kind: "request", id: 4, laptopIn: "2026-12-06T14:05:20.101Z", httpMethod: "POST", path: "/mcp", headerNames: ["content-type", "mcp-protocol-version"], era: "none", body },
    { kind: "reply", id: 4, laptopOut: "2026-12-06T14:05:20.103Z", status: 500, body: serverFailure("test-rpc-id-7") },
  ]);
  assert.deepEqual(
    sink.lines.map((line) => line.kind),
    ["request", "reply", "request", "reply"],
  );
  assert.equal(laptopConsole.lines.length, 1);
  assert.match(laptopConsole.lines[0] ?? "", /request 4/);
  for (const value of ["test-rpc-id-7", "R-1", "lookup_record", "A fault"]) assert.ok(!laptopConsole.lines.join("\n").includes(value), `The console line has ${value}`);
});

test("gives the JSON-RPC ID null when the tool server fails on a body with no ID that it can use", () => {
  const bodies = ["not JSON", '[{"jsonrpc":"2.0","id":1,"method":"ping"}]', '{"jsonrpc":"2.0","method":"notifications/initialized"}', '{"jsonrpc":"2.0","id":{"a":1},"method":"ping"}', ""];

  for (const body of bodies) {
    const { server, part } = laptopPart(new FakeClock(laptopIn, laptopOut));
    server.failure = new Error("A fault of the test.");
    const replies: LinkReply[] = [];

    part.request({ ...request, body }, (reply) => replies.push(reply));

    assert.deepEqual(replies, [{ status: 500, contentType: "application/json", body: serverFailure(null) }], `The reply to the body ${body} is not correct`);
  }
});

test("gives the number ID of the request when the tool server fails", () => {
  const { server, part } = laptopPart(new FakeClock(laptopIn, laptopOut));
  server.failure = new Error("A fault of the test.");
  const replies: LinkReply[] = [];

  part.request(request, (reply) => replies.push(reply));

  assert.equal(replies[0]?.body, serverFailure(1));
});
