import type { McpHttpRequest } from "../../../src/test-relay/tool-server/mcp-exchange.ts";

/** The MCP version of a test client: legacy 2025-11-25, or modern 2026-07-28 (plan of Phase 0 task 6, fact F14). */
export type McpVersion = "2025-11-25" | "2026-07-28";

/** One HTTP request of a test client, with its header values. */
export interface McpClientRequest {
  readonly httpMethod: "POST";
  readonly path: "/mcp";
  /** Each header with its value, with the names as the specification writes them. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** A JSON object in a request. */
type JsonObject = Readonly<Record<string, unknown>>;

/**
 * Makes the HTTP requests of an MCP client that acts as the AI product (plan
 * of Phase 0 task 6, "Scenarios"). Each request is a POST of one JSON-RPC
 * message to `/mcp`, with the headers that a client of its version sends:
 *
 * - each request: `Accept` with both media types and `Content-Type`
 *   (Streamable HTTP of 2025-11-25 and 2026-07-28);
 * - 2025-11-25: `MCP-Protocol-Version` on each request after `initialize`;
 * - 2026-07-28: `MCP-Protocol-Version` and `Mcp-Method` on each request, and
 *   `Mcp-Name` on a `tools/call`. Each request has the per-request `_meta`
 *   fields: the protocol version, the client capabilities and the client
 *   information;
 * - `Authorization: Bearer <token>` when the client has a bearer token.
 *
 * Each `tools/call` also has the `_meta` fields that ChatGPT sends (plan,
 * fact F9), with fixed test values. The static fields give these values, so
 * that a test can look for them in a file. The option `session` gives
 * another value to `openai/session`, for example the conversation ID that the
 * test AI product shows (plan, decision D6). The JSON-RPC IDs of each
 * instance count up from 1. A notification has no ID.
 *
 * The test client sends no session ID: the test tool server sends none.
 * Thus it cannot send one back.
 */
export class McpRequests {
  /** `openai/locale` of each tool call. */
  static readonly locale = "en-US";
  /** `openai/userAgent` of each tool call. */
  static readonly userAgent = "LucidioTestClient/1.0 (test)";
  /** `openai/userLocation` of each tool call: a coarse location, with the fields of the Apps SDK reference. */
  static readonly userLocation: Readonly<{ city: string; region: string; country: string; timezone: string; latitude: number; longitude: number }> = {
    city: "Lisbon",
    region: "Lisbon",
    country: "PT",
    timezone: "Europe/Lisbon",
    latitude: 38.7223,
    longitude: -9.1393,
  };
  /** `openai/subject` of each tool call: the anonymized user ID. */
  static readonly subject = "test-subject-0001";
  /** `openai/session` of each tool call when the options give no session: the anonymized conversation ID, a fixed test UUID. */
  static readonly session = "11111111-2222-4333-8444-555555555555";
  /** `openai/organization` of each tool call: the anonymized organization ID. */
  static readonly organization = "test-organization-0001";

  private static readonly clientInfo = { name: "lucidio-test-client", version: "1.0.0" };

  /** The `_meta` fields of a tool call whose values the data rules of the call record change (plan, rule 8). */
  private static readonly changedMeta: readonly string[] = ["openai/userLocation", "openai/subject", "openai/session", "openai/organization"];

  /** The JSON-RPC ID of the next request. */
  private nextId = 1;

  constructor(
    private readonly version: McpVersion,
    private readonly options: { readonly bearerToken?: string; readonly session?: string } = {},
  ) {}

  /**
   * The requests that the client sends first, in their order. 2025-11-25:
   * `initialize`, and then the notification `notifications/initialized`.
   * 2026-07-28: `server/discover`.
   */
  start(): McpClientRequest[] {
    if (this.version === "2026-07-28") return [this.request("server/discover")];
    return [
      this.request("initialize", { protocolVersion: this.version, capabilities: {}, clientInfo: McpRequests.clientInfo }),
      this.post({ jsonrpc: "2.0", method: "notifications/initialized" }),
    ];
  }

  listTools(): McpClientRequest {
    return this.request("tools/list");
  }

  /** A `tools/call` of the tool `name`. The name must be safe in a header: the client does not encode it for `Mcp-Name`. */
  callTool(name: string, args: JsonObject): McpClientRequest {
    return this.request("tools/call", { name, arguments: args }, this.openAiMeta());
  }

  /** The request as the relay sends it to the laptop part: the header names in lower case, and no header value (plan, rule 1). */
  static relayed(request: McpClientRequest): McpHttpRequest {
    return {
      httpMethod: request.httpMethod,
      path: request.path,
      headerNames: Object.keys(request.headers).map((name) => name.toLowerCase()),
      body: request.body,
    };
  }

  /**
   * The JSON of a request body, to compare a body in the call record with the
   * body that the client sent. The data rules of the call record change the
   * values of the location, the subject, the session and the organization in
   * `_meta` (plan, rule 8). Thus each of these fields has the value `true`
   * here, at each depth. Each other part of the body stays.
   */
  static comparable(body: string): unknown {
    return JSON.parse(body, (name: string, value: unknown) => (McpRequests.changedMeta.includes(name) ? true : value));
  }

  /** The `_meta` fields of a tool call of ChatGPT (plan, fact F9), with the session of the options, or the fixed session. */
  private openAiMeta(): JsonObject {
    return {
      "openai/locale": McpRequests.locale,
      "openai/userAgent": McpRequests.userAgent,
      "openai/userLocation": McpRequests.userLocation,
      "openai/subject": McpRequests.subject,
      "openai/session": this.options.session ?? McpRequests.session,
      "openai/organization": McpRequests.organization,
    };
  }

  /**
   * A request with the next ID. 2026-07-28 puts the per-request fields first
   * in `_meta`. 2025-11-25 sends `params` only when it has a field.
   */
  private request(method: string, params: JsonObject = {}, meta: JsonObject = {}): McpClientRequest {
    const allMeta = this.version === "2026-07-28" ? { ...this.modernMeta(), ...meta } : meta;
    const allParams = Object.keys(allMeta).length === 0 ? params : { ...params, _meta: allMeta };
    return this.post({ jsonrpc: "2.0", id: this.nextId++, method, ...(Object.keys(allParams).length === 0 ? {} : { params: allParams }) });
  }

  /** The per-request `_meta` fields of 2026-07-28. */
  private modernMeta(): JsonObject {
    return {
      "io.modelcontextprotocol/protocolVersion": this.version,
      "io.modelcontextprotocol/clientInfo": McpRequests.clientInfo,
      "io.modelcontextprotocol/clientCapabilities": {},
    };
  }

  /** A POST of the message. In 2025-11-25, only `initialize` has no `MCP-Protocol-Version`: the version is not known before it. */
  private post(message: JsonObject & { readonly method: string; readonly params?: JsonObject }): McpClientRequest {
    const headers: Record<string, string> = { Accept: "application/json, text/event-stream", "Content-Type": "application/json" };
    if (message.method !== "initialize") headers["MCP-Protocol-Version"] = this.version;
    if (this.version === "2026-07-28") {
      headers["Mcp-Method"] = message.method;
      const name = message.params?.name;
      if (message.method === "tools/call" && typeof name === "string") headers["Mcp-Name"] = name;
    }
    if (this.options.bearerToken !== undefined) headers.Authorization = `Bearer ${this.options.bearerToken}`;
    return { httpMethod: "POST", path: "/mcp", headers, body: JSON.stringify(message) };
  }
}
