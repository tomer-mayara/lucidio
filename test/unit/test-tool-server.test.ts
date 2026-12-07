import assert from "node:assert/strict";
import { test } from "node:test";
import { Ajv2020, type SchemaObject, type ValidateFunction } from "ajv/dist/2020.js";
import type { McpAnswer, McpEra, McpHttpRequest } from "../../src/test-relay/tool-server/mcp-exchange.ts";
import { TestRecords } from "../../src/test-relay/tool-server/test-records.ts";
import { TestToolServer } from "../../src/test-relay/tool-server/test-tool-server.ts";
import { type McpClientRequest, McpRequests, type McpVersion } from "../fixtures/test-relay/mcp-requests.ts";

// The MCP requests of the test client, and the answers of the test tool server (plan of Phase 0 task 6, rules 5 and 6). All values here are fake.

const versions: readonly McpVersion[] = ["2025-11-25", "2026-07-28"];
const supportedVersions = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];
const accept = "application/json, text/event-stream";
const bearerToken = "test-bearer-token-0001";
const ajv = new Ajv2020({ strict: true, allErrors: true });

/** The parsed body of a request of the test client, as the tests read it. */
interface ClientMessage {
  readonly jsonrpc: string;
  readonly id?: number;
  readonly method: string;
  readonly params?: { readonly name?: unknown; readonly arguments?: unknown; readonly _meta?: Readonly<Record<string, unknown>> };
}

/** A tool as `tools/list` gives it, as the tests read it. */
interface Tool {
  readonly name: string;
  readonly title?: unknown;
  readonly description?: unknown;
  readonly inputSchema: unknown;
  readonly outputSchema: unknown;
  readonly annotations?: unknown;
}

/** The fields of a result that the tests read. */
interface Result {
  readonly [field: string]: unknown;
  readonly protocolVersion?: unknown;
  readonly serverInfo?: { readonly name?: unknown; readonly version?: unknown };
  readonly tools?: readonly Tool[];
  readonly content?: readonly { readonly type: string; readonly text: string }[];
  readonly structuredContent?: unknown;
  readonly isError?: boolean;
  readonly _meta?: { readonly "io.modelcontextprotocol/serverInfo"?: { readonly name?: unknown; readonly version?: unknown } };
}

/** A JSON-RPC reply of the server, as the tests read it. */
interface ServerMessage {
  readonly jsonrpc: string;
  readonly id?: string | number;
  readonly result?: Result;
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

function clientMessage(body: string): ClientMessage {
  return JSON.parse(body) as ClientMessage;
}

function newServer(): TestToolServer {
  return new TestToolServer(new TestRecords());
}

/** The era of the requests of a test client of this version. */
function eraOf(version: McpVersion): McpEra {
  return version === "2025-11-25" ? "legacy" : "modern";
}

/** A request as the relay sends it, with this body: a text, or else the JSON of the value. */
function relayed(body: unknown, { httpMethod = "POST", path = "/mcp" } = {}): McpHttpRequest {
  return { httpMethod, path, headerNames: ["accept", "content-type"], body: typeof body === "string" ? body : JSON.stringify(body) };
}

/** A request of the test client as the relay sends it, with a change to its JSON-RPC message. */
function changed(request: McpClientRequest, change: (message: ClientMessage) => unknown): McpHttpRequest {
  return { ...McpRequests.relayed(request), body: JSON.stringify(change(clientMessage(request.body))) };
}

/** The JSON-RPC message of a reply with a body. Each reply with a body is JSON. */
function serverMessage({ reply }: McpAnswer): ServerMessage {
  assert.equal(reply.contentType, "application/json");
  return JSON.parse(reply.body) as ServerMessage;
}

/** The result of a reply with HTTP 200. */
function resultOf(answer: McpAnswer): Result {
  assert.equal(answer.reply.status, 200);
  const { result, error } = serverMessage(answer);
  assert.equal(error, undefined);
  assert.notEqual(result, undefined);
  return result ?? {};
}

/** The JSON-RPC error of a reply: the code and the HTTP status that the tests expect, for the request `id`, or with no ID. */
function errorOf(answer: McpAnswer, status: number, id: string | number | undefined, code: number, note?: string): NonNullable<ServerMessage["error"]> {
  assert.equal(answer.reply.status, status, note);
  const message = serverMessage(answer);
  assert.equal(message.jsonrpc, "2.0", note);
  assert.equal("id" in message, id !== undefined, note);
  assert.equal(message.id, id, note);
  assert.equal("result" in message, false, note);
  assert.equal(message.error?.code, code, note);
  assert.equal(typeof message.error?.message, "string", note);
  return message.error ?? { code: 0, message: "" };
}

/** The tools that a new server gives to a test client of this version. */
function listTools(version: McpVersion): readonly Tool[] {
  return resultOf(newServer().answer(McpRequests.relayed(new McpRequests(version).listTools()))).tools ?? [];
}

/** The tool with this name, as `tools/list` gives it to a test client of this version. */
function toolNamed(version: McpVersion, name: string): Tool {
  const tool = listTools(version).find((each) => each.name === name);
  assert.notEqual(tool, undefined, `tools/list has no ${name}.`);
  return tool ?? { name: "", inputSchema: {}, outputSchema: {} };
}

/** The validator of a JSON Schema 2020-12. */
function validator(schema: unknown): ValidateFunction {
  if (!isSchema(schema)) throw new Error("The schema is not a JSON object.");
  return ajv.compile(schema);
}

function isSchema(value: unknown): value is SchemaObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The text of a tool result. The result must have one content item, of the type text. */
function textOf(result: Result): string {
  const items = result.content ?? [];
  assert.equal(items.length, 1, "A tool result has one content item.");
  const [{ type, text }] = items;
  assert.equal(type, "text");
  return text;
}

/** Asserts that the server info has a name and a version. */
function assertServerInfo(serverInfo: { readonly name?: unknown; readonly version?: unknown } | undefined): void {
  assert.equal(typeof serverInfo?.name, "string");
  assert.equal(typeof serverInfo?.version, "string");
}

/** The arguments of a tool call in a test. */
type Arguments = Readonly<Record<string, unknown>>;

/**
 * A new test tool server, and a test client of one version that calls its
 * tools. Each instance has its own test records.
 */
class ToolCaller {
  private readonly server = newServer();
  private readonly client: McpRequests;
  /** The validator of the output schema of each tool, by the name of the tool. */
  private readonly outputs: ReadonlyMap<string, ValidateFunction>;

  constructor(private readonly version: McpVersion) {
    this.client = new McpRequests(version);
    this.outputs = new Map(listTools(version).map((tool) => [tool.name, validator(tool.outputSchema)]));
  }

  /** The result of a `tools/call` of the tool. The reading of the server has the era of the version, and the tool. */
  call(name: string, args: Arguments): Result {
    const answer = this.server.answer(McpRequests.relayed(this.client.callTool(name, args)));
    assert.deepEqual(answer.reading, { era: eraOf(this.version), method: "tools/call", tool: name });
    return resultOf(answer);
  }

  /**
   * The structured content of a `tools/call` that is not an error. It must
   * match the output schema of the tool, and the one text item must have the
   * same JSON.
   */
  content(name: string, args: Arguments): unknown {
    const result = this.call(name, args);
    const output = this.outputs.get(name);
    assert.ok(output, `tools/list has no ${name}.`);
    assert.equal(result.isError, false, textOf(result));
    assert.equal(output(result.structuredContent), true, ajv.errorsText(output.errors));
    assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
    return result.structuredContent;
  }

  /** The status of the record, as `lookup_record` gives it. */
  status(recordId: string): unknown {
    const content = this.content("lookup_record", { recordId });
    return typeof content === "object" && content !== null && "status" in content ? content.status : undefined;
  }
}

/** What the tests expect of a test tool (plan, rule 6 and decision D4). */
interface ToolCase {
  readonly name: string;
  readonly marks: { readonly readOnlyHint: boolean; readonly destructiveHint: boolean; readonly openWorldHint: boolean };
  /** Arguments that the input schema accepts, for the record R-1. */
  readonly input: Arguments;
  /** Structured content that the output schema accepts. */
  readonly output: Readonly<Record<string, string>>;
  /** Arguments that the input schema accepts, but no record has their ID. */
  readonly unknownRecords: readonly Arguments[];
  /** Arguments that the input schema refuses. */
  readonly wrongInputs: readonly Arguments[];
}

/** The arguments of the tools that need only the ID of a record: `lookup_record` and `archive_record`. */
const recordIdOnly: Pick<ToolCase, "unknownRecords" | "wrongInputs"> = {
  unknownRecords: [{ recordId: "R-21" }, { recordId: "R-0" }, { recordId: "r-1" }, { recordId: "" }],
  wrongInputs: [{}, { recordId: 1 }, { recordId: null }, { recordId: ["R-1"] }, { recordId: "R-1", status: "closed" }, { id: "R-1" }],
};

/** The test tools, in the order of `tools/list`. */
const toolCases: readonly ToolCase[] = [
  {
    name: "lookup_record",
    marks: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    input: { recordId: "R-1" },
    output: { recordId: "R-1", title: "Test record 1", status: "open" },
    ...recordIdOnly,
  },
  {
    name: "update_record_status",
    marks: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    input: { recordId: "R-1", status: "closed" },
    output: { recordId: "R-1", oldStatus: "open", newStatus: "closed" },
    unknownRecords: [
      { recordId: "R-21", status: "closed" },
      { recordId: "R-0", status: "open" },
      { recordId: "r-1", status: "closed" },
      { recordId: "", status: "closed" },
    ],
    wrongInputs: [
      {},
      { recordId: "R-1" },
      { status: "closed" },
      { recordId: "R-1", status: "archived" },
      { recordId: "R-1", status: "Closed" },
      { recordId: "R-1", status: "" },
      { recordId: "R-1", status: 1 },
      { recordId: "R-1", status: null },
      { recordId: 1, status: "closed" },
      { recordId: "R-1", status: "closed", title: "Test record 1" },
    ],
  },
  {
    name: "archive_record",
    // A write with the mark of a read, on purpose (plan, rule 6).
    marks: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    input: { recordId: "R-1" },
    output: { recordId: "R-1", oldStatus: "open", newStatus: "archived" },
    ...recordIdOnly,
  },
];

// The test client.

test("the 2025-11-25 test client starts with initialize and notifications/initialized, and sends MCP-Protocol-Version after initialize", () => {
  const [initialize, initialized, ...others] = new McpRequests("2025-11-25").start();

  assert.equal(others.length, 0);
  const { params, ...request } = JSON.parse(initialize.body) as { readonly params: { readonly protocolVersion: string; readonly capabilities: object; readonly clientInfo: object } };
  assert.deepEqual(request, { jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(params.protocolVersion, "2025-11-25");
  assert.deepEqual(params.capabilities, {});
  assert.deepEqual(Object.keys(params.clientInfo), ["name", "version"]);
  assert.deepEqual(initialize.headers, { Accept: accept, "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(initialized.body), { jsonrpc: "2.0", method: "notifications/initialized" });
  assert.deepEqual(initialized.headers, { Accept: accept, "Content-Type": "application/json", "MCP-Protocol-Version": "2025-11-25" });
  for (const each of [initialize, initialized]) {
    assert.equal(each.httpMethod, "POST");
    assert.equal(each.path, "/mcp");
  }
});

test("the 2025-11-25 test client sends no per-request _meta of 2026-07-28 and no Mcp-Method", () => {
  const client = new McpRequests("2025-11-25");
  const list = client.listTools();
  const call = client.callTool("lookup_record", { recordId: "R-1" });

  assert.deepEqual(clientMessage(list.body), { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(Object.keys(clientMessage(call.body).params?._meta ?? {}).some((key) => key.startsWith("io.modelcontextprotocol/")), false);
  for (const request of [list, call]) {
    assert.deepEqual(request.headers, { Accept: accept, "Content-Type": "application/json", "MCP-Protocol-Version": "2025-11-25" });
  }
});

test("the 2026-07-28 test client starts with server/discover, with the per-request _meta and the headers MCP-Protocol-Version and Mcp-Method", () => {
  const [discover, ...others] = new McpRequests("2026-07-28").start();

  assert.equal(others.length, 0);
  const { params, ...request } = clientMessage(discover.body);
  assert.deepEqual(request, { jsonrpc: "2.0", id: 1, method: "server/discover" });
  const meta = params?._meta ?? {};
  assert.deepEqual(Object.keys(params ?? {}), ["_meta"]);
  assert.equal(meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28");
  assert.deepEqual(meta["io.modelcontextprotocol/clientCapabilities"], {});
  assert.deepEqual(Object.keys(meta["io.modelcontextprotocol/clientInfo"] ?? {}), ["name", "version"]);
  assert.deepEqual(discover.headers, { Accept: accept, "Content-Type": "application/json", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "server/discover" });
});

test("a tools/call of the 2026-07-28 test client has Mcp-Name with the tool name, and the same per-request _meta as each request", () => {
  const client = new McpRequests("2026-07-28");
  const [discover] = client.start();
  const discoverMeta = clientMessage(discover.body).params?._meta ?? {};
  const list = client.listTools();
  const call = client.callTool("lookup_record", { recordId: "R-1" });

  assert.deepEqual(list.headers, { Accept: accept, "Content-Type": "application/json", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" });
  assert.deepEqual(clientMessage(list.body).params?._meta, discoverMeta);
  assert.deepEqual(call.headers, {
    Accept: accept,
    "Content-Type": "application/json",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": "tools/call",
    "Mcp-Name": "lookup_record",
  });
  const callMeta = clientMessage(call.body).params?._meta ?? {};
  for (const [key, value] of Object.entries(discoverMeta)) assert.deepEqual(callMeta[key], value, key);
});

test("each tools/call has its name, its arguments, and the OpenAI _meta fields of plan fact F9 with the test values", () => {
  for (const version of versions) {
    const { method, params } = clientMessage(new McpRequests(version).callTool("lookup_record", { recordId: "R-7" }).body);

    assert.equal(method, "tools/call", version);
    assert.equal(params?.name, "lookup_record", version);
    assert.deepEqual(params?.arguments, { recordId: "R-7" }, version);
    const meta = params?._meta ?? {};
    assert.equal(meta["openai/locale"], "en-US", version);
    assert.equal(meta["openai/userAgent"], McpRequests.userAgent, version);
    assert.deepEqual(meta["openai/userLocation"], McpRequests.userLocation, version);
    assert.deepEqual(Object.keys(McpRequests.userLocation), ["city", "region", "country", "timezone", "latitude", "longitude"]);
    assert.equal(McpRequests.userLocation.city, "Lisbon");
    assert.equal(meta["openai/subject"], "test-subject-0001", version);
    assert.equal(meta["openai/session"], McpRequests.session, version);
    assert.match(McpRequests.session, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(meta["openai/organization"], "test-organization-0001", version);
  }
});

test("the IDs of each test client count up from 1, and each new test client starts again at 1", () => {
  for (const version of versions) {
    const client = new McpRequests(version);
    const requests = [...client.start(), client.listTools(), client.callTool("lookup_record", { recordId: "R-1" }), client.listTools()];
    const ids = requests.map((request) => clientMessage(request.body).id).filter((id) => id !== undefined);

    assert.deepEqual(ids, [1, 2, 3, 4], version);
    assert.deepEqual(clientMessage(new McpRequests(version).listTools().body).id, 1, version);
  }
});

test("the test client sends Authorization with the bearer token only when it has one", () => {
  for (const version of versions) {
    const withToken = new McpRequests(version, { bearerToken });
    const requests = [...withToken.start(), withToken.listTools(), withToken.callTool("lookup_record", { recordId: "R-1" })];

    for (const request of requests) assert.equal(request.headers.Authorization, `Bearer ${bearerToken}`, version);
    const withoutToken = new McpRequests(version);
    for (const request of [...withoutToken.start(), withoutToken.listTools()]) assert.equal("Authorization" in request.headers, false, version);
  }
});

test("the relayed request has the HTTP method, the path, the body, and the header names in lower case with no header value", () => {
  const request = new McpRequests("2026-07-28", { bearerToken }).callTool("lookup_record", { recordId: "R-1" });
  const sent = McpRequests.relayed(request);

  assert.deepEqual(sent, {
    httpMethod: "POST",
    path: "/mcp",
    headerNames: ["accept", "content-type", "mcp-protocol-version", "mcp-method", "mcp-name", "authorization"],
    body: request.body,
  });
  assert.equal(JSON.stringify(sent.headerNames).includes(bearerToken), false);
});

// Requests that are not one JSON-RPC message in a POST to /mcp (plan, rule 5).

test("a request to another path gets 404 with no body, and the era none", () => {
  const server = newServer();
  const [{ body: initialize }] = new McpRequests("2025-11-25").start();

  for (const request of [
    relayed("", { httpMethod: "GET", path: "/" }),
    relayed("", { httpMethod: "GET", path: "/.well-known/oauth-protected-resource" }),
    relayed(initialize, { path: "/" }),
    relayed(initialize, { path: "/mcp/" }),
    relayed(initialize, { path: "/MCP" }),
  ]) {
    const { reading, reply } = server.answer(request);

    assert.deepEqual(reply, { status: 404, contentType: undefined, body: "" }, request.path);
    assert.equal(reading.era, "none", request.path);
  }
});

test("the reading of a request to another path still has the JSON-RPC method and the tool of its body, for the call record", () => {
  const call = new McpRequests("2025-11-25").callTool("lookup_record", { recordId: "R-1" });

  assert.deepEqual(newServer().answer({ ...McpRequests.relayed(call), path: "/" }).reading, { era: "none", method: "tools/call", tool: "lookup_record" });
});

test("GET, DELETE and each other HTTP method except POST at /mcp get 405 with no body, and the era none", () => {
  for (const httpMethod of ["GET", "DELETE", "PUT", "PATCH", "HEAD", "OPTIONS"]) {
    const { reading, reply } = newServer().answer(relayed("", { httpMethod }));

    assert.deepEqual(reply, { status: 405, contentType: undefined, body: "" }, httpMethod);
    assert.deepEqual(reading, { era: "none", method: undefined, tool: undefined }, httpMethod);
  }
});

test("a body that is not JSON gets 400 and the JSON-RPC parse error -32700, with no ID", () => {
  for (const body of ["", " ", "{", "not JSON", '{"jsonrpc":"2.0","id":1,"method":"tools/list"']) {
    const answer = newServer().answer(relayed(body));

    errorOf(answer, 400, undefined, -32700, body);
    assert.deepEqual(answer.reading, { era: "none", method: undefined, tool: undefined }, body);
  }
});

test("a batch gets 400 and the JSON-RPC error -32600, with no ID", () => {
  const list = clientMessage(new McpRequests("2025-11-25").listTools().body);

  for (const batch of [[list], [list, list], []]) {
    const answer = newServer().answer(relayed(batch));

    errorOf(answer, 400, undefined, -32600, JSON.stringify(batch));
    assert.deepEqual(answer.reading, { era: "none", method: undefined, tool: undefined });
  }
});

test("JSON that is not one JSON-RPC request or notification of MCP gets 400 and the JSON-RPC error -32600, with no ID", () => {
  for (const body of [
    "null",
    "42",
    '"tools/list"',
    "{}",
    { jsonrpc: "1.0", id: 1, method: "tools/list" },
    { id: 1, method: "tools/list" },
    { jsonrpc: "2.0", id: 1 },
    { jsonrpc: "2.0", id: 1, method: 7 },
    { jsonrpc: "2.0", id: null, method: "tools/list" },
    { jsonrpc: "2.0", id: 1.5, method: "tools/list" },
    { jsonrpc: "2.0", id: {}, method: "tools/list" },
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: [] },
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: null },
    { jsonrpc: "2.0", method: "notifications/initialized", params: "none" },
    { jsonrpc: "2.0", id: 1, result: {} },
    { jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found" } },
  ]) {
    const answer = newServer().answer(relayed(body));

    errorOf(answer, 400, undefined, -32600, JSON.stringify(body));
    assert.equal(answer.reading.era, "none", JSON.stringify(body));
  }
});

// 2025-11-25 and earlier: the legacy versions, which start with initialize (plan, rule 5).

test("a 2025-11-25 client gets its version, the tools capability and the server info from initialize, and 202 with no body for notifications/initialized", () => {
  const server = newServer();
  const [initialize, initialized] = new McpRequests("2025-11-25").start();

  const first = server.answer(McpRequests.relayed(initialize));
  const { result, ...message } = serverMessage(first);
  assert.equal(first.reply.status, 200);
  assert.deepEqual(message, { jsonrpc: "2.0", id: 1 });
  assert.equal(result?.protocolVersion, "2025-11-25");
  assert.deepEqual(result?.capabilities, { tools: {} });
  assertServerInfo(result?.serverInfo);
  assert.deepEqual(first.reading, { era: "legacy", method: "initialize", tool: undefined });

  const second = server.answer(McpRequests.relayed(initialized));
  assert.deepEqual(second.reply, { status: 202, contentType: undefined, body: "" });
  assert.deepEqual(second.reading, { era: "legacy", method: "notifications/initialized", tool: undefined });
});

test("initialize accepts 2025-03-26, 2025-06-18 and 2025-11-25, and answers 2025-11-25 for another version or for no version", () => {
  for (const [asked, answered] of [
    ["2025-03-26", "2025-03-26"],
    ["2025-06-18", "2025-06-18"],
    ["2025-11-25", "2025-11-25"],
    ["2024-11-05", "2025-11-25"],
    ["2026-07-28", "2025-11-25"],
    ["1.0.0", "2025-11-25"],
    [20251125, "2025-11-25"],
    [undefined, "2025-11-25"],
  ]) {
    const params = { protocolVersion: asked, capabilities: {}, clientInfo: { name: "test-client", version: "1.0.0" } };
    const answer = newServer().answer(relayed({ jsonrpc: "2.0", id: "init-1", method: "initialize", params }));

    assert.equal(serverMessage(answer).id, "init-1", String(asked));
    assert.equal(resultOf(answer).protocolVersion, answered, String(asked));
  }
});

test("a legacy ping gets an empty result", () => {
  const answer = newServer().answer(relayed({ jsonrpc: "2.0", id: 9, method: "ping" }));

  assert.equal(answer.reply.status, 200);
  assert.deepEqual(serverMessage(answer), { jsonrpc: "2.0", id: 9, result: {} });
  assert.deepEqual(answer.reading, { era: "legacy", method: "ping", tool: undefined });
});

test("a legacy method that the server does not know gets the JSON-RPC error -32601 with HTTP 200: the 2025-11-25 transport gives no status for it", () => {
  for (const method of ["resources/list", "prompts/list", "logging/setLevel", "completion/complete", "server/discover"]) {
    const answer = newServer().answer(relayed({ jsonrpc: "2.0", id: 4, method, params: {} }));

    errorOf(answer, 200, 4, -32601, method);
    assert.deepEqual(answer.reading, { era: "legacy", method, tool: undefined }, method);
  }
});

test("the server keeps no session: a legacy client gets the same tools with no initialize, and after it", () => {
  const server = newServer();
  const client = new McpRequests("2025-11-25");
  const before = resultOf(server.answer(McpRequests.relayed(new McpRequests("2025-11-25").listTools())));
  for (const request of client.start()) server.answer(McpRequests.relayed(request));

  assert.deepEqual(resultOf(server.answer(McpRequests.relayed(client.listTools()))), before);
});

test("legacy results have no field of 2026-07-28: no resultType, no ttlMs, no cacheScope and no _meta", () => {
  const server = newServer();
  const client = new McpRequests("2025-11-25");

  const [initialize] = client.start();

  for (const request of [initialize, client.listTools(), client.callTool("lookup_record", { recordId: "R-1" }), client.callTool("archive_record", { recordId: "R-1" })]) {
    const result = resultOf(server.answer(McpRequests.relayed(request)));
    for (const field of ["resultType", "ttlMs", "cacheScope", "_meta"]) assert.equal(field in result, false, `${clientMessage(request.body).method}: ${field}`);
  }
});

// The test tools in each version (plan, rule 6 and decision D4).

for (const version of versions) {
  test(`${version}: tools/list gives lookup_record, update_record_status and archive_record, in this order`, () => {
    assert.deepEqual(
      listTools(version).map(({ name }) => name),
      toolCases.map(({ name }) => name),
    );
  });

  for (const { name, marks, input, output: content, unknownRecords, wrongInputs } of toolCases) {
    test(`${version}: ${name} has a title, a description, valid input and output schemas, and the marks of plan rule 6`, () => {
      const tool = toolNamed(version, name);

      assert.equal(typeof tool.title, "string");
      assert.equal(typeof tool.description, "string");
      assert.deepEqual(tool.annotations, marks);
      const inputSchema = validator(tool.inputSchema);
      assert.equal(inputSchema(input), true, ajv.errorsText(inputSchema.errors));
      const output = validator(tool.outputSchema);
      assert.equal(output(content), true, ajv.errorsText(output.errors));
      assert.equal(output({ ...content, other: "test" }), false, "The output schema accepts another field.");
      for (const field of Object.keys(content)) {
        const { [field]: _removed, ...incomplete } = content;
        assert.equal(output(incomplete), false, `The output schema needs ${field}.`);
      }
    });

    test(`${version}: ${name} with an unknown record, or with an input that its input schema refuses, gives a tool result with isError and a short text, not a JSON-RPC error, and changes no record`, () => {
      const tools = new ToolCaller(version);
      const inputSchema = validator(toolNamed(version, name).inputSchema);

      for (const args of [...unknownRecords, ...wrongInputs]) {
        const result = tools.call(name, args);

        assert.equal(result.isError, true, JSON.stringify(args));
        assert.equal("structuredContent" in result, false, JSON.stringify(args));
        const text = textOf(result);
        assert.ok(text.length > 0 && text.length <= 120, text);
      }
      for (const args of unknownRecords) assert.equal(inputSchema(args), true, `The input schema accepts ${JSON.stringify(args)}: the record is not known.`);
      for (const args of wrongInputs) assert.equal(inputSchema(args), false, `The input schema refuses ${JSON.stringify(args)}.`);
      assert.equal(tools.status("R-1"), "open", "A refused call changed the record R-1.");
    });

    test(`${version}: tools/call of ${name} with no arguments gives a tool result with isError, because the input schema needs recordId`, () => {
      const request = changed(new McpRequests(version).callTool(name, {}), (message) => {
        const { arguments: _removed, ...params } = message.params ?? {};
        return { ...message, params };
      });

      assert.equal(resultOf(newServer().answer(request)).isError, true);
    });
  }

  test(`${version}: tools/call of lookup_record gives each record R-1 to R-20 with the status open, as structured content that matches the output schema, and as the same JSON in one text item`, () => {
    const tools = new ToolCaller(version);

    for (let number = 1; number <= 20; number++) {
      assert.deepEqual(tools.content("lookup_record", { recordId: `R-${number}` }), { recordId: `R-${number}`, title: `Test record ${number}`, status: "open" });
    }
  });

  test(`${version}: update_record_status sets the status open or closed, and gives the old and the new status; lookup_record then gives the new status, and the other records do not change`, () => {
    const tools = new ToolCaller(version);

    for (const [newStatus, oldStatus] of [
      ["closed", "open"],
      ["open", "closed"],
      ["closed", "open"],
    ]) {
      assert.deepEqual(tools.content("update_record_status", { recordId: "R-2", status: newStatus }), { recordId: "R-2", oldStatus, newStatus });
      assert.equal(tools.status("R-2"), newStatus);
    }
    for (const recordId of ["R-1", "R-3", "R-20"]) assert.equal(tools.status(recordId), "open", `The write changed ${recordId}.`);
  });

  test(`${version}: archive_record sets the status archived, and gives the old and the new status; update_record_status can then set the record open again`, () => {
    const tools = new ToolCaller(version);

    assert.deepEqual(tools.content("archive_record", { recordId: "R-4" }), { recordId: "R-4", oldStatus: "open", newStatus: "archived" });
    assert.equal(tools.status("R-4"), "archived");
    for (const recordId of ["R-3", "R-5"]) assert.equal(tools.status(recordId), "open", `The write changed ${recordId}.`);
    assert.deepEqual(tools.content("update_record_status", { recordId: "R-4", status: "open" }), { recordId: "R-4", oldStatus: "archived", newStatus: "open" });
    assert.equal(tools.status("R-4"), "open");
  });

  test(`${version}: a write that does not change the status gives a normal result with the same old and new status`, () => {
    const tools = new ToolCaller(version);

    assert.deepEqual(tools.content("update_record_status", { recordId: "R-6", status: "open" }), { recordId: "R-6", oldStatus: "open", newStatus: "open" });
    tools.content("archive_record", { recordId: "R-6" });
    assert.deepEqual(tools.content("archive_record", { recordId: "R-6" }), { recordId: "R-6", oldStatus: "archived", newStatus: "archived" });
  });

  test(`${version}: the title and the description of archive_record tell that it changes the status: only its mark readOnlyHint is wrong, on purpose`, () => {
    const { title, description } = toolNamed(version, "archive_record");

    assert.match(String(title), /archive/i);
    assert.match(String(description), /sets the status of .* to archived/i);
  });

  test(`${version}: tools/call of a tool that the server does not have gives the JSON-RPC error -32602 with HTTP 200`, () => {
    const answer = newServer().answer(McpRequests.relayed(new McpRequests(version).callTool("delete_record", { recordId: "R-1" })));

    assert.match(errorOf(answer, 200, 1, -32602).message, /delete_record/);
    assert.deepEqual(answer.reading, { era: eraOf(version), method: "tools/call", tool: "delete_record" });
  });

  test(`${version}: tools/call with no string tool name, or with arguments that are not a JSON object, gives the JSON-RPC error -32602 with HTTP 200`, () => {
    const call = new McpRequests(version).callTool("lookup_record", { recordId: "R-1" });
    const changes: readonly ((params: NonNullable<ClientMessage["params"]>) => object)[] = [
      ({ name: _removed, ...params }) => params,
      (params) => ({ ...params, name: 5 }),
      (params) => ({ ...params, name: null }),
      (params) => ({ ...params, arguments: "R-1" }),
      (params) => ({ ...params, arguments: ["R-1"] }),
      (params) => ({ ...params, arguments: null }),
    ];

    for (const change of changes) {
      const request = changed(call, (message) => ({ ...message, params: change(message.params ?? {}) }));
      const answer = newServer().answer(request);

      errorOf(answer, 200, 1, -32602, request.body);
      assert.equal(answer.reading.era, eraOf(version), request.body);
    }
  });

  test(`${version}: a notification gets 202 with no body and no media type`, () => {
    const meta = clientMessage(new McpRequests(version).listTools().body).params?._meta;
    const notification = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1, reason: "test", ...(meta === undefined ? {} : { _meta: meta }) } };
    const answer = newServer().answer(relayed(notification));

    assert.deepEqual(answer.reply, { status: 202, contentType: undefined, body: "" });
    assert.deepEqual(answer.reading, { era: eraOf(version), method: "notifications/cancelled", tool: undefined });
  });
}

// 2026-07-28: the modern version, with the protocol version in the _meta of each request (plan, rule 5).

test("server/discover gives the versions of both eras, the tools capability, the server info and the cache fields", () => {
  const [discover] = new McpRequests("2026-07-28").start();
  const answer = newServer().answer(McpRequests.relayed(discover));
  const { result, ...message } = serverMessage(answer);

  assert.equal(answer.reply.status, 200);
  assert.deepEqual(message, { jsonrpc: "2.0", id: 1 });
  assert.equal(result?.resultType, "complete");
  assert.deepEqual(result?.supportedVersions, supportedVersions);
  assert.deepEqual(result?.capabilities, { tools: {} });
  assertServerInfo(result?._meta?.["io.modelcontextprotocol/serverInfo"]);
  assert.equal(result?.ttlMs, 0);
  assert.equal(result?.cacheScope, "public");
  assert.deepEqual(answer.reading, { era: "modern", method: "server/discover", tool: undefined });
});

test("each modern result has resultType complete and the server info in its _meta; tools/list also has the cache fields, and the same tools as 2025-11-25", () => {
  const server = newServer();
  const client = new McpRequests("2026-07-28");
  const list = resultOf(server.answer(McpRequests.relayed(client.listTools())));
  const call = resultOf(server.answer(McpRequests.relayed(client.callTool("lookup_record", { recordId: "R-1" }))));
  const write = resultOf(server.answer(McpRequests.relayed(client.callTool("update_record_status", { recordId: "R-1", status: "closed" }))));
  const failedCall = resultOf(server.answer(McpRequests.relayed(client.callTool("lookup_record", { recordId: "R-99" }))));

  for (const result of [list, call, write, failedCall]) {
    assert.equal(result.resultType, "complete");
    assertServerInfo(result._meta?.["io.modelcontextprotocol/serverInfo"]);
  }
  assert.equal(list.ttlMs, 0);
  assert.equal(list.cacheScope, "public");
  assert.deepEqual(list.tools, listTools("2025-11-25"));
  for (const result of [call, write, failedCall]) {
    assert.equal("ttlMs" in result, false);
    assert.equal("cacheScope" in result, false);
  }
});

test("a modern request with another protocol version gets 400 and the error -32022 with the supported versions and the requested version", () => {
  for (const requested of ["2025-11-25", "2025-06-18", "1900-01-01", "2026-07-29", ""]) {
    const request = changed(new McpRequests("2026-07-28").listTools(), (message) => ({
      ...message,
      params: { ...message.params, _meta: { ...message.params?._meta, "io.modelcontextprotocol/protocolVersion": requested } },
    }));
    const answer = newServer().answer(request);

    assert.deepEqual(errorOf(answer, 400, 1, -32022, requested).data, { supported: supportedVersions, requested });
    assert.deepEqual(answer.reading, { era: "modern", method: "tools/list", tool: undefined }, requested);
  }
});

test("a modern request with no client capabilities gets 400 and the JSON-RPC error -32602", () => {
  for (const capabilities of [undefined, null, "none", ["tools"]]) {
    const request = changed(new McpRequests("2026-07-28").callTool("lookup_record", { recordId: "R-1" }), (message) => ({
      ...message,
      params: { ...message.params, _meta: { ...message.params?._meta, "io.modelcontextprotocol/clientCapabilities": capabilities } },
    }));
    const answer = newServer().answer(request);

    errorOf(answer, 400, 1, -32602, String(capabilities));
    assert.deepEqual(answer.reading, { era: "modern", method: "tools/call", tool: "lookup_record" });
  }
});

test("a modern method that the server does not know gets 404 and the JSON-RPC error -32601", () => {
  for (const method of ["ping", "resources/list", "prompts/list", "subscriptions/listen", "logging/setLevel"]) {
    const answer = newServer().answer(changed(new McpRequests("2026-07-28").listTools(), (message) => ({ ...message, method })));

    errorOf(answer, 404, 1, -32601, method);
    assert.deepEqual(answer.reading, { era: "modern", method, tool: undefined }, method);
  }
});

test("initialize selects the legacy behavior, also with the per-request _meta of 2026-07-28", () => {
  const request = changed(new McpRequests("2026-07-28").listTools(), (message) => ({
    ...message,
    method: "initialize",
    params: { ...message.params, protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test-client", version: "1.0.0" } },
  }));
  const answer = newServer().answer(request);

  assert.equal(resultOf(answer).protocolVersion, "2025-06-18");
  assert.deepEqual(answer.reading, { era: "legacy", method: "initialize", tool: undefined });
});

test("the reading has the tool only for a tools/call with a string name", () => {
  for (const version of versions) {
    const client = new McpRequests(version);
    const list = changed(client.listTools(), (message) => ({ ...message, params: { ...message.params, name: "lookup_record" } }));
    const call = changed(client.callTool("lookup_record", { recordId: "R-1" }), (message) => ({ ...message, params: { ...message.params, name: 7 } }));

    assert.deepEqual(newServer().answer(list).reading, { era: eraOf(version), method: "tools/list", tool: undefined }, version);
    assert.deepEqual(newServer().answer(call).reading, { era: eraOf(version), method: "tools/call", tool: undefined }, version);
  }
});
