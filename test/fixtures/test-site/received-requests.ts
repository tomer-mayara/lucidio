import type { IncomingMessage } from "node:http";
import { RequestBody } from "./request-body.ts";

/** A header of a request: its name, as the client wrote it, and its value. */
type Header = readonly [name: string, value: string];

/** A request that the test site received. */
export interface ReceivedRequest {
  readonly method: string;
  /** The path and the query, as in the request line, for example `/backend-api/me`. */
  readonly target: string;
  /** The headers, in the order of the request. */
  readonly headers: readonly Header[];
  /** The bytes of the body. Empty when the request has no body, and for a WebSocket upgrade. */
  readonly body: Buffer;
}

/** A request that the list keeps. The body comes later. */
interface KeptRequest extends Omit<ReceivedRequest, "body"> {
  readonly body: Promise<Buffer>;
}

/**
 * The requests that the test site received, in their order, also each
 * WebSocket upgrade request. Of each request, the list keeps the method, the
 * path and the query, the headers in their order, and the bytes of the body.
 * A scenario can compare them.
 *
 * The list reads each body with `RequestBody`, as the handlers of the site
 * do. Thus the list and the handler get the same bytes, also when the
 * handler starts to read late.
 *
 * A site that does not compare its requests makes a list that keeps nothing.
 * Then the list reads no body.
 */
export class ReceivedRequests {
  private kept: KeptRequest[] = [];

  constructor(
    /** False when the list keeps nothing. Then `take()` always gives an empty list. */
    private readonly keeps: boolean,
  ) {}

  /** Keeps a request, and starts to read its body. */
  keep(request: IncomingMessage): void {
    if (this.keeps) this.kept.push({ ...ReceivedRequests.head(request), body: RequestBody.of(request) });
  }

  /** Keeps a WebSocket upgrade request. It has no body: the data after its headers are frames. */
  keepUpgrade(request: IncomingMessage): void {
    if (this.keeps) this.kept.push({ ...ReceivedRequests.head(request), body: Promise.resolve(Buffer.alloc(0)) });
  }

  /**
   * Resolves with the requests that the site received since the last call, in
   * their order, when their bodies have ended. Then the list starts again.
   * Rejects when the body of a request stopped before its end.
   */
  async take(): Promise<ReceivedRequest[]> {
    const taken = this.kept;
    this.kept = [];
    return Promise.all(taken.map(async ({ body, ...head }) => ({ ...head, body: await ReceivedRequests.whole(head, body) })));
  }

  /** The method, the path and the query, and the headers of a request. */
  private static head(request: IncomingMessage): Omit<ReceivedRequest, "body"> {
    const { rawHeaders } = request;
    const headers: Header[] = [];
    // Node gives the headers as one list: a name, its value, the next name, and so on.
    for (let index = 0; index + 1 < rawHeaders.length; index += 2) headers.push([rawHeaders[index] ?? "", rawHeaders[index + 1] ?? ""]);
    return { method: request.method ?? "", target: request.url ?? "", headers };
  }

  /** The bytes of the body. Rejects with an error that names the request when the body stopped before its end. */
  private static async whole({ method, target }: Omit<ReceivedRequest, "body">, body: Promise<Buffer>): Promise<Buffer> {
    try {
      return await body;
    } catch (error) {
      throw new Error(`The body of ${method} ${target} stopped before its end.`, { cause: error });
    }
  }
}
