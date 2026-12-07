import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { After, Given, Then, When, type World } from "@cucumber/cucumber";
import { Poll } from "../fixtures/poll.ts";
import type { CallRecordLine } from "../fixtures/test-relay/call-record-folder.ts";
import { McpRequests, type McpVersion } from "../fixtures/test-relay/mcp-requests.ts";
import type { ClientExchange, ClientReply } from "../fixtures/test-relay/test-client.ts";
import { TestRelayRun } from "../fixtures/test-relay/test-relay-run.ts";

/**
 * The state of a scenario of the test relay. The world of the browser capture
 * is the world of each scenario, thus each field has a name that the browser
 * capture does not use.
 */
interface TestRelayWorld extends World {
  /** The relay and the laptop part, when a step started them. The scenario stops them at its end. */
  relayRun?: TestRelayRun;
  /** The MCP version of the test client, when a step set it. */
  mcpVersion?: McpVersion;
  /** The test bearer token of the test client, when a step made one. It is new for each scenario, and no step writes it. */
  bearerToken?: string;
  /** The requests of the test client, after it sent the start requests of its MCP version. */
  mcpRequests?: McpRequests;
  /** The last `tools/call` that the test client sent, and its reply. */
  toolCall?: ClientExchange;
  /** The time from the send of the last `tools/call` to its reply, in ms. */
  toolCallMs?: number;
  /** How the laptop part with a wrong link key ended, for example `exit code 1`, when a step started one. */
  wrongKeyEnd?: string;
}

/** A time in UTC with milliseconds, as the call record writes it (plan of Phase 0 task 6, rule 7). */
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** A request line of the console of the relay: `<time> request <number> <method> <path> <status> <ms> ms` (plan, rule 4). */
const relayRequestLine = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z request \d+ (\S+) (\S+) (\S+) \d+\.\d{3} ms$/;
/** A line of the console of the relay for a link that it refused (plan, rule 4). */
const refusedLinkLine = /^\S+ link \d+ refused$/;
/** A line of the console of the relay for a link that it accepted. */
const acceptedLinkLine = /^\S+ link \d+ accepted$/;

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

/** The test bearer token of the test client, which a step before must make. */
function bearerTokenOf(world: TestRelayWorld): string {
  assert.ok(world.bearerToken, "The test client has no bearer token");
  return world.bearerToken;
}

/** A JSON object in a body. Fails when the value is not one. */
function jsonObject(value: unknown, what: string): Readonly<Record<string, unknown>> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), `${what} is not a JSON object`);
  return Object.fromEntries(Object.entries(value));
}

/** A body as text. Fails when the value is not a text. */
function bodyText(body: unknown, what: string): string {
  assert.equal(typeof body, "string", `${what} has no body`);
  return String(body);
}

/** The JSON-RPC message in a body. */
function messageOf(body: unknown, what: string): Readonly<Record<string, unknown>> {
  return jsonObject(JSON.parse(bodyText(body, what)), `The body of ${what}`);
}

/** The `params` of the JSON-RPC message in a body. */
function paramsOf(body: unknown, what: string): Readonly<Record<string, unknown>> {
  return jsonObject(messageOf(body, what).params, `The params of ${what}`);
}

/**
 * A value that no file of the call record and no console line may have
 * (plan of Phase 0 task 6, rule 8). `what` names the value for the message
 * of a failed step. No message shows the value.
 */
interface PrivateValue {
  readonly what: string;
  /** True when the text has the value. */
  readonly isIn: (text: string) => boolean;
}

/** The private value `value`, with the name `what`. */
function privateValue(what: string, value: string): PrivateValue {
  return { what, isIn: (text) => text.includes(value) };
}

/** The link key of the run, as a private value. Only the run knows the key. */
function linkKeyOf(run: TestRelayRun): PrivateValue {
  return { what: "the link key", isIn: (text) => run.hasLinkKey(text) };
}

/**
 * Each header value that the test client sent, as a private value, except a
 * value that the body of the same request also has, for example the protocol
 * version, the method and the tool name. The relay sends no header value to
 * the laptop part (plan, rule 1).
 */
function headerValuesOf(run: TestRelayRun): PrivateValue[] {
  return run.client.exchanges.flatMap(({ request }) =>
    Object.entries(request.headers)
      .filter(([, value]) => !request.body.includes(value))
      .map(([name, value]) => privateValue(`the value of the header ${name}`, value)),
  );
}

/** Fails when a text has one of the private values. The message names the value, and does not show it. */
function assertNoPrivateValue(texts: readonly string[], where: string, values: readonly PrivateValue[]): void {
  for (const { what, isIn } of values) assert.ok(!texts.some(isIn), `${where} has ${what}`);
}

/**
 * The requests of the test client. Before its first request, the test client
 * sends the start requests of its MCP version, as an AI product does. A
 * scenario with no step for the version uses 2026-07-28. When a step made a
 * test bearer token, each request has it.
 */
async function startedRequests(world: TestRelayWorld): Promise<McpRequests> {
  if (world.mcpRequests !== undefined) return world.mcpRequests;
  const requests = new McpRequests(world.mcpVersion ?? "2026-07-28", { bearerToken: world.bearerToken });
  await runOf(world).client.sendAll(requests.start());
  world.mcpRequests = requests;
  return requests;
}

/**
 * Sends a `tools/call` of the test client, and keeps it as the tool call of
 * the scenario, with the time until its reply. Resolves with the call and
 * its reply.
 */
async function callTool(world: TestRelayWorld, tool: string, args: Readonly<Record<string, unknown>>): Promise<ClientExchange> {
  const request = (await startedRequests(world)).callTool(tool, args);
  const sent = performance.now();
  world.toolCall = { request, reply: await runOf(world).client.send(request) };
  world.toolCallMs = performance.now() - sent;
  return world.toolCall;
}

/** Fails when the reply is not the answer HTTP 503 of the relay with this JSON-RPC error (plan, rule 3). */
function assertNotConnected(reply: ClientReply, message: string): void {
  assert.equal(reply.status, 503, `The call got HTTP ${reply.status}: ${reply.body}`);
  assert.deepEqual(JSON.parse(reply.body), { jsonrpc: "2.0", id: null, error: { code: -32000, message } });
}

/**
 * The method, the path and the status of each request line of the console
 * of the relay, in their order. The relay writes a line when the answer has
 * gone, thus the step waits until the console has a line for each request
 * of the test client.
 */
function relayRequests(run: TestRelayRun): Promise<string[][]> {
  const count = run.client.exchanges.length;
  return Poll.until(`${count} request lines in the console of the relay`, () => {
    const requests = run.relayConsole.flatMap((line) => {
      const match = relayRequestLine.exec(line);
      return match === null ? [] : [match.slice(1)];
    });
    return requests.length >= count ? requests : undefined;
  });
}

/** The structured content of the result of a tool call. Fails when the call did not give a result, or gave an error. */
function structuredContentOf({ reply }: ClientExchange): Readonly<Record<string, unknown>> {
  assert.equal(reply.status, 200, `The tool call got HTTP ${reply.status}: ${reply.body}`);
  const result = jsonObject(jsonObject(JSON.parse(reply.body), "The reply of the tool call").result, "The result of the tool call");
  assert.notEqual(result.isError, true, `The tool call gave an error: ${reply.body}`);
  return jsonObject(result.structuredContent, "The structured content of the result");
}

/** Fails when the tool call did not give the record with this status. */
function assertRecord(toolCall: ClientExchange, recordId: string, status: string): void {
  const record = structuredContentOf(toolCall);
  assert.equal(record.recordId, recordId);
  assert.equal(record.status, status);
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

/**
 * The request line of the last tool call of the test client: the last request
 * line of a `tools/call`. The body in the line has placeholders (plan,
 * rule 8), thus the step finds the line by its method, and checks its
 * JSON-RPC ID.
 */
async function toolCallLine(world: TestRelayWorld): Promise<CallRecordLine> {
  const { request } = toolCallOf(world);
  const lines = await waitForTimings(runOf(world));
  const line = lines.findLast((found) => found.kind === "request" && found.method === "tools/call");
  assert.ok(line, "The call record has no request line of a tool call");
  assert.equal(messageOf(line.body, "the request line").id, messageOf(request.body, "the tool call").id, "The last tool call in the call record is not that of the test client");
  return line;
}

/** Starts the relay, and links a laptop part to it. The run makes a new test link key. */
async function startLinkedRun(world: TestRelayWorld): Promise<void> {
  world.relayRun = await TestRelayRun.start();
  await world.relayRun.linkLaptop();
}

Given("the test relay runs, and the laptop part is linked to it", async function (this: TestRelayWorld) {
  await startLinkedRun(this);
});

Given("the test relay runs, and the laptop part is linked to it with a test link key", async function (this: TestRelayWorld) {
  await startLinkedRun(this);
});

Given("the test relay runs", async function (this: TestRelayWorld) {
  this.relayRun = await TestRelayRun.start();
});

Given("the test relay runs, and no laptop part is linked to it", async function (this: TestRelayWorld) {
  this.relayRun = await TestRelayRun.start();
});

Given("the test client uses the MCP version {word}", function (this: TestRelayWorld, version: string) {
  const versions: readonly McpVersion[] = ["2025-11-25", "2026-07-28"];
  const known = versions.find((each) => each === version);
  assert.ok(known, `The test client has no MCP version ${version}`);
  this.mcpVersion = known;
});

When(
  "the test client lists the tools and calls {string} for the record {string}",
  async function (this: TestRelayWorld, tool: string, recordId: string) {
    const requests = await startedRequests(this);
    await runOf(this).client.send(requests.listTools());
    await callTool(this, tool, { recordId });
  },
);

When("the test client calls {string} for the record {string}", async function (this: TestRelayWorld, tool: string, recordId: string) {
  await callTool(this, tool, { recordId });
});

When("a laptop part tries to link with a wrong key", async function (this: TestRelayWorld) {
  this.wrongKeyEnd = await runOf(this).linkWithWrongKey();
});

When(
  "the test client calls {string} for the record {string} with the status {string}",
  async function (this: TestRelayWorld, tool: string, recordId: string, status: string) {
    await callTool(this, tool, { recordId, status });
  },
);

When(
  "the test client calls {string} with a test bearer token, the location {string} and a conversation ID",
  async function (this: TestRelayWorld, tool: string, city: string) {
    // Each tool call of the test client has the fixed location and conversation ID of McpRequests (plan, fact F9).
    assert.equal(city, McpRequests.userLocation.city, "The test client sends the location of another city");
    assert.equal(this.mcpRequests, undefined, "The test client sent a request before the step made the bearer token");
    this.bearerToken = `test-bearer-token-${randomBytes(16).toString("hex")}`;
    await callTool(this, tool, { recordId: "R-1" });
  },
);

Then("the test client gets the record {string} with the status {string}", function (this: TestRelayWorld, recordId: string, status: string) {
  assertRecord(toolCallOf(this), recordId, status);
});

Then("the test client gets the old status {string} and the new status {string}", function (this: TestRelayWorld, oldStatus: string, newStatus: string) {
  const toolCall = toolCallOf(this);
  const { recordId } = jsonObject(paramsOf(toolCall.request.body, "the tool call of the test client").arguments, "The arguments of the tool call");
  assert.deepEqual(structuredContentOf(toolCall), { recordId, oldStatus, newStatus });
});

Then("a call of {string} for the record {string} gives the status {string}", async function (this: TestRelayWorld, tool: string, recordId: string, status: string) {
  assertRecord(await callTool(this, tool, { recordId }), recordId, status);
});

Then(
  "after a restart of the laptop part, {string} for the record {string} gives the status {string}",
  async function (this: TestRelayWorld, tool: string, recordId: string, status: string) {
    await runOf(this).restartLaptop();
    assertRecord(await callTool(this, tool, { recordId }), recordId, status);
  },
);

Then(
  "the call record has a request line, a reply line and a timing line for each request of the test client",
  async function (this: TestRelayWorld) {
    const run = runOf(this);
    const lines = await waitForTimings(run);
    const requests = lines.filter((line) => line.kind === "request");
    const { exchanges } = run.client;
    assert.deepEqual(
      requests.map((line) => McpRequests.comparable(bodyText(line.body, "A request line"))),
      exchanges.map(({ request }) => McpRequests.comparable(request.body)),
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

Then(
  "no file of the call record has the bearer token, the link key, a header value, {string} or the conversation ID",
  async function (this: TestRelayWorld, city: string) {
    const run = runOf(this);
    await waitForTimings(run);
    const files = await run.callRecord.texts();
    assert.ok(files.length > 0, "The folder of the call record has no file");
    assertNoPrivateValue(files, "A file of the call record", [
      privateValue("the bearer token", bearerTokenOf(this)),
      linkKeyOf(run),
      ...headerValuesOf(run),
      privateValue(`the location "${city}"`, city),
      privateValue("the conversation ID", McpRequests.session),
    ]);
  },
);

Then(
  "the request line has the header names, the names of the location fields and a placeholder for the conversation ID",
  async function (this: TestRelayWorld) {
    const line = await toolCallLine(this);
    const { headerNames } = line;
    assert.ok(Array.isArray(headerNames), "The request line has no header names");
    for (const name of McpRequests.relayed(toolCallOf(this).request).headerNames) assert.ok(headerNames.includes(name), `The request line has no header name ${name}`);
    const meta = jsonObject(paramsOf(line.body, "the request line of the tool call")._meta, "The _meta of the request line");
    assert.deepEqual(
      meta["openai/userLocation"],
      Object.fromEntries(Object.keys(McpRequests.userLocation).map((name) => [name, "<removed>"])),
      "The location in the request line does not have only the names of its fields",
    );
    assert.match(String(meta["openai/session"]), /^<uuid-\w+>$/, "The request line has no placeholder for the conversation ID");
  },
);

Then("the console of the relay has no arguments, no result and no ID", async function (this: TestRelayWorld) {
  const run = runOf(this);
  await waitForTimings(run);
  const toolCall = toolCallOf(this);
  const args = jsonObject(paramsOf(toolCall.request.body, "the tool call of the test client").arguments, "The arguments of the tool call");
  const { title } = structuredContentOf(toolCall);
  assert.equal(typeof title, "string", "The result of the tool call has no title");
  assertNoPrivateValue(run.relayConsole, "The console of the relay", [
    ...Object.values(args).map((value) => privateValue("an argument of the tool call", String(value))),
    privateValue("the title of the record", String(title)),
    privateValue("the conversation ID", McpRequests.session),
    privateValue("the subject ID", McpRequests.subject),
    privateValue("the organization ID", McpRequests.organization),
    privateValue("the bearer token", bearerTokenOf(this)),
    linkKeyOf(run),
  ]);
});

Then("the test client gets the error {string} in less than {int} second", function (this: TestRelayWorld, message: string, seconds: number) {
  assertNotConnected(toolCallOf(this).reply, message);
  assert.ok(this.toolCallMs !== undefined && this.toolCallMs < seconds * 1000, `The error came after ${String(this.toolCallMs)} ms`);
});

Then("the console of the relay shows the call with the status {int}", async function (this: TestRelayWorld, status: number) {
  const run = runOf(this);
  const requests = await relayRequests(run);
  assert.deepEqual(
    requests,
    run.client.exchanges.map(({ request, reply }) => [request.httpMethod, request.path, String(reply.status)]),
    "The console of the relay does not show each request of the test client with its status",
  );
  assert.equal(requests.at(-1)?.[2], String(status), "The console of the relay does not show the tool call with this status");
});

Then("the relay closes that link", async function (this: TestRelayWorld) {
  const run = runOf(this);
  await Poll.until("the line of the refused link in the console of the relay", () => run.relayConsole.find((line) => refusedLinkLine.test(line)));
  assert.ok(!run.relayConsole.some((line) => acceptedLinkLine.test(line)), "The relay accepted a link");
  // The laptop part ends with exit code 1 when the relay refuses its link (plan, rule 9).
  assert.equal(this.wrongKeyEnd, "exit code 1", `The laptop part with the wrong key did not end with exit code 1. ${run.report}`);
});

Then("the call record of that laptop part has a refused link", async function (this: TestRelayWorld) {
  const lines = await runOf(this).callRecord.lines();
  assert.deepEqual(
    lines.map(({ kind, event }) => [kind, event]),
    [["link", "refused"]],
    "The call record of the laptop part with the wrong key does not have only a refused link",
  );
});

Then("a call of the test client gets the error {string}", async function (this: TestRelayWorld, message: string) {
  const { reply } = await callTool(this, "lookup_record", { recordId: "R-1" });
  assertNotConnected(reply, message);
});

After(async function (this: TestRelayWorld) {
  await this.relayRun?.close();
});
