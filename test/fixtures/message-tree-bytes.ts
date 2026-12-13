import type { MessageTree, ValueTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ProtobufBytes } from "./protobuf-bytes.ts";

/**
 * Makes the bytes of a protobuf message from its tree (plan of more AI products, rule 15), for a test. The app has no
 * such code: the recorder makes a tree from the bytes, and never the bytes from a tree. Each form of a value has one
 * meaning (T28), so the class knows the bytes of each value, with two exceptions:
 *
 * - `{ "bytes": n }` gives n zero bytes.
 * - `{ "text": …, "message": … }` has two readings. A sample has one reading of each value, so the class refuses it.
 *
 * The fields come in the order of their numbers, because JSON gives the keys of a tree in that order. Each value of
 * a list comes in the order of the list. Each varint has its shortest form.
 */
export class MessageTreeBytes {
  /** The bytes of the message of this tree. */
  static message(tree: MessageTree): Uint8Array {
    const fields: Uint8Array[] = [];
    for (const [key, value] of Object.entries(tree)) {
      for (const item of MessageTreeBytes.values(value)) fields.push(MessageTreeBytes.field(Number(key), item));
    }
    return ProtobufBytes.message(...fields);
  }

  /** The bytes of one field: its tag and its value. */
  private static field(number: number, value: ValueTree): Uint8Array {
    if (typeof value === "number") return ProtobufBytes.varint(number, value);
    if (typeof value === "string") return ProtobufBytes.text(number, value);
    if ("text" in value && "message" in value) throw new Error(`Field ${number} has two readings. A sample has one reading of each value.`);
    if ("varint" in value && typeof value.varint === "string") return ProtobufBytes.varint(number, BigInt(value.varint));
    if ("fixed32" in value && typeof value.fixed32 === "string") return ProtobufBytes.fixed32(number, MessageTreeBytes.hex(value.fixed32));
    if ("fixed64" in value && typeof value.fixed64 === "string") return ProtobufBytes.fixed64(number, MessageTreeBytes.hex(value.fixed64));
    if ("bytes" in value && typeof value.bytes === "number") return ProtobufBytes.length(number, new Uint8Array(value.bytes));
    return ProtobufBytes.length(number, MessageTreeBytes.message(value as MessageTree));
  }

  /** The values of a field: the items of a list, or the one value. */
  private static values(value: ValueTree | readonly ValueTree[]): readonly ValueTree[] {
    return MessageTreeBytes.isList(value) ? value : [value];
  }

  private static isList(value: ValueTree | readonly ValueTree[]): value is readonly ValueTree[] {
    return Array.isArray(value);
  }

  /** The bytes of hex digits, two digits for each byte, in their order. */
  private static hex(digits: string): Uint8Array {
    return Uint8Array.from({ length: digits.length / 2 }, (_, index) => Number.parseInt(digits.slice(index * 2, index * 2 + 2), 16));
  }
}
