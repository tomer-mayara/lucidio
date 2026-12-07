import type { McpAnswer, McpEra, McpHttpReply, McpHttpRequest } from "./mcp-exchange.ts";
import type { TestRecords } from "./test-records.ts";
import { type JsonObject, TestTools } from "./test-tools.ts";

/** The ID of a JSON-RPC request. MCP allows a string or an integer, and not null. */
type RequestId = string | number;

/** A JSON-RPC error, and the HTTP status of its reply. */
interface RpcError {
  readonly status: number;
  readonly code: number;
  readonly message: string;
  readonly data?: JsonObject;
}

/** The result of a method, or its JSON-RPC error. */
type Outcome = { readonly result: JsonObject } | { readonly error: RpcError };

/** Checks of a value after `JSON.parse`. */
class Json {
  /** True when the value is a JSON object: not null and not an array. */
  static isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /** True when the value is a JSON-RPC ID of MCP: a string or an integer. */
  static isRequestId(value: unknown): value is RequestId {
    return typeof value === "string" || Number.isInteger(value);
  }
}

/** One JSON-RPC request or notification of MCP. A notification has no ID. */
class McpMessage {
  constructor(
    readonly id: RequestId | undefined,
    readonly method: string,
    readonly params: JsonObject,
  ) {}

  /** `params._meta`, or an empty object. */
  get meta(): JsonObject {
    return Json.isObject(this.params._meta) ? this.params._meta : {};
  }

  /**
   * The protocol version of a modern message: the string in
   * `_meta["io.modelcontextprotocol/protocolVersion"]`. Undefined for a
   * legacy message. `initialize` is always legacy (plan, rule 5).
   */
  get modernVersion(): string | undefined {
    const version = this.meta["io.modelcontextprotocol/protocolVersion"];
    return this.method !== "initialize" && typeof version === "string" ? version : undefined;
  }

  get era(): "legacy" | "modern" {
    return this.modernVersion === undefined ? "legacy" : "modern";
  }
}

/** The body of a request, read as JSON. */
class McpBody {
  private constructor(
    /** The body as JSON, or undefined when it is not JSON. */
    private readonly json: unknown,
  ) {}

  static read(text: string): McpBody {
    try {
      return new McpBody(JSON.parse(text));
    } catch {
      return new McpBody(undefined);
    }
  }

  /**
   * The JSON-RPC method, when the body is a JSON object with a string
   * `method`. Also when the message is not valid, so that the call record
   * shows what the client tried.
   */
  get method(): string | undefined {
    return Json.isObject(this.json) && typeof this.json.method === "string" ? this.json.method : undefined;
  }

  /** The tool of a `tools/call`: `params.name`, when it is a string. */
  get tool(): string | undefined {
    const name = this.params.name;
    return this.method === "tools/call" && typeof name === "string" ? name : undefined;
  }

  /**
   * The JSON-RPC request or notification of MCP in the body, or why the body
   * is not one. A message has `jsonrpc` "2.0", a string `method`, and an
   * object `params` or none. A request has an ID that is a string or an
   * integer, and a notification has no ID. JSON-RPC also allows `params` as
   * an array, and an ID that is null or a fraction, but MCP does not. A batch
   * is not one message.
   */
  get message(): McpMessage | "not-json" | "not-a-message" {
    const { json, method } = this;
    if (json === undefined) return "not-json";
    if (!Json.isObject(json) || json.jsonrpc !== "2.0" || method === undefined) return "not-a-message";
    if (json.params !== undefined && !Json.isObject(json.params)) return "not-a-message";
    if (!Object.hasOwn(json, "id")) return new McpMessage(undefined, method, this.params);
    return Json.isRequestId(json.id) ? new McpMessage(json.id, method, this.params) : "not-a-message";
  }

  /** `params`, or an empty object when the body has no object `params`. */
  private get params(): JsonObject {
    return Json.isObject(this.json) && Json.isObject(this.json.params) ? this.json.params : {};
  }
}

/**
 * The test MCP server on the laptop (plan of Phase 0 task 6, rules 5 and 6).
 * It answers each HTTP request that the relay sends, with no input or output.
 * It serves the legacy versions 2025-03-26 to 2025-11-25 and the modern
 * version 2026-07-28 at one MCP endpoint, `/mcp`, with the Streamable HTTP
 * transport of each version:
 *
 * - Another path gets 404, and another HTTP method than POST gets 405, with
 *   no body. A reply has no headers, thus a 405 has no `Allow: POST`.
 * - The body of a POST must be one JSON-RPC request or notification. A body
 *   that is not JSON gets 400 and the error -32700. A batch, or other JSON,
 *   gets 400 and the error -32600. These errors have no ID.
 * - A notification gets 202 with no body. A request gets one JSON object,
 *   never a stream of server-sent events.
 * - A request with a string `_meta["io.modelcontextprotocol/protocolVersion"]`
 *   is modern. Another request is legacy, and `initialize` is always legacy.
 * - The server keeps no state between requests, except the test records. It
 *   sends no session ID, and it answers a legacy request also with no
 *   `initialize` before it. Thus it does not know the version of a legacy
 *   client after `initialize`, and its legacy results have the form of
 *   2025-11-25. A client of 2025-03-26 also gets fields that its version
 *   does not have, for example `structuredContent`.
 *
 * The relay sends the names of the headers and no values (plan, rule 1).
 * Thus the server cannot compare `MCP-Protocol-Version`, `Mcp-Method` and
 * `Mcp-Name` with the body, as 2026-07-28 requires, and it does not check
 * `Origin`, `Accept` or `Content-Type`. It also does not refuse a request
 * that has no such header: the call record shows the names of the headers.
 */
export class TestToolServer {
  /** The path of the MCP endpoint. */
  private static readonly path = "/mcp";
  /** The answer of `initialize` to a version that the server does not accept. */
  private static readonly newestLegacyVersion = "2025-11-25";
  /** The versions of 2025-11-25 and earlier that `initialize` accepts. */
  private static readonly legacyVersions: readonly string[] = [TestToolServer.newestLegacyVersion, "2025-06-18", "2025-03-26"];
  /** The modern version, with the protocol version in the `_meta` of each request. */
  private static readonly modernVersion = "2026-07-28";
  /** The versions of both eras, the newest first. */
  private static readonly supportedVersions: readonly string[] = [TestToolServer.modernVersion, ...TestToolServer.legacyVersions];
  /** The JSON-RPC error of a body that is not one message. */
  private static readonly unreadable: Readonly<Record<"not-json" | "not-a-message", RpcError>> = {
    "not-json": { status: 400, code: -32700, message: "Parse error: the body is not JSON." },
    "not-a-message": { status: 400, code: -32600, message: "Invalid Request: the body must be one JSON-RPC request or notification." },
  };
  /**
   * The cache fields that 2026-07-28 requires in the results of
   * `server/discover` and `tools/list`. `ttlMs` 0 tells the client that the
   * result is stale at once, so the call record shows each list request that
   * the AI product sends. The tools are the same for each client: `public`.
   */
  private static readonly cacheFields = { ttlMs: 0, cacheScope: "public" };
  /** The name and the version of the server. */
  private static readonly serverInfo = { name: "lucidio-test-tool-server", title: "Lucidio test tool server", version: "1.0.0" };
  /** The capabilities of the server: only tools. The list of tools does not change, so the server sends no notification of a change. */
  private static readonly capabilities = { tools: {} };

  private readonly tools: TestTools;

  constructor(records: TestRecords) {
    this.tools = new TestTools(records);
  }

  answer(request: McpHttpRequest): McpAnswer {
    const body = McpBody.read(request.body);
    const answer = (era: McpEra, reply: McpHttpReply): McpAnswer => ({ reading: { era, method: body.method, tool: body.tool }, reply });
    if (request.path !== TestToolServer.path) return answer("none", TestToolServer.noBody(404));
    if (request.httpMethod !== "POST") return answer("none", TestToolServer.noBody(405));
    const message = body.message;
    if (typeof message === "string") return answer("none", TestToolServer.error(undefined, TestToolServer.unreadable[message]));
    const { id } = message;
    if (id === undefined) return answer(message.era, TestToolServer.noBody(202));
    const version = message.modernVersion;
    const outcome = version === undefined ? this.legacy(message) : this.modern(message, version);
    return answer(message.era, "result" in outcome ? TestToolServer.json(200, { jsonrpc: "2.0", id, result: outcome.result }) : TestToolServer.error(id, outcome.error));
  }

  /**
   * A request of 2026-07-28. The server supports only this modern version:
   * the legacy versions start with `initialize`. A request that names
   * another version in its `_meta` gets 400 and the error -32022 with the
   * supported versions. A request with no client capabilities gets 400 and
   * -32602. A method that the server does not know, for example `ping`,
   * which 2026-07-28 removed, gets 404 and -32601. Each result has
   * `resultType` and the server info in its `_meta`.
   */
  private modern({ method, params, meta }: McpMessage, version: string): Outcome {
    if (version !== TestToolServer.modernVersion) {
      return TestToolServer.failure(400, -32022, "Unsupported protocol version", { supported: TestToolServer.supportedVersions, requested: version });
    }
    if (!Json.isObject(meta["io.modelcontextprotocol/clientCapabilities"])) {
      return TestToolServer.failure(400, -32602, "Invalid params: _meta must have io.modelcontextprotocol/clientCapabilities.");
    }
    const outcome = this.modernMethod(method, params);
    if ("error" in outcome) return outcome;
    return { result: { resultType: "complete", ...outcome.result, _meta: { "io.modelcontextprotocol/serverInfo": TestToolServer.serverInfo } } };
  }

  private modernMethod(method: string, params: JsonObject): Outcome {
    switch (method) {
      case "server/discover":
        return { result: { supportedVersions: TestToolServer.supportedVersions, capabilities: TestToolServer.capabilities, ...TestToolServer.cacheFields } };
      case "tools/list":
        return { result: { tools: this.tools.list, ...TestToolServer.cacheFields } };
      case "tools/call":
        return this.callTool(params);
      default:
        return TestToolServer.failure(404, -32601, `Method not found: ${method}`);
    }
  }

  /**
   * A request of 2025-11-25 and earlier. `initialize` gives the version that
   * the client asks, when the server accepts it, or else 2025-11-25. A method
   * that the server does not know gets the error -32601 with HTTP 200: the
   * transport of 2025-11-25 gives no status for a JSON-RPC error.
   */
  private legacy({ method, params }: McpMessage): Outcome {
    switch (method) {
      case "initialize":
        return { result: { protocolVersion: TestToolServer.legacyVersion(params.protocolVersion), capabilities: TestToolServer.capabilities, serverInfo: TestToolServer.serverInfo } };
      case "ping":
        return { result: {} };
      case "tools/list":
        return { result: { tools: this.tools.list } };
      case "tools/call":
        return this.callTool(params);
      default:
        return TestToolServer.failure(200, -32601, `Method not found: ${method}`);
    }
  }

  /**
   * A `tools/call` (plan, rule 6). A call with no tool name, with arguments
   * that are not an object, or of a tool that the server does not have is a
   * JSON-RPC error. A call that the tool refuses is a result with `isError`,
   * so that the AI product can correct it.
   */
  private callTool(params: JsonObject): Outcome {
    const { name, arguments: input = {} } = params;
    if (typeof name !== "string") return TestToolServer.failure(200, -32602, "Invalid params: params.name must be the name of a tool.");
    if (!Json.isObject(input)) return TestToolServer.failure(200, -32602, "Invalid params: params.arguments must be a JSON object.");
    const result = this.tools.call(name, input);
    if (result === undefined) return TestToolServer.failure(200, -32602, `Unknown tool: ${name}`);
    if ("error" in result) return { result: { content: [{ type: "text", text: result.error }], isError: true } };
    return { result: { content: [{ type: "text", text: JSON.stringify(result.data) }], structuredContent: result.data, isError: false } };
  }

  /** The version in the answer of `initialize`. */
  private static legacyVersion(asked: unknown): string {
    return typeof asked === "string" && TestToolServer.legacyVersions.includes(asked) ? asked : TestToolServer.newestLegacyVersion;
  }

  private static failure(status: number, code: number, message: string, data?: JsonObject): Outcome {
    return { error: { status, code, message, ...(data === undefined ? {} : { data }) } };
  }

  /** A reply with no body and no media type. */
  private static noBody(status: number): McpHttpReply {
    return { status, contentType: undefined, body: "" };
  }

  /** A JSON-RPC error, with the ID of the request, or with no ID when the server cannot read one. */
  private static error(id: RequestId | undefined, { status, ...error }: RpcError): McpHttpReply {
    return TestToolServer.json(status, { jsonrpc: "2.0", ...(id === undefined ? {} : { id }), error });
  }

  private static json(status: number, message: JsonObject): McpHttpReply {
    return { status, contentType: "application/json", body: JSON.stringify(message) };
  }
}
