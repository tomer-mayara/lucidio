import type { IncomingMessage } from "node:http";

/**
 * The body of each request that the test site receives. The first call for a
 * request starts to read its body, with async iteration, and keeps the
 * bytes for that request. Each later call gets the same bytes. Thus each body
 * has one reader, in one mode. Until the read starts, the request keeps the
 * data of its body, so a handler that starts to read late still gets the
 * whole body. Do not add a `data` listener to a request: the data that it
 * gets does not come to this reader.
 */
export class RequestBody {
  private static readonly bodies = new WeakMap<IncomingMessage, Promise<Buffer>>();

  /** Resolves with the bytes of the body, when the body has ended. Rejects when the body stops before its end. */
  static of(request: IncomingMessage): Promise<Buffer> {
    const kept = RequestBody.bodies.get(request);
    if (kept !== undefined) return kept;
    const body = RequestBody.read(request);
    // A client can stop a request at any time. Each caller gets the error, but a body that no one waits for must not stop the test run.
    body.catch(() => {});
    RequestBody.bodies.set(request, body);
    return body;
  }

  private static async read(request: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
}
