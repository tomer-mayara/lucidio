import type { IncomingMessage } from "node:http";
import { finished } from "node:stream/promises";

/** A header of a request: its name, as the client wrote it, and its value. */
type Header = readonly [name: string, value: string];

/** A request that the test site received. */
export interface ReceivedRequest {
  readonly method: string;
  /** The path and the query, as in the request line, for example `/backend-api/me`. */
  readonly target: string;
  /** The headers, in the order of the request. */
  readonly headers: readonly Header[];
  /** The body, as UTF-8 text. It is empty when the request has no body, and for a WebSocket upgrade. */
  readonly body: string;
}

/** A request that the site keeps. The body comes later. */
interface KeptRequest extends Omit<ReceivedRequest, "body"> {
  readonly body: Promise<string>;
}

/**
 * The requests that the test site received, in their order, also each
 * WebSocket upgrade request. Of each request, the site keeps the method, the
 * path and the query, the headers in their order, and the body as text. A
 * scenario can compare them.
 *
 * The site does not change how a handler reads a body. Each handler of the
 * site starts to read the body at once, and a listener of the `data` event
 * gets a copy of each piece that the handler reads. When no handler reads the
 * body, the listener reads it.
 */
export class ReceivedRequests {
  private kept: KeptRequest[] = [];

  /** Keeps a request. Call this before the handler of the request starts to read the body. */
  keep(request: IncomingMessage): void {
    this.kept.push({ ...ReceivedRequests.head(request), body: ReceivedRequests.copyOfBody(request) });
  }

  /** Keeps a WebSocket upgrade request. It has no body: the data after its headers are frames. */
  keepUpgrade(request: IncomingMessage): void {
    this.kept.push({ ...ReceivedRequests.head(request), body: Promise.resolve("") });
  }

  /**
   * Resolves with the requests that the site received since the last call, in
   * their order, when their bodies have ended. Then the site starts a new list.
   */
  async take(): Promise<ReceivedRequest[]> {
    const taken = this.kept;
    this.kept = [];
    return Promise.all(taken.map(async ({ body, ...head }) => ({ ...head, body: await body })));
  }

  /** The method, the path and the query, and the headers of a request. */
  private static head(request: IncomingMessage): Omit<ReceivedRequest, "body"> {
    const { rawHeaders } = request;
    const headers: Header[] = [];
    // Node gives the headers as one list: a name, its value, the next name, and so on.
    for (let index = 0; index + 1 < rawHeaders.length; index += 2) headers.push([rawHeaders[index] ?? "", rawHeaders[index + 1] ?? ""]);
    return { method: request.method ?? "", target: request.url ?? "", headers };
  }

  /** The text of the body, when the body has ended. A body that stops before its end gives the text so far. */
  private static async copyOfBody(request: IncomingMessage): Promise<string> {
    const pieces: Buffer[] = [];
    request.on("data", (piece: Buffer) => pieces.push(Buffer.from(piece)));
    await finished(request).catch(() => undefined);
    return Buffer.concat(pieces).toString("utf8");
  }
}
