import { type MessageCompression, type ProtobufField, ProtobufFrame, ProtobufMessage } from "../capture/protobuf-message.ts";
import { type PlaceholderNames, Redaction, type RemovedParts } from "./redaction.ts";
import type { MessageTree, ProtobufTree, UnreadEvent, ValueTree } from "./traffic-line.ts";

/**
 * A text of a tree as the rules of the redaction see it: in a JSON string,
 * as in a JSON body of today. Thus a value gets the same placeholder in a
 * tree and in a JSON string of a text body. The rules would read a bare text
 * of digits as a JSON number, which they do not replace.
 */
class TreeText {
  /** The JSON form of the text, which the rules get: a quote, the text with its escapes, and a quote. */
  static form(text: string): string {
    return JSON.stringify(text);
  }

  /**
   * The text after the rules. The rules get the JSON form of the text, and
   * then the text comes back from its JSON form. A placeholder has no quote
   * and no backslash, so the JSON form still parses, and each character
   * other than a replaced value stays.
   */
  static redacted(redaction: Redaction, text: string): string {
    return TreeText.parsed(redaction.text(TreeText.form(text)));
  }

  /** The text of a JSON form after the rules. */
  static parsed(form: string): string {
    const redacted: unknown = JSON.parse(form);
    if (typeof redacted !== "string") throw new TypeError("The redaction of a JSON string gave no JSON string.");
    return redacted;
  }
}

/**
 * What a reading of a value shows, in the form in which the two readings
 * compare it with the values that the rules find. The rules see a text in
 * its JSON form. They give a UUID, hex digits and an email in small letters,
 * a secret with no backslash, and an email with `@` in the place of `%40`.
 * Thus the form is the JSON form of the text, with small letters and with no
 * backslash. A value is also looked for with `@` in the place of each `%40`,
 * in the text and in the value.
 */
class ShownText {
  private readonly form: string;
  /** The form with `@` in the place of each `%40`, when the form has `%40`. */
  private readonly formWithAt: string | undefined;

  constructor(shown: string) {
    this.form = ShownText.form(JSON.stringify(shown));
    this.formWithAt = this.form.includes("%40") ? ShownText.withAt(this.form) : undefined;
  }

  /**
   * The form of a text, or of a value that the rules find: small letters for
   * the letters A to Z, and no backslash. A UUID, hex digits and an email have
   * only these letters, so the other letters stay.
   */
  static form(text: string): string {
    return text.replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase()).replaceAll("\\", "");
  }

  private static withAt(text: string): string {
    return text.replaceAll("%40", "@");
  }

  /** True when the text shows none of these values, each in its form. */
  showsNone(values: Iterable<string>): boolean {
    for (const value of values) if (this.shows(value)) return false;
    return true;
  }

  private shows(value: string): boolean {
    if (this.form.includes(value)) return true;
    const valueWithAt = ShownText.withAt(value);
    // With no `%40` in the form and in the value, the search with `@` is the same search again.
    if (this.formWithAt === undefined && valueWithAt === value) return false;
    return (this.formWithAt ?? this.form).includes(valueWithAt);
  }
}

/** A query or a fragment that the rules remove in the JSON form of a text, and the index of its first character in that form. */
interface RemovedPart {
  readonly part: string;
  readonly offset: number;
}

/** Some bytes of a value, from the byte `start` up to the byte `end`, which is not one of them. */
interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/** The hidden bytes of a value in a message, and the offset of the value in the bytes of the message. */
interface PlacedHiddenBytes {
  readonly offset: number;
  readonly hidden: HiddenBytes | undefined;
}

/**
 * The bytes of a value that a reading of it hides (review of ER02), as their
 * positions in the bytes of the value. A reading hides a byte when the rules
 * remove the byte as a part of a query or a fragment, or when the reading
 * shows nothing of a value that holds the byte, as for a value that has only
 * the count of its bytes. The two readings of a value compare these
 * positions, and not the text that the rules remove: the same query at
 * another place of the value does not hide these bytes.
 */
class HiddenBytes {
  static readonly none = new HiddenBytes([]);
  private static readonly encoder = new TextEncoder();

  /** The ranges of the hidden bytes, in their order. Two ranges do not touch. */
  private constructor(private readonly ranges: readonly ByteRange[]) {}

  /** All of the bytes of a value of this length. */
  static all(length: number): HiddenBytes {
    return length === 0 ? HiddenBytes.none : new HiddenBytes([{ start: 0, end: length }]);
  }

  /**
   * The bytes of a text that the rules hide, from each query and each
   * fragment that they remove in the JSON form of the text (see `TreeText`),
   * in their order. The bytes of the text are its UTF-8 bytes. Undefined when
   * a part does not give byte positions with certainty: when its start or
   * its end is not between two characters of the text in the JSON form.
   */
  static ofText(form: string, parts: readonly RemovedPart[]): HiddenBytes | undefined {
    const ranges: ByteRange[] = [];
    // The JSON form starts with a quote.
    let index = 1;
    let position = 0;
    for (const { part, offset } of parts) {
      const before = HiddenBytes.byteLength(form, index, offset);
      const removed = HiddenBytes.byteLength(form, offset, offset + part.length);
      if (before === undefined || removed === undefined) return undefined;
      HiddenBytes.add(ranges, position + before, position + before + removed);
      position += before + removed;
      index = offset + part.length;
    }
    return new HiddenBytes(ranges);
  }

  /**
   * The hidden bytes of a message: the hidden bytes of each of its values,
   * each at the offset of the value in the message, in the order of the
   * message. Undefined when the hidden bytes of a value are not known.
   */
  static ofMessage(values: readonly PlacedHiddenBytes[]): HiddenBytes | undefined {
    const ranges: ByteRange[] = [];
    for (const { offset, hidden } of values) {
      if (hidden === undefined) return undefined;
      for (const { start, end } of hidden.ranges) HiddenBytes.add(ranges, offset + start, offset + end);
    }
    return new HiddenBytes(ranges);
  }

  /**
   * True when these hidden bytes hold each byte of the other hidden bytes.
   * The check reads each range of the two one time, in their order.
   */
  holds(other: HiddenBytes): boolean {
    let index = 0;
    for (const { start, end } of other.ranges) {
      let range = this.ranges.at(index);
      while (range !== undefined && range.end <= start) {
        index += 1;
        range = this.ranges.at(index);
      }
      if (range === undefined || range.start > start || range.end < end) return false;
    }
    return true;
  }

  /**
   * These hidden bytes of a rest (ticket ER01), at their places in the value
   * of the rest. `leftOut` is the ranges of the bytes of the value that the
   * rest does not have, in their order. A range of the rest across a
   * left-out range gives a range on each side of it.
   */
  inValue(leftOut: readonly ByteRange[]): HiddenBytes {
    const ranges: ByteRange[] = [];
    let next = 0;
    // The count of the left-out bytes before the place of the byte `start` in the value.
    let shift = 0;
    for (const range of this.ranges) {
      let start = range.start;
      while (start < range.end) {
        let gap = leftOut.at(next);
        while (gap !== undefined && gap.start <= start + shift) {
          shift += gap.end - gap.start;
          next += 1;
          gap = leftOut.at(next);
        }
        const end = gap === undefined ? range.end : Math.min(range.end, gap.start - shift);
        HiddenBytes.add(ranges, start + shift, end + shift);
        start = end;
      }
    }
    return new HiddenBytes(ranges);
  }

  /** Adds a range after the last range, and joins the two when they touch. */
  private static add(ranges: ByteRange[], start: number, end: number): void {
    if (end <= start) return;
    const last = ranges.at(-1);
    if (last !== undefined && last.end >= start) ranges[ranges.length - 1] = { start: last.start, end: Math.max(last.end, end) };
    else ranges.push({ start, end });
  }

  /**
   * The count of the UTF-8 bytes of the characters of the text from the
   * index `start` up to the index `end` of its JSON form. Undefined when
   * these characters of the JSON form are not a part of a JSON string, for
   * example when `end` cuts an escape.
   */
  private static byteLength(form: string, start: number, end: number): number | undefined {
    if (end < start) return undefined;
    let text: unknown;
    try {
      text = JSON.parse(`"${form.slice(start, end)}"`);
    } catch {
      return undefined;
    }
    return typeof text === "string" && text.isWellFormed() ? HiddenBytes.encoder.encode(text).length : undefined;
  }
}

/** What the rules of the redaction do to one text of a tree. */
interface TextFinding {
  /** The values that the rules find in the text, the tokens and the IDs, each in its form. */
  readonly found: ReadonlySet<string>;
  /** The bytes of the text that the rules remove in a query or a fragment, or undefined when they are not known with certainty. */
  readonly hidden: HiddenBytes | undefined;
  /** The text after the rules, with the placeholders of the finder. */
  readonly redacted: string;
}

/**
 * The ports of the finder. It keeps each value that the rules of the
 * redaction find, in its form (see `ShownText`), with no kind: the same
 * value can have one kind in a text and another kind in another text. It
 * does not keep an empty value: each text has the empty text, and an empty
 * value shows nothing. The rules give a secret of only backslashes as an
 * empty value, for example the escaped backslash in `{"token":"\\"}`. It also
 * keeps each query and each fragment that the rules remove, with its offset
 * (ticket ER02).
 */
class FoundValues implements PlaceholderNames, RemovedParts {
  private found = new Set<string>();
  private removedParts: RemovedPart[] = [];

  name(kind: string, value: string, number: number): string {
    const form = ShownText.form(value);
    if (form !== "") this.found.add(form);
    return `<${kind}-${number}>`;
  }

  removed(part: string, offset: number): void {
    this.removedParts.push({ part, offset });
  }

  /** The values and the hidden bytes since the last call, from the JSON form that the rules got, and the text after the rules. */
  take(form: string, redacted: string): TextFinding {
    const finding = { found: this.found, hidden: HiddenBytes.ofText(form, this.removedParts), redacted };
    this.found = new Set();
    this.removedParts = [];
    return finding;
  }
}

/**
 * Finds the values that the rules of the redaction replace in a text, and
 * the bytes of each query and each fragment that the rules remove. It has
 * its own redaction, so it gives no number of the placeholders of the line.
 */
class ValueFinder {
  private readonly values = new FoundValues();
  private readonly rules = new Redaction(this.values, this.values);

  /** What the rules do to the text, which they see as a tree text. */
  in(text: string): TextFinding {
    const form = TreeText.form(text);
    return this.values.take(form, TreeText.parsed(this.rules.text(form)));
  }
}

/** A value of a tree before the redaction, with the values that the rules find in it. */
abstract class TreeNode {
  /** Shows nothing: see `shown()`. */
  protected static readonly nothing = new Uint8Array(0);

  constructor(
    /**
     * The values that the rules find in this value, the tokens and the IDs,
     * each in its form: in each reading, also in a reading that does not
     * stay. No reading of a value with two readings may show one of them.
     */
    readonly found: ReadonlySet<string>,
    /**
     * The bytes of this value that what it shows hides (see `HiddenBytes`),
     * or undefined when they are not known with certainty.
     */
    readonly hidden: HiddenBytes | undefined,
  ) {}

  /** The tree of the value, with each text after the redaction. */
  abstract tree(redaction: Redaction): ValueTree;

  /**
   * What a value with a length shows in the message reading of its message,
   * in the place of its bytes: see `TwoReadings`. The message keeps the
   * bytes of a value with no length.
   */
  abstract shown(): Uint8Array;
}

/** A value that the tree writes with no text: a varint, a 32-bit or a 64-bit value, or the count of the bytes of a value. */
class PlainNode extends TreeNode {
  constructor(
    private readonly value: ValueTree,
    found: ReadonlySet<string> = new Set(),
    hidden: HiddenBytes = HiddenBytes.none,
  ) {
    super(found, hidden);
  }

  /** A value with a length that the tree writes as the count of its bytes. It hides all of its bytes. */
  static count(bytes: number, found?: ReadonlySet<string>): PlainNode {
    return new PlainNode({ bytes }, found, HiddenBytes.all(bytes));
  }

  tree(): ValueTree {
    return this.value;
  }

  /** A value with a length that the tree writes as the count of its bytes shows nothing. */
  shown(): Uint8Array {
    return TreeNode.nothing;
  }
}

/** A value with a length that is text. */
class TextNode extends TreeNode {
  private static readonly encoder = new TextEncoder();

  constructor(
    private readonly text: string,
    readonly finding: TextFinding,
  ) {
    super(finding.found, finding.hidden);
  }

  tree(redaction: Redaction): string {
    return TreeText.redacted(redaction, this.text);
  }

  /** The text after the redaction. */
  shown(): Uint8Array {
    return TextNode.encoder.encode(this.finding.redacted);
  }
}

/** One value of a field of a message: the field number and the node. */
interface MessageValue {
  readonly number: number;
  readonly node: TreeNode;
  /**
   * The bytes of the value in the bytes of the message, when the message
   * shows what the node shows in their place: for a value with a length, and
   * for each value on the path of a left-out field (ticket ER01).
   */
  readonly place?: Uint8Array;
  /**
   * What the rest of the message has in the place of a value on the path of
   * a left-out field (ticket ER01): no byte for a left-out value, and the
   * rest of a value that holds a left-out field. See `MessageNode.rest()`.
   */
  readonly rest?: RestBytes;
}

/**
 * The rest of a value that holds a left-out field (ticket ER01): its bytes
 * with no byte of a left-out value, at each level. It also has the places of
 * the left-out bytes in the value. From them, the bytes that the rest as
 * text hides map to their places in the value (review of ER02).
 */
class RestBytes {
  constructor(
    readonly bytes: Uint8Array,
    /** The ranges of the bytes of the value that the rest does not have, in their order. */
    private readonly leftOut: readonly ByteRange[],
  ) {}

  /** The rest of a value of this length that has no byte in the rest: a left-out value, or a value that the recorder cannot read. */
  static leftOut(length: number): RestBytes {
    return new RestBytes(new Uint8Array(0), [{ start: 0, end: length }]);
  }

  /** The left-out ranges of the value, at the offset of the value in its message. */
  leftOutAt(offset: number): ByteRange[] {
    return this.leftOut.map(({ start, end }) => ({ start: offset + start, end: offset + end }));
  }

  /** These hidden bytes of the rest, at their places in the value. Undefined when they are not known. */
  inValue(hidden: HiddenBytes | undefined): HiddenBytes | undefined {
    return hidden?.inValue(this.leftOut);
  }
}

/** A message: the values of its fields, in the order of the message. */
class MessageNode extends TreeNode {
  private shownBytes: Uint8Array | undefined;

  constructor(
    private readonly bytes: Uint8Array,
    private readonly values: readonly MessageValue[],
  ) {
    super(new Set(values.flatMap(({ node }) => [...node.found])), MessageNode.hiddenOf(bytes, values));
  }

  /**
   * The bytes of the message that its message reading hides: the hidden
   * bytes of each value that shows what its node shows (see `shown()`). The
   * tags, the lengths and the other values with no length show their bytes.
   */
  private static hiddenOf(bytes: Uint8Array, values: readonly MessageValue[]): HiddenBytes | undefined {
    return HiddenBytes.ofMessage(values.flatMap(({ node, place }) => (place === undefined ? [] : [{ offset: place.byteOffset - bytes.byteOffset, hidden: node.hidden }])));
  }

  tree(redaction: Redaction): MessageTree {
    const fields = new Map<number, ValueTree[]>();
    for (const { number, node } of this.values) {
      const trees = fields.get(number) ?? [];
      trees.push(node.tree(redaction));
      fields.set(number, trees);
    }
    const tree: Record<string, ValueTree | ValueTree[]> = {};
    for (const [number, trees] of fields) tree[String(number)] = trees.length === 1 && trees[0] !== undefined ? trees[0] : trees;
    return tree;
  }

  /**
   * The bytes of the message, with each value with a length replaced with
   * what it shows. The tags, the lengths and the values with no length stay
   * as their bytes. A value on the path of a left-out field shows only what
   * its node shows, also when it has no length (ticket ER01). The bytes of a
   * value are a part of the bytes of the message, so their offset gives
   * their place.
   */
  shown(): Uint8Array {
    this.shownBytes ??= this.replaced((value) => value.node.shown());
    return this.shownBytes;
  }

  /**
   * The rest of the message (ticket ER01): its bytes with no byte of a
   * left-out value, at each level. The tags and the lengths stay. A value
   * that holds a left-out field has its own rest in its place, and a value on
   * the path that the recorder cannot read has no byte.
   */
  rest(): RestBytes {
    const leftOut = this.values.flatMap(({ place, rest }) => (place === undefined || rest === undefined ? [] : rest.leftOutAt(place.byteOffset - this.bytes.byteOffset)));
    return new RestBytes(this.replaced((value) => value.rest?.bytes), leftOut);
  }

  /** The bytes of the message, with the place of each value replaced with the bytes that `replacement` gives. A value with no place, or with no replacement, stays. */
  private replaced(replacement: (value: MessageValue) => Uint8Array | undefined): Uint8Array {
    const parts: Uint8Array[] = [];
    let position = 0;
    for (const value of this.values) {
      const bytes = value.place === undefined ? undefined : replacement(value);
      if (value.place === undefined || bytes === undefined) continue;
      const start = value.place.byteOffset - this.bytes.byteOffset;
      parts.push(this.bytes.subarray(position, start), bytes);
      position = start + value.place.length;
    }
    parts.push(this.bytes.subarray(position));
    const shown = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      shown.set(part, offset);
      offset += part.length;
    }
    return shown;
  }
}

/** One reading of a value with two readings, with the values that the rules find in the two readings. */
class OneReading extends TreeNode {
  constructor(
    private readonly reading: TreeNode,
    found: ReadonlySet<string>,
  ) {
    super(found, reading.hidden);
  }

  tree(redaction: Redaction): ValueTree {
    return this.reading.tree(redaction);
  }

  shown(): Uint8Array {
    return this.reading.shown();
  }
}

/** A value with a length that is text and a message, with the two readings in the tree. */
class TwoReadings extends TreeNode {
  /** Decodes what a message reading shows. A byte that is not UTF-8 becomes U+FFFD, and the other bytes stay. */
  private static readonly utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
  /** The largest size of a value in bytes, times the count of its found values, that the check reads: 64 Mi (ticket ER25). */
  private static readonly maxCheck = 67_108_864;

  /** The two readings hide the same bytes, so the value hides the bytes that its text reading hides. */
  private constructor(
    private readonly text: TextNode,
    private readonly message: MessageNode,
    found: ReadonlySet<string>,
  ) {
    super(found, text.hidden);
  }

  /**
   * The value with the readings that the line can have. The found values
   * are the tokens and the IDs that the rules find in the text and in each
   * text of the message at each level, also in a reading of a value that
   * does not stay. A reading stays only when what it shows has none of the
   * found values, and when it hides each byte of the value that the other
   * reading hides: each byte that the rules remove in a query or a fragment
   * of the other reading (review of ER02). The two readings compare the
   * positions of these bytes in the bytes of the value. Thus a reading does
   * not stay when it shows a part of a query or of a fragment that the rules
   * remove in the other reading, for example when the query goes on across
   * the bytes of a tag in the text reading, also when the same query occurs
   * at another place of the value. When the hidden bytes of a reading are not
   * known with certainty, no reading stays.
   *
   * The text reading shows its text after the redaction. The message reading
   * shows the bytes of the value, with each value with a length replaced with
   * what that value shows (see `shown()`). Thus a reading that stays shows no
   * found value at any place: not after the bytes of a tag, where the rules
   * do not find it, not in 64-bit values, and not across two fields. When no
   * reading can stay, the line has the count of the bytes, which hides all
   * of the bytes of the value.
   *
   * The time of this check grows with the size of the value times the count
   * of its found values. The check of the hidden bytes reads the ranges of
   * the two readings one time, in their order. When the size of the value in
   * bytes, times the count of its found values, is more than 64 Mi, the
   * recorder does not do the check: no reading stays (ticket ER25).
   *
   * A value that holds a left-out field (ticket ER01) gives its `rest`,
   * because its text would show the bytes of that field. Then `text` is the
   * rest of the value as text (see `MessageNode.rest()`). It cannot stay,
   * and the line never has it. It only checks the message reading: the bytes
   * that the rest hides are compared at their places in the value.
   */
  static of(text: TextNode, message: MessageNode, bytes: number, rest?: RestBytes): TreeNode {
    const found = new Set([...text.found, ...message.found]);
    if (bytes * found.size > TwoReadings.maxCheck) return PlainNode.count(bytes, found);
    const textHidden = rest === undefined ? text.hidden : rest.inValue(text.hidden);
    const keepText = rest === undefined && TwoReadings.hidesEach(text.hidden, message.hidden) && new ShownText(text.finding.redacted).showsNone(found);
    const keepMessage = TwoReadings.hidesEach(message.hidden, textHidden) && new ShownText(TwoReadings.utf8.decode(message.shown())).showsNone(found);
    if (keepText && keepMessage) return new TwoReadings(text, message, found);
    if (keepText) return new OneReading(text, found);
    if (keepMessage) return new OneReading(message, found);
    return PlainNode.count(bytes, found);
  }

  /** True when the two are known, and a reading with the hidden bytes `own` hides each byte that the other reading hides. */
  private static hidesEach(own: HiddenBytes | undefined, other: HiddenBytes | undefined): boolean {
    return own !== undefined && other !== undefined && own.holds(other);
  }

  tree(redaction: Redaction): ValueTree {
    return { text: this.text.tree(redaction), message: this.message.tree(redaction) };
  }

  /** The text reading: the two readings show no found value. */
  shown(): Uint8Array {
    return this.text.shown();
  }
}

/**
 * The fields of a message that the recorder leaves out of a tree, from their
 * field paths, for example `2.15.4` (ticket ER01). A field path is the field
 * numbers from the message of the body, each from 1 to 536870911, with a `.`
 * between two numbers. Each value of a field gets the fields of the path in
 * that value, also when the field occurs more than one time.
 */
export class LeftOutFields {
  /** No field is left out. */
  static readonly none = new LeftOutFields();
  private static readonly fieldPath = /^[1-9]\d*(?:\.[1-9]\d*)*$/;

  /** True when the recorder leaves out the value. */
  private isWhole = false;
  /** The fields that the recorder leaves out in the value of a field, by field number. */
  private readonly inner = new Map<number, LeftOutFields>();

  private constructor() {}

  /**
   * The fields of these field paths. A path that is not field numbers with a
   * `.` between two numbers is an error, and so is a field number that no
   * message can have: more than 536870911. The check reads each number as a
   * `bigint`, so a number with many digits cannot become a smaller number.
   */
  static of(paths: readonly string[]): LeftOutFields {
    const fields = new LeftOutFields();
    for (const path of paths) {
      const numbers = LeftOutFields.fieldPath.test(path) ? path.split(".") : [];
      if (numbers.length === 0 || numbers.some((number) => BigInt(number) > ProtobufMessage.maxFieldNumber)) {
        throw new TypeError(`The field path "${path}" is not field numbers from 1 to ${ProtobufMessage.maxFieldNumber} with a "." between two numbers.`);
      }
      let value: LeftOutFields = fields;
      for (const number of numbers) value = value.add(Number(number));
      value.isWhole = true;
    }
    return fields;
  }

  /** True when the recorder leaves out the value. */
  get whole(): boolean {
    return this.isWhole;
  }

  /** True when the value is on the path of a left-out field: the recorder leaves out the value, or a field in it. */
  get onPath(): boolean {
    return this.isWhole || this.inner.size > 0;
  }

  /** The fields that the recorder leaves out in the value of the field with this number. */
  in(number: number): LeftOutFields {
    return this.inner.get(number) ?? LeftOutFields.none;
  }

  /** True when these fields and the other fields are the same left-out fields, at each level. */
  equals(other: LeftOutFields): boolean {
    if (this.isWhole !== other.isWhole || this.inner.size !== other.inner.size) return false;
    for (const [number, value] of this.inner) if (!(other.inner.get(number)?.equals(value) ?? false)) return false;
    return true;
  }

  private add(number: number): LeftOutFields {
    const value = this.inner.get(number) ?? new LeftOutFields();
    this.inner.set(number, value);
    return value;
  }
}

/**
 * Makes the tree of a protobuf body, which a person can read (plan of more
 * AI products, rule 15). The recorder has no schema, so it does not know the
 * type of a value with a length: it reads such a value as text and as a
 * message. `traffic-line.ts` has the forms of a tree. Each text of a tree
 * goes through the redaction of the recording as a JSON string (see
 * `TreeText`), so the same value gets the same placeholder in a tree and in
 * the other lines. A value with two readings keeps only the readings that
 * show no token and no ID that the rules find in one of the two readings,
 * and that hide each byte that the rules remove in a query or a fragment of
 * the other reading (see `TwoReadings`). The message of a frame with the flag 1 is compressed: the
 * `MessageCompression` removes the compression, and the tree names it
 * (ticket T29). A frame comes in a body of one frame, as base64 in
 * an event of a stream, or as bytes in a response of the type
 * `application/connect+proto` (ticket T40).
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

  constructor(
    private readonly redaction: Redaction,
    private readonly compression: MessageCompression,
  ) {}

  /**
   * The tree of a body of one message, or of one frame. The recorder reads
   * the body as a message first, and as a frame only when the body is not a
   * correct message: no field has the number 0, so a correct message never
   * starts with a byte from 0 to 7, as a frame does. The tree has no value of
   * the fields that `leftOut` names, in a message or in a frame. For a body
   * that the recorder cannot read: the cause.
   */
  body(bytes: Uint8Array, leftOut: LeftOutFields): { readonly protobuf: ProtobufTree } | { readonly unread: string } {
    const message = ProtobufMessage.read(bytes);
    if (message instanceof ProtobufMessage) return { protobuf: this.tree(message, bytes, leftOut) };
    const frame = ProtobufFrame.read(bytes);
    if (!(frame instanceof ProtobufFrame)) return { unread: `not a message (${message.cause}) and not a frame (${frame.cause})` };
    const tree = this.frameTree(frame, leftOut);
    return ProtobufTrees.isUnread(tree) ? { unread: tree.unread } : { protobuf: tree };
  }

  /**
   * The tree of an event of a stream, whose data is base64 of a frame. For
   * an event that the recorder cannot read: the cause, and the count of the
   * bytes that it did not read.
   */
  event(data: string): ProtobufTree | UnreadEvent {
    const bytes = ProtobufTrees.base64(data);
    if (bytes === undefined) return { unread: "not base64", bytes: ProtobufTrees.encoder.encode(data).length };
    return this.frame(bytes);
  }

  /**
   * The tree of the bytes of one frame: of an event of a stream, or of a
   * response of the type `application/connect+proto` (ticket T40). For a
   * frame that the recorder cannot read: the cause, and the count of the
   * bytes that it did not read.
   */
  frame(bytes: Uint8Array): ProtobufTree | UnreadEvent {
    const frame = ProtobufFrame.read(bytes);
    return frame instanceof ProtobufFrame ? this.frameTree(frame, LeftOutFields.none) : { unread: frame.cause, bytes: bytes.length };
  }

  /**
   * The tree of the message of a frame with the flag 0 or 1. For the flag 1,
   * the message is compressed: the recorder removes the compression, reads
   * the message, and the tree names the compression. The recorder does not
   * read the message of another frame: the frame with the flag 2 or 3 ends a
   * stream, and can have the trailers of the response, and the Connect
   * protocol names no other bit of the flag. For a frame whose message the
   * recorder cannot read: the cause, and the count of the bytes of the
   * message of the frame.
   */
  private frameTree(frame: ProtobufFrame, leftOut: LeftOutFields): ProtobufTree | UnreadEvent {
    const bytes = frame.message.length;
    if (frame.endsStream || frame.unknownFlag) return { unread: `frame flag ${frame.flag}`, bytes };
    if (!frame.compressed) return this.messageTree(frame.message, "frame message", bytes, leftOut);
    const removed = this.compression.remove(frame.message);
    if ("cause" in removed) return { unread: `compression: ${removed.cause}`, bytes };
    const message = this.messageTree(removed.bytes, `${removed.compression} message`, bytes, leftOut);
    return ProtobufTrees.isUnread(message) ? message : { compressed: removed.compression, message };
  }

  /** The tree of the message of a frame from these bytes, or the cause after `place`, and the count of the bytes of the message of the frame. */
  private messageTree(bytes: Uint8Array, place: string, frameBytes: number, leftOut: LeftOutFields): MessageTree | UnreadEvent {
    const message = ProtobufMessage.read(bytes);
    return message instanceof ProtobufMessage ? this.tree(message, bytes, leftOut) : { unread: `${place}: ${message.cause}`, bytes: frameBytes };
  }

  /** True for an event that the recorder cannot read. A tree never has the key `unread`: each key of a message is a field number, and a compressed message has other keys. */
  private static isUnread(tree: ProtobufTree | UnreadEvent): tree is UnreadEvent {
    return "unread" in tree;
  }

  /** The tree of a message of a body, or of an event, from these bytes: the first level of the tree. */
  private tree(message: ProtobufMessage, bytes: Uint8Array, leftOut: LeftOutFields): MessageTree {
    return this.messageNode(message, bytes, 1, leftOut).tree(this.redaction);
  }

  /** The node of a message from these bytes, at this level, with no value of the fields that `leftOut` names: the first level is the body. */
  private messageNode(message: ProtobufMessage, bytes: Uint8Array, level: number, leftOut: LeftOutFields): MessageNode {
    const values: MessageValue[] = [];
    let end = 0;
    for (const field of message.fields) {
      const place = ProtobufTrees.place(field, bytes, end);
      end = place.byteOffset - bytes.byteOffset + place.length;
      values.push(this.messageValue(field, place, level, leftOut.in(field.number)));
    }
    return new MessageNode(bytes, values);
  }

  /**
   * One value of a field of a message at this level, whose bytes are
   * `place`. A value on the path of a left-out field (ticket ER01) is made
   * before any reading of it. A left-out value, of each wire type, and a
   * value with no length on the path, have only the count of their bytes:
   * they show nothing, and their rest has no byte. A value with a length that
   * holds a left-out field: see `parentValue()`.
   */
  private messageValue(field: ProtobufField, place: Uint8Array, level: number, leftOut: LeftOutFields): MessageValue {
    const { number } = field;
    if (!leftOut.onPath) return { number, node: this.valueNode(field, level), ...(field.wireType === "length" ? { place } : {}) };
    if (leftOut.whole || field.wireType !== "length") return { number, node: PlainNode.count(place.length), place, rest: RestBytes.leftOut(place.length) };
    return { number, place, ...this.parentValue(field.bytes, level, leftOut) };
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

  /**
   * The node and the rest of a value with a length that holds a left-out
   * field (ticket ER01). Its text reading would show the bytes of that field,
   * so the line never has it. The rest of the value is its bytes with no byte
   * of a left-out value, at each level (see `MessageNode.rest()`). When the
   * rest is text, the message reading has the check of `TwoReadings` with
   * that text: it stays only when it shows no value that the rules find in
   * the rest or in its own texts, and when it hides each byte that the rules
   * remove in a query or a fragment of the rest, at the place of that byte in
   * the value (review of ER02). When it does not stay, the value has only the
   * count of its bytes, and the outer values get its found values. A value
   * that is not a message has only the count of its bytes, and no rest: the
   * recorder cannot find the left-out field in it.
   */
  private parentValue(bytes: Uint8Array, level: number, leftOut: LeftOutFields): Pick<MessageValue, "node" | "rest"> {
    const read = bytes.length > 0 && level < ProtobufTrees.maxLevels ? ProtobufMessage.read(bytes) : undefined;
    if (!(read instanceof ProtobufMessage)) return { node: PlainNode.count(bytes.length), rest: RestBytes.leftOut(bytes.length) };
    const message = this.messageNode(read, bytes, level + 1, leftOut);
    const rest = message.rest();
    const text = ProtobufMessage.text(rest.bytes);
    return { node: text === undefined ? message : TwoReadings.of(new TextNode(text, this.finder.in(text)), message, bytes.length, rest), rest };
  }

  /** The node of a value with a length: text, a message, the two, or the count of its bytes. */
  private lengthNode(bytes: Uint8Array, level: number): TreeNode {
    if (bytes.length === 0) return PlainNode.count(0);
    const read = level < ProtobufTrees.maxLevels ? ProtobufMessage.read(bytes) : undefined;
    const message = read instanceof ProtobufMessage ? this.messageNode(read, bytes, level + 1, LeftOutFields.none) : undefined;
    const text = ProtobufMessage.text(bytes);
    if (text === undefined) return message ?? PlainNode.count(bytes.length);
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

  /**
   * The bytes of the value of a field in the bytes of its message, when the
   * field before it ends at `start` (ticket ER01). A 64-bit value, a 32-bit
   * value and a value with a length have their bytes. A varint has only its
   * number, so its bytes come after its tag. A varint ends at its first byte
   * below 0x80, also when it is longer than it must be. The message is
   * correct, so each varint ends.
   */
  private static place(field: ProtobufField, bytes: Uint8Array, start: number): Uint8Array {
    if (field.wireType !== "varint") return field.bytes;
    const value = ProtobufTrees.afterVarint(bytes, start);
    return bytes.subarray(value, ProtobufTrees.afterVarint(bytes, value));
  }

  /** The offset after the varint that starts at this offset. */
  private static afterVarint(bytes: Uint8Array, offset: number): number {
    let end = offset;
    while ((bytes[end] ?? 0) >= 0x80) end += 1;
    return end + 1;
  }

  /** The bytes as hex digits, two for each byte, in their order. */
  private static hex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
}
