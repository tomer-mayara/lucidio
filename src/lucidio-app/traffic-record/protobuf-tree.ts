import { type ProtobufField, ProtobufFrame, ProtobufMessage } from "../capture/protobuf-message.ts";
import { type PlaceholderNames, Redaction } from "./redaction.ts";
import type { MessageTree, UnreadEvent, ValueTree } from "./traffic-line.ts";

/**
 * A text of a tree as the rules of the redaction see it: in a JSON string,
 * as in a JSON body of today. Thus a value gets the same placeholder in a
 * tree and in a JSON string of a text body. The rules would read a bare text
 * of digits as a JSON number, which they do not replace.
 */
class TreeText {
  /**
   * The text after the rules. The rules get the JSON form of the text, and
   * then the text comes back from its JSON form. A placeholder has no quote
   * and no backslash, so the JSON form still parses, and each character
   * other than a replaced value stays.
   */
  static redacted(redaction: Redaction, text: string): string {
    const redacted: unknown = JSON.parse(redaction.text(JSON.stringify(text)));
    if (typeof redacted !== "string") throw new TypeError("The redaction of a JSON string gave no JSON string.");
    return redacted;
  }
}

/**
 * The port of the placeholder names of the finder. It keeps each value that
 * the rules of the redaction find, as its kind and its value.
 */
class FoundValues implements PlaceholderNames {
  private found = new Set<string>();

  name(kind: string, value: string, number: number): string {
    this.found.add(`${kind}:${value}`);
    return `<${kind}-${number}>`;
  }

  /** The values that the rules found since the last call. */
  take(): Set<string> {
    const found = this.found;
    this.found = new Set();
    return found;
  }
}

/**
 * Finds the values that the rules of the redaction replace in a text: each
 * value that gets a placeholder, and a query that the rules remove. It has
 * its own redaction, so it gives no number of the placeholders of the line.
 */
class ValueFinder {
  /** What the rules write in the place of a query. */
  private static readonly query = "?<query>";

  private readonly names = new FoundValues();
  private readonly rules = new Redaction(this.names);

  /** The values that the rules find in the text, which they see as a tree text. A query is the value `query`. */
  in(text: string): ReadonlySet<string> {
    const redacted = TreeText.redacted(this.rules, text);
    const found = this.names.take();
    if (redacted.split(ValueFinder.query).length > text.split(ValueFinder.query).length) found.add("query");
    return found;
  }
}

/** A value of a tree before the redaction, with the values that the rules find in its texts. */
abstract class TreeNode {
  constructor(
    /** The values that the rules of the redaction find in the texts of this value. */
    readonly found: ReadonlySet<string>,
  ) {}

  /** The tree of the value, with each text after the redaction. */
  abstract tree(redaction: Redaction): ValueTree;

  /** True when this value has each value that the rules find in the other value. */
  hides(other: TreeNode): boolean {
    return [...other.found].every((value) => this.found.has(value));
  }
}

/** A value that has no text: a varint, a 32-bit or a 64-bit value, or the count of the bytes of a value. */
class PlainNode extends TreeNode {
  constructor(
    private readonly value: ValueTree,
    found: ReadonlySet<string> = new Set(),
  ) {
    super(found);
  }

  tree(): ValueTree {
    return this.value;
  }
}

/** A value with a length that is text. */
class TextNode extends TreeNode {
  constructor(
    private readonly text: string,
    found: ReadonlySet<string>,
  ) {
    super(found);
  }

  tree(redaction: Redaction): string {
    return TreeText.redacted(redaction, this.text);
  }
}

/** A message: the values of each field number, in the order of the message. */
class MessageNode extends TreeNode {
  constructor(private readonly fields: ReadonlyMap<number, readonly TreeNode[]>) {
    super(new Set([...fields.values()].flat().flatMap((node) => [...node.found])));
  }

  tree(redaction: Redaction): MessageTree {
    const tree: Record<string, ValueTree | ValueTree[]> = {};
    for (const [number, values] of this.fields) {
      const trees = values.map((value) => value.tree(redaction));
      tree[String(number)] = trees.length === 1 && trees[0] !== undefined ? trees[0] : trees;
    }
    return tree;
  }
}

/** A value with a length that is text and a message. */
class TwoReadings extends TreeNode {
  private constructor(
    private readonly text: TextNode,
    private readonly message: MessageNode,
  ) {
    super(text.found);
  }

  /**
   * The value with the readings that the line can have. A reading stays
   * only when it has each value that the rules find in the other reading.
   * Else the other reading would show such a value: the bytes of an ID in a
   * text can be the 64-bit values of the message, and the text of a message
   * can show an ID that the rules find only in the text of a field. When no
   * reading can stay, the line has the count of the bytes.
   */
  static of(text: TextNode, message: MessageNode, bytes: number): TreeNode {
    const keepText = text.hides(message);
    const keepMessage = message.hides(text);
    if (keepText && keepMessage) return new TwoReadings(text, message);
    if (keepText) return text;
    if (keepMessage) return message;
    return new PlainNode({ bytes }, new Set([...text.found, ...message.found]));
  }

  tree(redaction: Redaction): ValueTree {
    return { text: this.text.tree(redaction), message: this.message.tree(redaction) };
  }
}

/**
 * Makes the tree of a protobuf body, which a person can read (plan of more
 * AI products, rule 15). The recorder has no schema, so it does not know the
 * type of a value with a length: it reads such a value as text and as a
 * message. `traffic-line.ts` has the forms of a tree. Each text of a tree
 * goes through the redaction of the recording as a JSON string (see
 * `TreeText`), so the same value gets the same placeholder in a tree and in
 * the other lines.
 */
export class ProtobufTrees {
  /**
   * A tree has this number of levels of messages, or fewer. In the last
   * level, the recorder does not read a value with a length as a message.
   * Thus bytes with many levels of lengths cannot make the recorder slow.
   */
  private static readonly maxLevels = 16;
  private static readonly encoder = new TextEncoder();

  private readonly finder = new ValueFinder();

  constructor(private readonly redaction: Redaction) {}

  /**
   * The tree of a body of one message, or of one frame. The recorder reads
   * the body as a message first, and as a frame only when the body is not a
   * correct message: no field has the number 0, so a correct message never
   * starts with a byte from 0 to 7, as a frame does. For a body that the
   * recorder cannot read: the cause.
   */
  body(bytes: Uint8Array): { readonly protobuf: MessageTree } | { readonly unread: string } {
    const message = ProtobufMessage.read(bytes);
    if (message instanceof ProtobufMessage) return { protobuf: this.tree(message) };
    const frame = ProtobufFrame.read(bytes);
    if (!(frame instanceof ProtobufFrame)) return { unread: `not a message (${message.cause}) and not a frame (${frame.cause})` };
    const tree = this.frameTree(frame);
    return ProtobufTrees.isUnread(tree) ? { unread: tree.unread } : { protobuf: tree };
  }

  /**
   * The tree of an event of a stream, whose data is base64 of a frame. For
   * an event that the recorder cannot read: the cause, and the count of the
   * bytes that it did not read.
   */
  event(data: string): MessageTree | UnreadEvent {
    const bytes = ProtobufTrees.base64(data);
    if (bytes === undefined) return { unread: "not base64", bytes: ProtobufTrees.encoder.encode(data).length };
    const frame = ProtobufFrame.read(bytes);
    return frame instanceof ProtobufFrame ? this.frameTree(frame) : { unread: frame.cause, bytes: bytes.length };
  }

  /**
   * The tree of the message of a frame with the flag 0. The recorder does
   * not read the message of another frame: in the Connect protocol, the flag
   * 1 is a compressed message, and the frame with the flag 2, at the end of a
   * stream, can have the trailers of the response.
   */
  private frameTree(frame: ProtobufFrame): MessageTree | UnreadEvent {
    const bytes = frame.message.length;
    if (frame.flag !== 0) return { unread: `frame flag ${frame.flag}`, bytes };
    const message = ProtobufMessage.read(frame.message);
    return message instanceof ProtobufMessage ? this.tree(message) : { unread: `frame message: ${message.cause}`, bytes };
  }

  /** True for an event that the recorder cannot read. A message never has the key `unread`: each key of a message is a field number. */
  private static isUnread(tree: MessageTree | UnreadEvent): tree is UnreadEvent {
    return "unread" in tree;
  }

  /** The tree of a message of a body, or of an event: the first level of the tree. */
  private tree(message: ProtobufMessage): MessageTree {
    return this.messageNode(message, 1).tree(this.redaction);
  }

  /** The node of a message at this level: the first level is the body. */
  private messageNode(message: ProtobufMessage, level: number): MessageNode {
    const fields = new Map<number, TreeNode[]>();
    for (const field of message.fields) {
      const values = fields.get(field.number) ?? [];
      values.push(this.valueNode(field, level));
      fields.set(field.number, values);
    }
    return new MessageNode(fields);
  }

  /** The node of the value of a field of a message at this level. */
  private valueNode(field: ProtobufField, level: number): TreeNode {
    switch (field.wireType) {
      case "varint":
        return new PlainNode(field.varint <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(field.varint) : { varint: field.varint.toString() });
      case "fixed32":
        return new PlainNode({ fixed32: ProtobufTrees.hex(field.bytes) });
      case "fixed64":
        return new PlainNode({ fixed64: ProtobufTrees.hex(field.bytes) });
      case "length":
        return this.lengthNode(field.bytes, level);
    }
  }

  /** The node of a value with a length: text, a message, the two, or the count of its bytes. */
  private lengthNode(bytes: Uint8Array, level: number): TreeNode {
    if (bytes.length === 0) return new PlainNode({ bytes: 0 });
    const read = level < ProtobufTrees.maxLevels ? ProtobufMessage.read(bytes) : undefined;
    const message = read instanceof ProtobufMessage ? this.messageNode(read, level + 1) : undefined;
    const text = ProtobufMessage.text(bytes);
    if (text === undefined) return message ?? new PlainNode({ bytes: bytes.length });
    const textNode = new TextNode(text, this.finder.in(text));
    return message === undefined ? textNode : TwoReadings.of(textNode, message, bytes.length);
  }

  /**
   * The bytes of base64, or undefined when the text is not base64. It also
   * reads base64 with `-` and `_`, base64 with no `=` at the end, and white
   * space.
   */
  private static base64(text: string): Uint8Array | undefined {
    try {
      return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0));
    } catch {
      return undefined;
    }
  }

  /** The bytes as hex digits, two for each byte, in their order. */
  private static hex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
}
