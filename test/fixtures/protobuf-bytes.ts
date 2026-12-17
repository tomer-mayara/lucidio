/**
 * Makes the bytes of a protobuf message, and of a frame of the Connect
 * protocol, for a test. Each field method gives the bytes of one field: its
 * tag and its value. `message()` joins the fields in their order. The values
 * are test values only.
 */
export class ProtobufBytes {
  private static readonly encoder = new TextEncoder();

  /** The bytes of a message with these fields, in this order. */
  static message(...fields: readonly Uint8Array[]): Uint8Array {
    return ProtobufBytes.join(fields);
  }

  /** A field with a varint (wire type 0). */
  static varint(number: number, value: bigint | number): Uint8Array {
    return ProtobufBytes.join([ProtobufBytes.tag(number, 0), ProtobufBytes.varintOf(BigInt(value))]);
  }

  /** A field with a 64-bit value (wire type 1): these 8 bytes, in this order. */
  static fixed64(number: number, bytes: Uint8Array): Uint8Array {
    return ProtobufBytes.join([ProtobufBytes.tag(number, 1), bytes]);
  }

  /** A field with a value with a length (wire type 2): these bytes. */
  static length(number: number, bytes: Uint8Array): Uint8Array {
    return ProtobufBytes.join([ProtobufBytes.tag(number, 2), ProtobufBytes.varintOf(BigInt(bytes.length)), bytes]);
  }

  /** A field with a text: its UTF-8 bytes, as a value with a length. */
  static text(number: number, text: string): Uint8Array {
    return ProtobufBytes.length(number, ProtobufBytes.encoder.encode(text));
  }

  /** A field with a 32-bit value (wire type 5): these 4 bytes, in this order. */
  static fixed32(number: number, bytes: Uint8Array): Uint8Array {
    return ProtobufBytes.join([ProtobufBytes.tag(number, 5), bytes]);
  }

  /** A frame of the Connect protocol: the flag byte, the length of the message in 4 bytes (big-endian), and the message. */
  static frame(flag: number, message: Uint8Array): Uint8Array {
    const frame = new Uint8Array(5 + message.length);
    frame[0] = flag;
    new DataView(frame.buffer).setUint32(1, message.length);
    frame.set(message, 5);
    return frame;
  }

  /** The body of a response of the type `application/connect+proto`: the bytes of these frames, one after the other. */
  static frames(...frames: readonly Uint8Array[]): Uint8Array {
    return ProtobufBytes.join(frames);
  }

  /** The bytes as base64, with the padding `=`. One character for each byte: Node.js does not accept a call with 512 KiB of arguments. */
  static base64(bytes: Uint8Array): string {
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  }

  /** The tag of a field: its number and its wire type, as a varint. */
  private static tag(number: number, wireType: number): Uint8Array {
    return ProtobufBytes.varintOf((BigInt(number) << 3n) | BigInt(wireType));
  }

  /** A varint: 7 bits in each byte, the low bits first, and the high bit set in each byte but the last. */
  private static varintOf(value: bigint): Uint8Array {
    const bytes: number[] = [];
    let rest = value;
    while (rest >= 0x80n) {
      bytes.push(Number(rest & 0x7fn) | 0x80);
      rest >>= 7n;
    }
    bytes.push(Number(rest));
    return Uint8Array.from(bytes);
  }

  private static join(parts: readonly Uint8Array[]): Uint8Array {
    const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    return joined;
  }
}
