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

// The laptop part between the link, the tool server and the call record (plan of Phase 0 task 6, rules 1 and 7). All values here are fake.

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
  return { server, sink, part: new LaptopPart(server, new CallRecorder(sink, new BodyRedaction(new Redaction())), clock) };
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
