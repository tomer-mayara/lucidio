import { type ProtobufField, ProtobufMessage } from "../protobuf-message.ts";

/**
 * A field that the code of Claude reads has the wrong type, or more than one
 * value. The cause is a fixed text. It names field numbers only, never a
 * value.
 */
export class UnreadField {
  constructor(readonly cause: string) {}
}

/**
 * The fields of a protobuf message with no schema, read by the path of
 * their numbers, for example 2, 7, 2 for the model of a prompt. Each method
 * checks the type of each field on the path. A field that the message does
 * not have gives undefined, as an absent field of protobuf. A field that is
 * not a list must have one value. An empty path names no field. The class
 * reads only the fields on the paths that the code asks for: it never reads
 * the value of another field. The request of a prompt and the answer stream
 * of Claude use it (tickets T14 and T15).
 */
export class ProtobufFields {
  private constructor(
    private readonly message: ProtobufMessage,
    /** The path of the message from the first level, for the causes. Empty for the first level. */
    private readonly path: readonly number[],
  ) {}

  /** The fields of the first level of a message. */
  static of(message: ProtobufMessage): ProtobufFields {
    return new ProtobufFields(message, []);
  }

  /** True when the message has the field with this number. */
  has(number: number): boolean {
    return this.message.field(number).length > 0;
  }

  /** The number of each field of the message, in the order of the message. */
  numbers(): number[] {
    return this.message.fields.map((field) => field.number);
  }

  /** The text at the path. */
  text(...path: readonly number[]): string | undefined | UnreadField {
    const field = this.one(path);
    if (field === undefined || field instanceof UnreadField) return field;
    const text = field.wireType === "length" ? ProtobufMessage.text(field.bytes) : undefined;
    return text ?? this.wrongType(path, "a text");
  }

  /** The varint at the path. */
  number(...path: readonly number[]): bigint | undefined | UnreadField {
    const field = this.one(path);
    if (field === undefined || field instanceof UnreadField) return field;
    return field.wireType === "varint" ? field.varint : this.wrongType(path, "a number");
  }

  /** The one value of the field at the path, as a message. */
  oneMessage(...path: readonly number[]): ProtobufFields | undefined | UnreadField {
    const [number, ...rest] = path;
    if (number === undefined) return undefined;
    const child = this.child(number);
    return rest.length === 0 || child === undefined || child instanceof UnreadField ? child : child.oneMessage(...rest);
  }

  /** Each value of the last field of the path, as a message, in the order of the message. */
  messages(...path: readonly number[]): ProtobufFields[] | UnreadField {
    const [number, ...rest] = path;
    if (number === undefined) return [];
    if (rest.length > 0) {
      const child = this.child(number);
      return child === undefined ? [] : child instanceof UnreadField ? child : child.messages(...rest);
    }
    const messages: ProtobufFields[] = [];
    for (const field of this.message.field(number)) {
      const message = this.asMessage(field);
      if (message instanceof UnreadField) return message;
      messages.push(message);
    }
    return messages;
  }

  /** The one value of the field at the path. */
  private one(path: readonly number[]): ProtobufField | undefined | UnreadField {
    const [number, ...rest] = path;
    if (number === undefined) return undefined;
    if (rest.length > 0) {
      const child = this.child(number);
      return child === undefined || child instanceof UnreadField ? child : child.one(rest);
    }
    const [field, ...others] = this.message.field(number);
    return others.length > 0 ? new UnreadField(`Field ${[...this.path, number].join(".")} has more than one value.`) : field;
  }

  /** The one value of the field with this number, as a message. */
  private child(number: number): ProtobufFields | undefined | UnreadField {
    const field = this.one([number]);
    return field === undefined || field instanceof UnreadField ? field : this.asMessage(field);
  }

  /** A field of this message, as a message. */
  private asMessage(field: ProtobufField): ProtobufFields | UnreadField {
    const path = [...this.path, field.number];
    const message = field.wireType === "length" ? ProtobufMessage.read(field.bytes) : undefined;
    return message instanceof ProtobufMessage ? new ProtobufFields(message, path) : new UnreadField(`Field ${path.join(".")} is not a message.`);
  }

  private wrongType(path: readonly number[], kind: string): UnreadField {
    return new UnreadField(`Field ${[...this.path, ...path].join(".")} is not ${kind}.`);
  }
}
