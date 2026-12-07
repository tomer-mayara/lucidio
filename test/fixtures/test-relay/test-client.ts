import type { McpClientRequest } from "./mcp-requests.ts";

/** The HTTP reply that the test client got from the relay. */
export interface ClientReply {
  readonly status: number;
  /** The `Content-Type` header, or undefined when the reply has none. */
  readonly contentType: string | undefined;
  /** The body as text. Empty when the reply has no body. */
  readonly body: string;
}

/** A request that the test client sent, and the reply that it got. */
export interface ClientExchange {
  readonly request: McpClientRequest;
  readonly reply: ClientReply;
}

/**
 * The test client that acts as the AI product (plan of Phase 0 task 6,
 * "Scenarios"). It sends each request of `McpRequests` to the relay as a real
 * HTTP request, with its header values, and waits for the reply before it
 * sends the next request. It keeps each request and its reply, in their
 * order.
 */
export class TestClient {
  /** Each request that the client sent, with its reply, in their order. */
  readonly exchanges: ClientExchange[] = [];

  constructor(
    /** The address of the relay, for example `http://127.0.0.1:53211/`. */
    private readonly relay: URL,
  ) {}

  /** Sends the request to the relay. Resolves with the reply. */
  async send(request: McpClientRequest): Promise<ClientReply> {
    const response = await fetch(new URL(request.path, this.relay), { method: request.httpMethod, headers: request.headers, body: request.body });
    const reply = { status: response.status, contentType: response.headers.get("content-type") ?? undefined, body: await response.text() };
    this.exchanges.push({ request, reply });
    return reply;
  }

  /** Sends the requests one after the other. Resolves with their replies, in their order. */
  async sendAll(requests: readonly McpClientRequest[]): Promise<ClientReply[]> {
    const replies: ClientReply[] = [];
    for (const request of requests) replies.push(await this.send(request));
    return replies;
  }
}
