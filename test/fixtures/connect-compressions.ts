import { brotliCompressSync, gzipSync, zstdCompressSync } from "node:zlib";
import type { CompressionName } from "../../src/lucidio-app/capture/protobuf-message.ts";

/** One compression of the Connect protocol for a test: its name, and a function that compresses bytes with it. */
interface TestCompression {
  readonly name: CompressionName;
  compress(bytes: Uint8Array): Uint8Array;
}

/**
 * The three compressions of the Connect protocol, for a test: gzip, zstd and
 * brotli (`br`). Each compresses bytes with the synchronous functions of
 * `node:zlib`. The app only removes a compression, so it has no such code.
 */
export class ConnectCompressions {
  static readonly all: readonly TestCompression[] = [
    { name: "gzip", compress: (bytes) => gzipSync(bytes) },
    { name: "zstd", compress: (bytes) => zstdCompressSync(bytes) },
    { name: "br", compress: (bytes) => brotliCompressSync(bytes) },
  ];
}
