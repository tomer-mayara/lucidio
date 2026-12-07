import type { McpAnswer, McpHttpRequest, McpReading } from "../../../src/test-relay/tool-server/mcp-exchange.ts";

/**
 * A tool server for the unit tests of the laptop part. It keeps each
 * request, and gives the same answer to each. When the test sets a failure,
 * it throws that error instead.
 */
export class FakeToolServer {
  /** What the server finds in each request, unless the test gives another answer. */
  private static readonly reading: McpReading = { era: "modern", method: "tools/list", tool: undefined };

  /** Each request that the server got, in their order. */
  readonly requests: McpHttpRequest[] = [];
  /** When set, `answer()` throws this error, as a tool server with a fault. */
  failure: Error | undefined;

  constructor(
    /** The answer to each request. */
    readonly reply: McpAnswer = {
      reading: FakeToolServer.reading,
      reply: { status: 200, contentType: "application/json", body: '{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}' },
    },
  ) {}

  answer(request: McpHttpRequest): McpAnswer {
    this.requests.push(request);
    if (this.failure !== undefined) throw this.failure;
    return this.reply;
  }
}
