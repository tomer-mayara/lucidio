import assert from "node:assert/strict";
import { After, Given, Then, When, type World } from "@cucumber/cucumber";
import type { CallRecordLine } from "../fixtures/test-relay/call-record-folder.ts";
import { McpRequests, type McpVersion } from "../fixtures/test-relay/mcp-requests.ts";
import type { ClientExchange } from "../fixtures/test-relay/test-client.ts";
import { TestRelayRun } from "../fixtures/test-relay/test-relay-run.ts";

/**
 * The state of a scenario of the test relay. The world of the browser capture
 * is the world of each scenario, thus each field has a name that the browser
 * capture does not use.
 */
interface TestRelayWorld extends World {
  /** The relay and the laptop part, when a step started them. The scenario stops them at its end. */
  relayRun?: TestRelayRun;
  /** The requests of the test client, in the MCP version of the scenario. */
  mcpRequests?: McpRequests;
  /** The `tools/call` that the test client sent, and its reply. */
  toolCall?: ClientExchange;
}

/** A time in UTC with milliseconds, as the call record writes it (plan of Phase 0 task 6, rule 7). */
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** The relay and the laptop part, which a step before must start. */
function runOf(world: TestRelayWorld): TestRelayRun {
  assert.ok(world.relayRun, "The test relay did not start");
  return world.relayRun;
}

/** The tool call of the test client, which a step before must send. */
function toolCallOf(world: TestRelayWorld): ClientExchange {
  assert.ok(world.toolCall, "The test client did not call a tool");
  return world.toolCall;
}

/** A JSON object in a body. Fails when the value is not one. */
function jsonObject(value: unknown, what: string): Readonly<Record<string, unknown>> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), `${what} is not a JSON object`);
  return Object.fromEntries(Object.entries(value));
}

/** The `params` of the JSON-RPC message in a body. */
function paramsOf(body: unknown, what: string): Readonly<Record<string, unknown>> {
  assert.equal(typeof body, "string", `${what} has no body`);
  return jsonObject(jsonObject(JSON.parse(String(body)), `The body of ${what}`).params, `The params of ${what}`);
}

/**
 * Waits until the call record has a timing line for each request of the test
 * client. The relay sends its times after the reply, thus the timing line of
 * the last request can come after the test client has its reply.
 */
function waitForTimings(run: TestRelayRun): Promise<readonly CallRecordLine[]> {
  const count = run.client.exchanges.length;
  return run.callRecord.waitFor(`${count} timing lines in the call record`, (lines) =>
    lines.filter((line) => line.kind === "timing").length >= count ? lines : undefined,
  );
}

/** The request line of the tool call of the test client: the request line with its body. */
async function toolCallLine(world: TestRelayWorld): Promise<CallRecordLine> {
  const { request } = toolCallOf(world);
  const lines = await waitForTimings(runOf(world));
  const line = lines.find((found) => found.kind === "request" && found.body === request.body);
  assert.ok(line, "The call record has no request line of the tool call");
  return line;
}

Given("the test relay runs, and the laptop part is linked to it", async function (this: TestRelayWorld) {
  this.relayRun = await TestRelayRun.start();
  await this.relayRun.linkLaptop();
});

Given("the test client uses the MCP version {word}", function (this: TestRelayWorld, version: string) {
  const versions: readonly McpVersion[] = ["2025-11-25", "2026-07-28"];
  const known = versions.find((each) => each === version);
  assert.ok(known, `The test client has no MCP version ${version}`);
  this.mcpRequests = new McpRequests(known);
});

When(
  "the test client lists the tools and calls {string} for the record {string}",
  async function (this: TestRelayWorld, tool: string, recordId: string) {
    const requests = this.mcpRequests;
    assert.ok(requests, "No step set the MCP version of the test client");
    const { client } = runOf(this);
    await client.sendAll(requests.start());
    await client.send(requests.listTools());
    const request = requests.callTool(tool, { recordId });
    this.toolCall = { request, reply: await client.send(request) };
  },
);

Then("the test client gets the record {string} with the status {string}", function (this: TestRelayWorld, recordId: string, status: string) {
  const { reply } = toolCallOf(this);
  assert.equal(reply.status, 200, `The tool call got HTTP ${reply.status}: ${reply.body}`);
  const result = jsonObject(jsonObject(JSON.parse(reply.body), "The reply of the tool call").result, "The result of the tool call");
  assert.notEqual(result.isError, true, `The tool call gave an error: ${reply.body}`);
  const record = jsonObject(result.structuredContent, "The structured content of the result");
  assert.equal(record.recordId, recordId);
  assert.equal(record.status, status);
});

Then(
  "the call record has a request line, a reply line and a timing line for each request of the test client",
  async function (this: TestRelayWorld) {
    const run = runOf(this);
    const lines = await waitForTimings(run);
    const requests = lines.filter((line) => line.kind === "request");
    const { exchanges } = run.client;
    assert.deepEqual(
      requests.map((line) => line.body),
      exchanges.map(({ request }) => request.body),
      "The request lines do not have the bodies of the requests of the test client, in their order",
    );
    const ids = requests.map((line) => line.id);
    assert.equal(new Set(ids).size, ids.length, "Two request lines have the same ID");
    for (const [index, id] of ids.entries()) {
      const replies = lines.filter((line) => line.kind === "reply" && line.id === id);
      const timings = lines.filter((line) => line.kind === "timing" && line.id === id);
      assert.equal(replies.length, 1, `The call record has ${replies.length} reply lines for the request ${String(id)}`);
      assert.equal(timings.length, 1, `The call record has ${timings.length} timing lines for the request ${String(id)}`);
      const reply = exchanges[index]?.reply;
      assert.equal(replies[0]?.status, reply?.status);
      assert.equal(replies[0]?.body, reply?.body);
    }
  },
);

Then(
  "the request line of the call has the tool {string}, its arguments and the names of the _meta fields",
  async function (this: TestRelayWorld, tool: string) {
    const line = await toolCallLine(this);
    assert.equal(line.method, "tools/call");
    assert.equal(line.tool, tool);
    const sent = paramsOf(toolCallOf(this).request.body, "the tool call of the test client");
    const recorded = paramsOf(line.body, "the request line of the tool call");
    assert.deepEqual(recorded.arguments, sent.arguments);
    assert.deepEqual(
      Object.keys(jsonObject(recorded._meta, "The _meta of the request line")),
      Object.keys(jsonObject(sent._meta, "The _meta of the tool call")),
    );
  },
);

Then("the timing line of the call has the time that the relay added", async function (this: TestRelayWorld) {
  const { id } = await toolCallLine(this);
  const lines = await waitForTimings(runOf(this));
  const timing = lines.find((line) => line.kind === "timing" && line.id === id);
  assert.ok(timing, "The call record has no timing line of the tool call");
  const { relayIn, relayOut, relayMs, toolMs, addedMs } = timing;
  for (const time of [relayIn, relayOut]) assert.match(String(time), utcTime);
  assert.ok(Date.parse(String(relayIn)) <= Date.parse(String(relayOut)), "The reply went out before the request came");
  for (const duration of [relayMs, toolMs, addedMs]) assert.ok(typeof duration === "number" && duration >= 0, `The duration ${String(duration)} is not a time`);
  // The rounding of each duration to 0.001 ms can change the difference by 0.001 ms.
  assert.ok(Math.abs(Number(relayMs) - Number(toolMs) - Number(addedMs)) <= 0.0015, "addedMs is not relayMs minus toolMs");
});

After(async function (this: TestRelayWorld) {
  await this.relayRun?.close();
});
