import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";
import type { CompressionName, MessageCompression, NotRead, UncompressedMessage } from "../capture/protobuf-message.ts";

/** One compression of the Connect protocol: its name, and the function that removes it. */
interface Removal {
  readonly name: CompressionName;
  remove(bytes: Uint8Array, options: { readonly maxOutputLength: number }): Uint8Array;
}

/**
 * Removes the compression of the message of a frame with the flag 1 (plan
 * of more AI products, rule 15). The Connect protocol lists three
 * compressions: gzip, brotli and zstd. A recording has no header, so the
 * class does not know which one a message has. It tries gzip, then zstd,
 * then brotli, and uses the first that gives bytes with no error. Brotli is
 * the last, because only the bytes of gzip and of zstd have a fixed start.
 * Each message has its own compression: the protocol keeps no state between
 * two messages.
 *
 * The class uses the synchronous functions of `node:zlib`. Thus the reader
 * of a stream reads each event in its order, and the main process waits only
 * some milliseconds. A message after the removal has 4 MiB or fewer, so a
 * small frame cannot fill the memory. It is the only code that removes the
 * compression of a message.
 */
export class ZlibMessageCompression implements MessageCompression {
  /** The largest message after the removal of its compression: 4 MiB. */
  private static readonly maxBytes = 4 * 1_048_576;
  /** The error code of `node:zlib` for a message larger than `maxOutputLength`. */
  private static readonly tooLargeCode = "ERR_BUFFER_TOO_LARGE";
  /** The compressions, in the order in which the class tries them. */
  private static readonly removals: readonly Removal[] = [
    { name: "gzip", remove: gunzipSync },
    { name: "zstd", remove: zstdDecompressSync },
    { name: "br", remove: brotliDecompressSync },
  ];
  private static readonly none: NotRead = { cause: "bytes not gzip, zstd or br" };
  private static readonly tooLarge: NotRead = { cause: "message larger than 4 MiB" };

  /**
   * The message with no compression, and the name of the compression. The
   * bytes have their own memory: `node:zlib` can give a small message as a
   * view of memory that it shares with other messages, so the class copies
   * the bytes, as `NetworkTap` does. The cause when no compression gives
   * bytes with no error, and when the message has more than 4 MiB after the
   * removal. Then the class does not try the next compression. A message of
   * 0 bytes has no compression: the
   * zstd of Bun gives no error for it, and the zstd of Node.js gives an
   * error. Thus the class gives the same cause in Node.js and in Bun.
   */
  remove(bytes: Uint8Array): UncompressedMessage | NotRead {
    if (bytes.length === 0) return ZlibMessageCompression.none;
    for (const { name, remove } of ZlibMessageCompression.removals) {
      try {
        const removed = remove(bytes, { maxOutputLength: ZlibMessageCompression.maxBytes });
        return { compression: name, bytes: new Uint8Array(removed) };
      } catch (error) {
        if (ZlibMessageCompression.isTooLarge(error)) return ZlibMessageCompression.tooLarge;
      }
    }
    return ZlibMessageCompression.none;
  }

  private static isTooLarge(error: unknown): boolean {
    return error instanceof RangeError && "code" in error && error.code === ZlibMessageCompression.tooLargeCode;
  }
}
