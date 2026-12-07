import type { IncomingMessage } from "node:http";

/** The body of an HTTP request, or why the relay has no body. */
export type BodyRead =
  /** The whole body, as UTF-8 text. */
  | { readonly kind: "body"; readonly text: string }
  /** The body is longer than the limit. */
  | { readonly kind: "too-large" }
  /** The client went away before the whole body came. */
  | { readonly kind: "gone" };

/**
 * The limit of the size of a request body on the relay (plan of Phase 0
 * task 6, item 4). The relay does not send a body over the limit to the
 * laptop part. It answers HTTP 413.
 *
 * When the header Content-Length gives a body over the limit, the relay need
 * not read the body. Else `read()` stops at the first byte over the limit:
 * it drops each byte that it read, and reads no more. The relay must then
 * close the connection after its answer, because the rest of the body stays
 * on the connection.
 */
export class BodyLimit {
  constructor(
    /** The largest body, in bytes. */
    readonly bytes: number,
  ) {}

  /** True when the header Content-Length gives a body over the limit. */
  isExceededBy(request: IncomingMessage): boolean {
    const length = request.headers["content-length"];
    return length !== undefined && Number(length) > this.bytes;
  }

  /** Reads the body, and stops at the limit. */
  read(request: IncomingMessage): Promise<BodyRead> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const take = (chunk: Buffer): void => {
        size += chunk.length;
        if (size <= this.bytes) {
          chunks.push(chunk);
          return;
        }
        chunks.length = 0;
        request.off("data", take);
        request.pause();
        resolve({ kind: "too-large" });
      };
      request.on("data", take);
      // The same decoder as `text()` of node:stream/consumers. A later event does not change the result.
      request.once("end", () => resolve({ kind: "body", text: new TextDecoder().decode(Buffer.concat(chunks)) }));
      // The request gives an error, for example a reset, and then closes, when the client goes away.
      request.on("error", () => resolve({ kind: "gone" }));
      request.once("close", () => resolve({ kind: "gone" }));
    });
  }
}
