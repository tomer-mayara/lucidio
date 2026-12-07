/**
 * The boundary between the test tool server and the parts that carry its
 * requests: the relay, the link and the call record (plan of Phase 0 task 6,
 * rules 1, 5 and 7).
 */

/** One HTTP request that the relay sent to the laptop part. It has no header values (plan, rule 1). */
export interface McpHttpRequest {
  /** The HTTP method, for example `POST`, in capital letters. */
  readonly httpMethod: string;
  /** The path of the address, with no query, for example `/mcp`. */
  readonly path: string;
  /** The names of the request headers, in lower case. */
  readonly headerNames: readonly string[];
  /** The body as text. Empty when the request has no body. */
  readonly body: string;
}

/**
 * The MCP version family of a request (plan, rule 5). `legacy` is 2025-11-25
 * and earlier, which start with `initialize`. `modern` is 2026-07-28, which
 * puts the protocol version in the `_meta` of each request. `none` is a
 * request that is not a JSON-RPC message, for example a GET. The laptop part
 * also gives `none` to a request that the server failed on (plan, item 4).
 */
export type McpEra = "legacy" | "modern" | "none";

/** What the server found in a request, for the call record (plan, rule 7). */
export interface McpReading {
  readonly era: McpEra;
  /** The JSON-RPC method, or undefined when the body has none. */
  readonly method: string | undefined;
  /** The tool of a `tools/call`, or undefined. */
  readonly tool: string | undefined;
}

/** The HTTP reply of the server. */
export interface McpHttpReply {
  readonly status: number;
  /** The media type of the body, or undefined when the reply has no body. */
  readonly contentType: string | undefined;
  /** The body as text. Empty when the reply has no body. */
  readonly body: string;
}

/** The answer of the server to one HTTP request. */
export interface McpAnswer {
  readonly reading: McpReading;
  readonly reply: McpHttpReply;
}
