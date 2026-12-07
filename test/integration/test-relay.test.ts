import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Redaction } from "../../src/lucidio-app/traffic-record/redaction.ts";
import { BodyRedaction } from "../../src/test-relay/call-record/body-redaction.ts";
import type { CallLine, ReplyLine, RequestLine, TimingLine } from "../../src/test-relay/call-record/call-line.ts";
import { CallRecorder } from "../../src/test-relay/call-record/call-recorder.ts";
import { LaptopPart, SystemClock } from "../../src/test-relay/laptop/laptop-part.ts";
import { RelayLink } from "../../src/test-relay/laptop/relay-link.ts";
import { LinkKey } from "../../src/test-relay/link/link-key.ts";
import { TestRelay } from "../../src/test-relay/relay/test-relay.ts";
import { TestRecords } from "../../src/test-relay/tool-server/test-records.ts";
import { TestToolServer } from "../../src/test-relay/tool-server/test-tool-server.ts";
import { Poll } from "../fixtures/poll.ts";
import { McpRequests, type McpVersion } from "../fixtures/test-relay/mcp-requests.ts";
import { RecordingCallSink } from "../fixtures/test-relay/recording-call-sink.ts";
import { RecordingConsole } from "../fixtures/test-relay/recording-console.ts";
import { TestClient, type ClientReply } from "../fixtures/test-relay/test-client.ts";

// The relay, the link, the test tool server and the call recorder, wired
// together in one process, with the test client (plan of Phase 0 task 6,
// rules 1, 2, 6, 7 and 8). All values here are fake.

const linkKey = LinkKey.from("test-link-key-for-the-integration-0123");
const bearerToken = "test-bearer-token-of-the-integration";

/** The parts of the test relay, wired together. */
interface WiredParts {
  readonly client: TestClient;
  /** The lines that the call recorder wrote, in their order. */
  readonly lines: readonly CallLine[];
}

/**
 * Starts the relay on a free port, and links a laptop part to it with the
 * real tool server and the real call recorder. The call record is in memory.
 * The parts stop when the test ends.
 */
async function wireParts(t: TestContext): Promise<WiredParts> {
  const relay = await TestRelay.start({ host: "127.0.0.1", port: 0, linkKey, console: new RecordingConsole() });
  t.after(() => relay.close());
  const sink = new RecordingCallSink();
  const laptopPart = new LaptopPart(new TestToolServer(new TestRecords()), new CallRecorder(sink, new BodyRedaction(new Redaction())), new SystemClock());
  const linkUrl = new URL("ws://127.0.0.1/link");
  linkUrl.port = relay.address.port;
  const link = RelayLink.open(linkUrl, linkKey, laptopPart);
  t.after(() => link.close());
  await Poll.until("the opened link in the call record", () => sink.lines.find((line) => line.kind === "link" && line.event === "opened"));
  return { client: new TestClient(relay.address), lines: sink.lines };
}

/** The line of this kind for the request `id`. Fails when the call record has not one line of this kind for it. */
function lineFor<Kind extends "request" | "reply" | "timing">(lines: readonly CallLine[], kind: Kind, id: number): Extract<CallLine, { kind: Kind }> {
  const found = lines.filter((line): line is Extract<CallLine, { kind: Kind }> => line.kind === kind && line.id === id);
  assert.equal(found.length, 1, `The call record has ${found.length} ${kind} lines for the request ${id}`);
  const [line] = found;
  assert.ok(line);
  return line;
}

/** Waits until the call record has the timing lines of `count` requests. The timing of a request comes after its reply. */
function timingLines(lines: readonly CallLine[], count: number): Promise<readonly TimingLine[]> {
  return Poll.until(`${count} timing lines`, () => {
    const timings = lines.filter((line): line is TimingLine => line.kind === "timing");
    return timings.length >= count ? timings : undefined;
  });
}

/** The JSON-RPC `result` of a reply. Fails when the reply has none. */
function resultOf(reply: ClientReply): Readonly<Record<string, unknown>> {
  const message: unknown = JSON.parse(reply.body);
  assert.ok(typeof message === "object" && message !== null && "result" in message, `The reply has no result: ${reply.body}`);
  const { result } = message;
  assert.ok(typeof result === "object" && result !== null, `The result is not an object: ${reply.body}`);
  return Object.fromEntries(Object.entries(result));
}

/** The method of the JSON-RPC message in a request body. */
function methodOf(body: string): unknown {
  const message: unknown = JSON.parse(body);
  return typeof message === "object" && message !== null && "method" in message ? message.method : undefined;
}

for (const version of ["2025-11-25", "2026-07-28"] satisfies McpVersion[]) {
  test(`a read call in MCP ${version} goes through the relay and the link to the tool server, and the call recorder writes its lines`, async (t) => {
    const { client, lines } = await wireParts(t);
    const requests = new McpRequests(version, { bearerToken });

    await client.sendAll([...requests.start(), requests.listTools(), requests.callTool("lookup_record", { recordId: "R-7" })]);
    const timings = await timingLines(lines, client.exchanges.length);

    const exchanges = client.exchanges;
    const toolCall = exchanges.at(-1);
    assert.ok(toolCall);
    assert.equal(toolCall.reply.status, 200);
    assert.equal(toolCall.reply.contentType, "application/json");
    assert.deepEqual(resultOf(toolCall.reply).structuredContent, { recordId: "R-7", title: "Test record 7", status: "open" });
    const [first] = lines;
    assert.ok(first?.kind === "link" && first.event === "opened", "The first line is not the opened link");
    assert.deepEqual(
      timings.map((timing) => timing.id),
      exchanges.map((_, index) => index + 1),
      "The IDs are not the numbers that the relay gave the requests",
    );
    for (const [index, { request, reply }] of exchanges.entries()) {
      const id = index + 1;
      const requestLine: RequestLine = lineFor(lines, "request", id);
      const replyLine: ReplyLine = lineFor(lines, "reply", id);
      const timing: TimingLine = lineFor(lines, "timing", id);
      assert.deepEqual([requestLine.httpMethod, requestLine.path], [request.httpMethod, request.path]);
      assert.deepEqual(McpRequests.comparable(requestLine.body), McpRequests.comparable(request.body), `The request line ${id} does not have the body of the request`);
      assert.equal(requestLine.era, version === "2025-11-25" ? "legacy" : "modern");
      assert.equal(requestLine.method, methodOf(request.body));
      assert.equal(requestLine.tool, requestLine.method === "tools/call" ? "lookup_record" : undefined);
      for (const name of McpRequests.relayed(request).headerNames) assert.ok(requestLine.headerNames.includes(name), `The request line ${id} has no header name ${name}`);
      assert.deepEqual([replyLine.status, replyLine.body], [reply.status, reply.body]);
      assert.ok(lines.indexOf(requestLine) < lines.indexOf(replyLine) && lines.indexOf(replyLine) < lines.indexOf(timing), `The lines of the request ${id} are not in their order`);
      // The relay and the laptop part measure on the clock of this one process, so the relay time holds the tool time and the link.
      assert.ok(timing.addedMs > 0, `The relay and the link added no time to the request ${id}`);
      assert.ok(Math.abs(timing.relayMs - timing.toolMs - timing.addedMs) <= 0.0015, `addedMs of the request ${id} is not relayMs minus toolMs`);
    }
    // The relay sends no header value, and the data rules remove the location and the IDs of the _meta fields (plan, rule 8).
    const record = JSON.stringify(lines);
    const { city, latitude, longitude } = McpRequests.userLocation;
    const privateValues = {
      "the bearer token": bearerToken,
      "the value of the header Accept": "text/event-stream",
      "the city of the location": city,
      "the latitude of the location": String(latitude),
      "the longitude of the location": String(longitude),
      "the subject ID": McpRequests.subject,
      "the session ID": McpRequests.session,
      "the organization ID": McpRequests.organization,
    };
    for (const [what, value] of Object.entries(privateValues)) assert.ok(!record.includes(value), `The call record has ${what}`);
  });
}

test("the replies of calls that wait at the same time go to their own callers", async (t) => {
  const { client, lines } = await wireParts(t);
  const requests = new McpRequests("2026-07-28");
  const recordIds = ["R-1", "R-2", "R-3", "R-4", "R-5"];

  const replies = await Promise.all(recordIds.map((recordId) => client.send(requests.callTool("lookup_record", { recordId }))));

  assert.deepEqual(
    replies.map((reply) => resultOf(reply).structuredContent),
    recordIds.map((recordId, index) => ({ recordId, title: `Test record ${index + 1}`, status: "open" })),
  );
  assert.equal((await timingLines(lines, recordIds.length)).length, recordIds.length);
});
