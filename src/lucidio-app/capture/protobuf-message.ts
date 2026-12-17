/**
 * One field of a protobuf message: its number, its wire type and its value.
 * A varint is a `bigint`, so a varint of 10 bytes is exact. A 64-bit value,
 * a 32-bit value and a value with a length have their bytes, in the order of
 * the message.
 */
export type ProtobufField =
  | { readonly number: number; readonly wireType: "varint"; readonly varint: bigint }
  | { readonly number: number; readonly wireType: "fixed64" | "length" | "fixed32"; readonly bytes: Uint8Array };

/** Why bytes are not a correct message or a correct frame. The cause has no part of the bytes. */
export interface NotRead {
  readonly cause: string;
}

/** The name of a compression of a message in the Connect protocol: `gzip`, `zstd` or `br` (brotli). */
export type CompressionName = "gzip" | "zstd" | "br";

/** The bytes of a message after the removal of its compression, and the name of that compression. */
export interface UncompressedMessage {
  readonly compression: CompressionName;
  readonly bytes: Uint8Array;
}

/**
 * The port that removes the compression of the message of a frame with the
 * flag 1 (plan of more AI products, rule 15). The Connect protocol names the
 * compression of a stream in a header, and the code that reads a frame gets
 * no header. Thus the port tries the compressions of the protocol, and names
 * the compression that it removed. A class in `shell/` does the work, because
 * `capture/` imports no module of Node.js.
 */
export interface MessageCompression {
  /** The message with no compression, or the cause when the port cannot remove the compression. */
  remove(bytes: Uint8Array): UncompressedMessage | NotRead;
}

/**
 * Reads the bytes of one value of a message, from the start to the end. Each
 * method gives undefined, or a cause, when the bytes are not a correct
 * message.
 */
class WireReader {
  /** The cause when a value goes past the end of the bytes. */
  private static readonly pastTheEnd: NotRead = { cause: "value past the end" };
  /** The largest varint of protobuf: 64 bits. */
  private static readonly maxVarint = 2n ** 64n - 1n;

  private position = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get atEnd(): boolean {
    return this.position === this.bytes.length;
  }

  /**
   * A varint of `maxBytes` bytes or fewer, and of 64 bits or fewer: 7 bits
   * in each byte, the low bits first. The high bit of each byte but the last
   * is 1. The last of 10 bytes can have more bits than the 64th bit.
   */
  varint(maxBytes: number, longer: string): bigint | NotRead {
    let value = 0n;
    for (let index = 0; index < maxBytes; index += 1) {
      const byte = this.bytes[this.position];
      if (byte === undefined) return WireReader.pastTheEnd;
      this.position += 1;
      value |= BigInt(byte & 0x7f) << BigInt(7 * index);
      if (byte < 0x80) return value > WireReader.maxVarint ? { cause: "varint larger than 64 bits" } : value;
    }
    return { cause: longer };
  }

  /** The next `count` bytes. */
  take(count: bigint): Uint8Array | NotRead {
    if (count > BigInt(this.bytes.length - this.position)) return WireReader.pastTheEnd;
    const start = this.position;
    this.position += Number(count);
    return this.bytes.subarray(start, this.position);
  }
}

/**
 * The fields of one protobuf message, read from its bytes with no schema
 * (plan of more AI products, rule 15). Thus a field has a number and no
 * name, and the class does not know what a value with a length is. It is
 * strict. A correct message has:
 *
 * - only the field numbers from 1 to 536870911;
 * - only the wire types 0 (a varint), 1 (64 bits), 2 (a value with a length)
 *   and 5 (32 bits). The wire types 3 and 4 are the groups of the old
 *   protobuf 2, and no message of today has them;
 * - a tag of 5 bytes or fewer, and a varint of 10 bytes or fewer and of 64
 *   bits or fewer. A length is also a varint;
 * - no value past the end of the bytes.
 *
 * Thus a frame of the Connect protocol, and bytes that start with zeros, are
 * not a correct message: a byte from 0 to 7 is a tag with the field number 0.
 * The class has no input or output, and imports nothing.
 */
export class ProtobufMessage {
  /** The largest field number of protobuf. */
  static readonly maxFieldNumber = 536_870_911n;
  /** Refuses bytes that are not UTF-8. Keeps a byte order mark, so that the text has each byte of the value. */
  private static readonly utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  /** A control character other than a tab, a line feed and a carriage return. */
  private static readonly control = /[^\P{Cc}\t\n\r]/u;

  private constructor(
    /** The fields, in the order of the message. A field that occurs more than one time has one item for each value. */
    readonly fields: readonly ProtobufField[],
  ) {}

  /** The message of the bytes, or the cause when the bytes are not a correct message. */
  static read(bytes: Uint8Array): ProtobufMessage | NotRead {
    const reader = new WireReader(bytes);
    const fields: ProtobufField[] = [];
    while (!reader.atEnd) {
      const field = ProtobufMessage.nextField(reader);
      if ("cause" in field) return field;
      fields.push(field);
    }
    return new ProtobufMessage(fields);
  }

  /**
   * The text of a value with a length: its bytes as UTF-8 text, when they
   * are UTF-8 text with no control character other than a tab and the end of
   * a line. Undefined for other bytes. The same bytes can also be a correct
   * message: see `read()`.
   */
  static text(bytes: Uint8Array): string | undefined {
    let text: string;
    try {
      text = ProtobufMessage.utf8.decode(bytes);
    } catch {
      return undefined;
    }
    return ProtobufMessage.control.test(text) ? undefined : text;
  }

  /** Each value of the field with this number, in the order of the message. Empty when the message does not have the field. */
  field(number: number): ProtobufField[] {
    return this.fields.filter((field) => field.number === number);
  }

  /** The next field: its tag and its value. */
  private static nextField(reader: WireReader): ProtobufField | NotRead {
    const tag = reader.varint(5, "tag longer than 5 bytes");
    if (typeof tag !== "bigint") return tag;
    const fieldNumber = tag >> 3n;
    if (fieldNumber < 1n || fieldNumber > ProtobufMessage.maxFieldNumber) return { cause: "field number not from 1 to 536870911" };
    const number = Number(fieldNumber);
    switch (Number(tag & 7n)) {
      case 0: {
        const varint = reader.varint(10, "varint longer than 10 bytes");
        return typeof varint === "bigint" ? { number, wireType: "varint", varint } : varint;
      }
      case 1:
        return ProtobufMessage.withBytes(number, "fixed64", reader.take(8n));
      case 2: {
        const length = reader.varint(10, "varint longer than 10 bytes");
        return typeof length === "bigint" ? ProtobufMessage.withBytes(number, "length", reader.take(length)) : length;
      }
      case 5:
        return ProtobufMessage.withBytes(number, "fixed32", reader.take(4n));
      default:
        return { cause: "wire type not 0, 1, 2 or 5" };
    }
  }

  private static withBytes(number: number, wireType: "fixed64" | "length" | "fixed32", bytes: Uint8Array | NotRead): ProtobufField | NotRead {
    return bytes instanceof Uint8Array ? { number, wireType, bytes } : bytes;
  }
}

/**
 * One frame of the Connect protocol: 1 flag byte, the length of the message
 * in 4 bytes (big-endian), and the message (plan of more AI products, rule
 * 15). The class gives the flag and the bytes of the message, and does not
 * read the message. In the Connect protocol, the flag is a set of bits. The
 * first bit tells that the message is compressed, and the second bit tells
 * that the frame ends a response stream. Thus the flag 0 is a message, the
 * flag 1 is a compressed message, and the flags 2 and 3 end a stream. The
 * class is the only code that reads the bits of the flag. It has no input or
 * output, and imports nothing.
 */
export class ProtobufFrame {
  /** The flag byte and the 4 bytes of the length. */
  static readonly headerBytes = 5;
  /** The first bit of the flag: the message is compressed. */
  private static readonly compressedBit = 0b01;
  /** The second bit of the flag: the frame ends a response stream. */
  private static readonly endStreamBit = 0b10;

  private constructor(
    readonly flag: number,
    /** The bytes of the message, with its compression when the message is compressed. */
    readonly message: Uint8Array,
  ) {}

  /** True when the flag has the first bit: the message is compressed. A `MessageCompression` removes the compression. */
  get compressed(): boolean {
    return (this.flag & ProtobufFrame.compressedBit) !== 0;
  }

  /** True when the flag has the second bit: the frame ends a response stream. Its message can have the trailers of the response. */
  get endsStream(): boolean {
    return (this.flag & ProtobufFrame.endStreamBit) !== 0;
  }

  /** True when the flag has a bit other than these two. The Connect protocol names no other bit, so the reader does not know what the frame has. */
  get unknownFlag(): boolean {
    return (this.flag & ~(ProtobufFrame.compressedBit | ProtobufFrame.endStreamBit)) !== 0;
  }

  /** The frame of the bytes, or the cause when the length of the frame is not the count of the bytes of its message. */
  static read(bytes: Uint8Array): ProtobufFrame | NotRead {
    const [flag] = bytes;
    if (flag === undefined || bytes.length < ProtobufFrame.headerBytes) return { cause: "frame shorter than 5 bytes" };
    if (ProtobufFrame.messageLength(bytes) !== bytes.length - ProtobufFrame.headerBytes) return { cause: "frame length not the count of its bytes" };
    return new ProtobufFrame(flag, bytes.subarray(ProtobufFrame.headerBytes));
  }

  /** The length of the message of a frame: the 4 bytes after the flag, big-endian. The bytes start with the 5 first bytes of the frame. */
  static messageLength(bytes: Uint8Array): number {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1);
  }
}

/**
 * Cuts the bytes of a body into the frames of the Connect protocol, when the
 * bytes come in pieces (plan of more AI products, rule 15, ticket T40). A
 * response of the type `application/connect+proto` has such a body: its
 * frames, one after the other, with no base64 and no event. A cut between two
 * pieces can be at each place of a frame.
 *
 * The class reads only the length of each frame. It does not read the flag:
 * `ProtobufFrame` reads the flag and the message of each frame that the class
 * gives. The class keeps the bytes of one frame that is not complete, and at
 * most 4 MiB of its message. A frame with a longer length stops the class.
 * After each piece, it keeps these bytes in buffers of their size, and not
 * the buffer of a piece with complete frames. Thus a body cannot fill the
 * memory. The class has no input or output, and imports nothing.
 */
export class ProtobufFrameCutter {
  /** The longest message of a frame that the class keeps: 4 MiB. */
  private static readonly maxMessageBytes = 4_194_304;

  /** The bytes after the last complete frame, in pieces, in their order. */
  private pieces: Uint8Array[] = [];
  /** The count of the bytes of `pieces`. */
  private count = 0;
  /** The length of the message of the next frame, when its 5 first bytes came. */
  private nextLength: number | undefined;
  private isStopped = false;

  /** True when a frame had a length of more than 4 MiB. Then the class keeps no byte, and gives no later frame. */
  get stopped(): boolean {
    return this.isStopped;
  }

  /** The count of the bytes after the last complete frame. At the end of the body, these bytes are not a complete frame. */
  get incompleteBytes(): number {
    return this.count;
  }

  /** The size of the buffers that the class keeps for the bytes after the last complete frame. */
  get bufferBytes(): number {
    return this.pieces.reduce((bytes, piece) => bytes + piece.buffer.byteLength, 0);
  }

  /**
   * The bytes of each frame that this piece completes, in their order. Each
   * has the 5 first bytes of the frame and its message, for
   * `ProtobufFrame.read()`. The bytes of a frame can be a view of a piece, so
   * do not change a piece after the call.
   */
  push(piece: Uint8Array): Uint8Array[] {
    if (this.isStopped) return [];
    this.pieces.push(piece);
    this.count += piece.length;
    const frames: Uint8Array[] = [];
    for (let frame = this.next(); frame !== undefined; frame = this.next()) frames.push(frame);
    this.copyLastPiece();
    return frames;
  }

  /** The bytes of the next frame, when all of them came. Undefined when they did not, or when the length of the frame stops the class. */
  private next(): Uint8Array | undefined {
    if (this.nextLength === undefined) {
      if (this.count < ProtobufFrame.headerBytes) return undefined;
      const length = ProtobufFrame.messageLength(this.joined());
      if (length > ProtobufFrameCutter.maxMessageBytes) {
        this.stop();
        return undefined;
      }
      this.nextLength = length;
    }
    const frameBytes = ProtobufFrame.headerBytes + this.nextLength;
    if (this.count < frameBytes) return undefined;
    const bytes = this.joined();
    this.nextLength = undefined;
    this.keep(bytes.subarray(frameBytes));
    return bytes.subarray(0, frameBytes);
  }

  /** The bytes of the pieces as one piece. The class copies them only when it has more than one piece. */
  private joined(): Uint8Array {
    const [first] = this.pieces;
    if (first !== undefined && this.pieces.length === 1) return first;
    const joined = new Uint8Array(this.count);
    let offset = 0;
    for (const piece of this.pieces) {
      joined.set(piece, offset);
      offset += piece.length;
    }
    this.pieces = [joined];
    return joined;
  }

  /**
   * Copies the last piece into a buffer of its size, when it is a part of a
   * larger buffer: the rest of a piece after its complete frames, or a part
   * of a buffer of the caller. Thus the class does not keep the buffer of
   * the complete frames (ticket ER25). The other pieces are already copies,
   * or whole buffers.
   */
  private copyLastPiece(): void {
    const last = this.pieces.at(-1);
    if (last !== undefined && last.byteLength < last.buffer.byteLength) this.pieces[this.pieces.length - 1] = last.slice();
  }

  /** Keeps only these bytes, after the last complete frame. */
  private keep(rest: Uint8Array): void {
    this.pieces = rest.length > 0 ? [rest] : [];
    this.count = rest.length;
  }

  private stop(): void {
    this.isStopped = true;
    this.keep(new Uint8Array(0));
  }
}
