import { EventStreamParser } from "../event-stream-parser.ts";
import type { ResponseHead } from "../exchange.ts";
import { type MessageCompression, type NotRead, ProtobufFrame, ProtobufFrameCutter, ProtobufMessage } from "../protobuf-message.ts";
import { ProtobufFields, UnreadField } from "./protobuf-fields.ts";

/** The conversation of an event (`1.1.2`): its ID, and its model when the event names one. */
export interface ConversationFact {
  readonly id: string;
  /** The model of the conversation in `1.1.2.6.2`. */
  readonly model?: string;
}

/** The message of an event (`1.1.3`): its ID, its kind, and true when the event ends the answer. */
export interface MessageFact {
  readonly id: string;
  /** `1.1.3.3`: 1 is the prompt message, and 2 is the answer message. Undefined for another value or no value. */
  readonly kind: "prompt" | "answer" | undefined;
  /** True when `1.1.3.7` is 1: the event ends the answer (F20). */
  readonly end: boolean;
}

/** A group of blocks (`1.1.4`): its ID, and the ID of its message. */
export interface GroupFact {
  readonly id: string;
  readonly messageId: string;
}

/** A page in the output of a tool (`.13.4.1` of a tool block): its title in `1` and its address in `3`. */
interface PageFact {
  readonly title?: string;
  readonly address?: string;
}

/** The output of a tool block: its `.13`, or the output of a command as one text (ticket T39). */
export interface ToolOutputFact {
  /**
   * The pages of a list of pages (`.13.4`), in their order: the output of a
   * web search and of the tool that reads a page. Absent for each other form
   * of output, for example the output of a tool of a connector (`.13.13`).
   */
  readonly pages?: readonly PageFact[];
  /**
   * The output of the tool that runs a command (ticket T39): the text in `.9`
   * of a tool block with 3 in `.10.1` and with no `.13`. Absent for an output
   * in `.13`.
   */
  readonly text?: string;
}

/** The tool of a tool block: a block with the name of a tool in `1.1.5.40` (ticket T20). */
export interface ToolFact {
  /** `.40`: the name of the tool, as it is: a short name, or a name of the form `mcp__<connector>__<tool>`. */
  readonly name: string;
  /** `.16`: the input of the tool, as a text. */
  readonly input?: string;
  /** True when `.8` is 2: the block is done. */
  readonly done: boolean;
  /** `.13`: the output, when the event has it. */
  readonly output?: ToolOutputFact;
}

/** The thinking of a thinking block: a block with 1 in `1.1.5.10.1` (ticket T21). */
export interface ThinkingFact {
  /** True when `.4` is 1: the block is complete. */
  readonly complete: boolean;
  /** `.12`: the text of each part of the thinking so far, in their order. Absent when the event has no `.12`. */
  readonly parts?: readonly string[];
}

/** A block (`1.1.5`): its ID, the ID of its group, if it is a text block, all the text so far of a text block, the tool of a tool block, and the thinking of a thinking block. */
export interface BlockFact {
  readonly id: string;
  readonly groupId: string;
  /** True when the block has 2 in `.10.1` in the event: a text block (ticket T39). */
  readonly textBlock: boolean;
  /** `1.1.5.9`: all the text of a text block so far. Only a text block has it (ticket T39). */
  readonly text?: string;
  /** The tool of a tool block (ticket T20). Only a block with a name in `.40` has it. */
  readonly tool?: ToolFact;
  /** The thinking of a thinking block (ticket T21). Only a block with 1 in `.10.1` has it. */
  readonly thinking?: ThinkingFact;
}

/** A part of a block (`1.2`): the ID of its block, and more text of a text block or of the thinking. It has at least one of the two texts. */
export interface PartFact {
  readonly blockId: string;
  /** `1.2.2`: more text of a text block. */
  readonly text?: string;
  /** `1.2.6.1`: more text of the thinking (ticket T21). */
  readonly thinking?: string;
}

/**
 * What the reader needs of one event of the stream. An event with only
 * fields that the class does not read gives an event with no fact.
 */
export class AnswerEvent {
  constructor(
    readonly conversation: ConversationFact | undefined,
    readonly message: MessageFact | undefined,
    /** The groups, in the order of the event. One event can have one group or a list. */
    readonly groups: readonly GroupFact[],
    /** The blocks, in the order of the event. One event can have one block or a list. */
    readonly blocks: readonly BlockFact[],
    readonly part: PartFact | undefined,
  ) {}
}

/**
 * An event that lists the messages of its conversation: more than one
 * message in `1.1.3` (ticket T37). The page shows these messages again, and
 * Claude did not send them as a new answer. The class reads only the
 * conversation in `1.1.2`: its ID and its model. It reads no message, no
 * group, no block and no part of a list.
 */
export class MessageList {
  constructor(readonly conversation: ConversationFact | undefined) {}
}

/** A frame that ends the stream: the flag 2 or 3. The class does not read its bytes. */
export class StreamEnd {}

/** An event that the class cannot read, and the cause. The cause is a fixed text, with no part of the event. */
export class UnreadableEvent {
  constructor(readonly cause: string) {}
}

/**
 * An event whose lines passed the limit of the app before the event ended
 * (ticket ER28), or a frame of a response of the type
 * `application/connect+proto` with a length of more than 4 MiB (ticket T37).
 * The class reads no later piece of the stream.
 */
export class TooLargeEvent {}

/**
 * Cuts the body of a stream response into the frame of each event, while
 * the pieces of the body come. A cut between two pieces can be at each place
 * of an event. After the result that stops it, a source gives no result.
 */
interface FrameSource {
  /** The bytes at the start of a cause of a frame that is not correct, for example "The data of the event". */
  readonly place: string;
  /** The bytes of the frame of each event that the piece completes, or the result of an event that the class cannot read, in their order. */
  push(piece: Uint8Array): (Uint8Array | UnreadableEvent | TooLargeEvent)[];
}

/**
 * The frames of an event stream (ticket T15): the data of each event is
 * base64 of a frame. The parser has the limit of the app for one event
 * (ticket ER28): when the lines of an event pass it, the last result is the
 * `TooLargeEvent`, and the source holds no part of the event.
 */
class EventStreamFrames implements FrameSource {
  private static readonly notBase64 = new UnreadableEvent("The data of the event is not base64.");
  private static readonly tooLarge = new TooLargeEvent();

  readonly place = "The data of the event";
  /** The text of the stream: the data of each event is base64, so the source keeps a character of UTF-8 that two pieces split. */
  private readonly decoder = new TextDecoder();
  private readonly parser = new EventStreamParser(EventStreamParser.appLimit);

  push(piece: Uint8Array): (Uint8Array | UnreadableEvent | TooLargeEvent)[] {
    if (this.parser.stopped) return [];
    const frames = this.parser.push(this.decoder.decode(piece, { stream: true })).map((event) => EventStreamFrames.base64(event.data) ?? EventStreamFrames.notBase64);
    return this.parser.stopped ? [...frames, EventStreamFrames.tooLarge] : frames;
  }

  /** The bytes of base64, or undefined when the data is not base64. */
  private static base64(data: string): Uint8Array | undefined {
    let binary: string;
    try {
      binary = atob(data);
    } catch {
      return undefined;
    }
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }
}

/**
 * The frames of a response of the type `application/connect+proto` (ticket
 * T37): the frames of the Connect protocol, one after the other, with no
 * event and no base64. The general `ProtobufFrameCutter` cuts them. A frame
 * with a length of more than 4 MiB is an event over the limit of the app, as
 * in an event stream (ticket ER28): the last result is the `TooLargeEvent`,
 * and the source reads no later frame. Bytes at the end that are not a
 * complete frame give nothing.
 */
class ConnectFrames implements FrameSource {
  private static readonly tooLarge = new TooLargeEvent();

  readonly place = "The frame";
  private readonly cutter = new ProtobufFrameCutter();

  push(piece: Uint8Array): (Uint8Array | TooLargeEvent)[] {
    if (this.cutter.stopped) return [];
    const frames = this.cutter.push(piece);
    return this.cutter.stopped ? [...frames, ConnectFrames.tooLarge] : frames;
  }
}

/**
 * Reads the answer stream of Claude: the response of `StreamTimeline`
 * (ticket T15, and rule 15 of the plan of more AI products). The response is
 * an event stream, and the data of each event is base64 of a frame of the
 * Connect protocol. A response of the type `application/connect+proto` has
 * the frames, one after the other, with no event and no base64: the class
 * reads each frame as the frame of an event (ticket T37). The class compares
 * the media type with no parameter and with no case of the letters, and
 * reads each other response as an event stream. The flag 0 is a message, the
 * flag 1 is a compressed message, and the flags 2 and 3 end the stream. For
 * each event, the class gives what the reader needs, by the field numbers of
 * the README of the fixtures of Claude:
 *
 * - `1.1.2` the conversation: `.1` its ID, and `.6.2` its model;
 * - `1.1.3` a message: `.1` its ID, `.3` its kind, and `.7` the end of the answer;
 * - `1.1.4` each group: `.1` its ID, and `.2` the ID of its message;
 * - `1.1.5` each block: `.1` its ID, `.2` the ID of its group, `.10.1` the
 *   kind of the block, and `.9` a text. The kind is 1 for a thinking block, 2
 *   for a text block, and 3 for the output of the tool that runs a command.
 *   Only a text block has text of the answer in `.9` (ticket T39);
 * - the tool of a tool block (ticket T20): `1.1.5.40` the name of the tool,
 *   and for a block with a name, `.16` the input, `.8` 2 when the block is
 *   done, and `.13` the output. The class reads the pages of an output with
 *   a list of pages in `.13.4`: in each page `.13.4.1`, `1` the title and
 *   `3` the address. It does not read another form of output. A tool block
 *   with no `.13`, with 3 in `.10.1` and with a text in `.9` has that text as
 *   its output (ticket T39);
 * - the thinking of a thinking block (ticket T21): for a block with 1 in
 *   `.10.1`, `.4` 1 when the block is complete, and the text `1` of each
 *   part `.12`;
 * - `1.2` a part: `.1` the ID of its block, `.2` more text of a text block,
 *   and `.6.1` more text of the thinking.
 *
 * The class reads only these fields. It never reads the fields `1.1.2.42`
 * and `1.1.2.43`: they had a device of the person. An empty ID, model, name,
 * input, title, address, output of a command or text of a part counts as
 * absent: a fact with no ID is left out, a block with no name is not a tool
 * block, and a part of the thinking with no text is left out.
 *
 * An event with more than one message in `1.1.3` lists the messages of its
 * conversation (ticket T37). For such an event, the class gives a
 * `MessageList` with the conversation in `1.1.2`, and reads no other field.
 *
 * It gives the cause for an event that it cannot read: the data is not
 * base64 of a frame, the frame has a flag that the protocol does not name,
 * no compression gives the message of a compressed frame, the bytes are not
 * a protobuf message, or a field that the class reads has the wrong type or
 * more than one value. The class keeps the state of one stream: the pieces
 * of the response come in their order. It has no input or output.
 *
 * The parser of an event stream has the limit of the app for one event
 * (ticket ER28). When the lines of an event pass the limit, the class gives a
 * `TooLargeEvent` after the events before it, and reads no later piece of
 * the stream: it holds no part of the event. A frame of a response of the
 * type `application/connect+proto` with a length of more than 4 MiB gives
 * the same result (ticket T37).
 */
export class ClaudeAnswerStream {
  /** The media type of a response with the frames one after the other (ticket T37). */
  private static readonly framesType = "application/connect+proto";
  private static readonly unknownFlag: NotRead = { cause: "The frame has a flag that the Connect protocol does not name." };
  private static readonly streamEnd = new StreamEnd();
  private static readonly answerKind = 2n;
  private static readonly promptKind = 1n;
  /** `.8` of a tool block that is done. */
  private static readonly toolDone = 2n;
  /** `.10.1` of a thinking block. */
  private static readonly thinkingKind = 1n;
  /** `.10.1` of a text block (ticket T39). */
  private static readonly textKind = 2n;
  /** `.10.1` of a tool block with the output of a command in `.9` (ticket T39). */
  private static readonly commandKind = 3n;
  /** `.4` of a block that is complete. */
  private static readonly blockComplete = 1n;

  private readonly frames: FrameSource;

  /** `head` is the start of the response. With no head, the class reads an event stream. */
  constructor(
    private readonly compression: MessageCompression,
    head?: ResponseHead,
  ) {
    this.frames = head?.hasMediaType(ClaudeAnswerStream.framesType) === true ? new ConnectFrames() : new EventStreamFrames();
  }

  /**
   * Takes the next piece of the response body. Gives the result of each
   * event that the piece completes, in their order. When the lines of an
   * event pass the limit, the last result is the `TooLargeEvent`, and a later
   * piece gives no result (ticket ER28). A frame of more than 4 MiB of a
   * response of the type `application/connect+proto` gives the same result
   * (ticket T37).
   */
  push(piece: Uint8Array): (AnswerEvent | MessageList | StreamEnd | UnreadableEvent | TooLargeEvent)[] {
    return this.frames.push(piece).map((frame) => (frame instanceof Uint8Array ? this.event(frame) : frame));
  }

  /**
   * The fields of the message of the frame of the Connect protocol in these
   * bytes, after the removal of its compression. The `StreamEnd` for a frame
   * with the flag 2 or 3: the class does not read its bytes. The cause when
   * the bytes are not a frame, when the frame has a flag that the protocol
   * does not name, when no compression gives the message of a compressed
   * frame, or when the message is not a protobuf message. `place` names the
   * bytes at the start of a cause, for example "The body". The request of
   * the stream also has such a frame (see `ClaudeStreamRequest`).
   */
  static frameMessage(bytes: Uint8Array, place: string, compression: MessageCompression): ProtobufFields | StreamEnd | NotRead {
    const frame = ProtobufFrame.read(bytes);
    if (!(frame instanceof ProtobufFrame)) return { cause: `${place} is not a frame: ${frame.cause}.` };
    if (frame.unknownFlag) return ClaudeAnswerStream.unknownFlag;
    if (frame.endsStream) return ClaudeAnswerStream.streamEnd;
    let messageBytes = frame.message;
    if (frame.compressed) {
      const removed = compression.remove(frame.message);
      if ("cause" in removed) return { cause: `No compression gives the message of the frame: ${removed.cause}.` };
      messageBytes = removed.bytes;
    }
    const message = ProtobufMessage.read(messageBytes);
    return message instanceof ProtobufMessage ? ProtobufFields.of(message) : { cause: `The message of the frame is not a protobuf message: ${message.cause}.` };
  }

  /** The result of one event, from the bytes of its frame. */
  private event(bytes: Uint8Array): AnswerEvent | MessageList | StreamEnd | UnreadableEvent {
    const message = ClaudeAnswerStream.frameMessage(bytes, this.frames.place, this.compression);
    if (message instanceof StreamEnd) return message;
    if (!(message instanceof ProtobufFields)) return new UnreadableEvent(message.cause);
    const event = ClaudeAnswerStream.facts(message);
    return event instanceof UnreadField ? new UnreadableEvent(event.cause) : event;
  }

  /**
   * The facts of the message of an event, or the cause when a field that the
   * class reads has the wrong type. An event with more than one message in
   * `1.1.3` is a list: the class reads only its conversation (ticket T37).
   */
  private static facts(event: ProtobufFields): AnswerEvent | MessageList | UnreadField {
    const conversation = ClaudeAnswerStream.conversation(event);
    if (conversation instanceof UnreadField) return conversation;
    const messages = event.messages(1, 1, 3);
    if (messages instanceof UnreadField) return messages;
    if (messages.length > 1) return new MessageList(conversation);
    const message = ClaudeAnswerStream.message(event);
    if (message instanceof UnreadField) return message;
    const groups = ClaudeAnswerStream.groups(event);
    if (groups instanceof UnreadField) return groups;
    const blocks = ClaudeAnswerStream.blocks(event);
    if (blocks instanceof UnreadField) return blocks;
    const part = ClaudeAnswerStream.part(event);
    if (part instanceof UnreadField) return part;
    return new AnswerEvent(conversation, message, groups, blocks, part);
  }

  /** The conversation in `1.1.2`, with its model in `.6.2`. */
  private static conversation(event: ProtobufFields): ConversationFact | undefined | UnreadField {
    const id = event.text(1, 1, 2, 1);
    if (id instanceof UnreadField) return id;
    const model = event.text(1, 1, 2, 6, 2);
    if (model instanceof UnreadField) return model;
    if (id === undefined || id === "") return undefined;
    return model === undefined || model === "" ? { id } : { id, model };
  }

  /** The message in `1.1.3`, with its kind in `.3` and the end of the answer in `.7`. */
  private static message(event: ProtobufFields): MessageFact | undefined | UnreadField {
    const id = event.text(1, 1, 3, 1);
    if (id instanceof UnreadField) return id;
    const kind = event.number(1, 1, 3, 3);
    if (kind instanceof UnreadField) return kind;
    const end = event.number(1, 1, 3, 7);
    if (end instanceof UnreadField) return end;
    if (id === undefined || id === "") return undefined;
    return { id, kind: ClaudeAnswerStream.kindOf(kind), end: end === 1n };
  }

  private static kindOf(kind: bigint | undefined): MessageFact["kind"] {
    if (kind === ClaudeAnswerStream.promptKind) return "prompt";
    return kind === ClaudeAnswerStream.answerKind ? "answer" : undefined;
  }

  /** Each group in `1.1.4` with its ID in `.1` and the ID of its message in `.2`. */
  private static groups(event: ProtobufFields): GroupFact[] | UnreadField {
    const values = event.messages(1, 1, 4);
    if (values instanceof UnreadField) return values;
    const groups: GroupFact[] = [];
    for (const value of values) {
      const id = value.text(1);
      if (id instanceof UnreadField) return id;
      const messageId = value.text(2);
      if (messageId instanceof UnreadField) return messageId;
      if (id !== undefined && id !== "" && messageId !== undefined && messageId !== "") groups.push({ id, messageId });
    }
    return groups;
  }

  /**
   * Each block in `1.1.5` with its ID in `.1`, the ID of its group in `.2`,
   * and its kind in `.10.1`: a text block with its text in `.9`, the tool of
   * a tool block (see `tool()`), and the thinking of a thinking block (see
   * `thinking()`). Only a text block gives the text in `.9` as its text
   * (ticket T39). The class reads `.9` and `.10.1` of each block.
   */
  private static blocks(event: ProtobufFields): BlockFact[] | UnreadField {
    const values = event.messages(1, 1, 5);
    if (values instanceof UnreadField) return values;
    const blocks: BlockFact[] = [];
    for (const value of values) {
      const id = value.text(1);
      if (id instanceof UnreadField) return id;
      const groupId = value.text(2);
      if (groupId instanceof UnreadField) return groupId;
      const text = value.text(9);
      if (text instanceof UnreadField) return text;
      const kind = value.number(10, 1);
      if (kind instanceof UnreadField) return kind;
      const commandOutput = kind === ClaudeAnswerStream.commandKind && text !== undefined && text !== "" ? { text } : undefined;
      const tool = ClaudeAnswerStream.tool(value, commandOutput);
      if (tool instanceof UnreadField) return tool;
      const thinking = kind === ClaudeAnswerStream.thinkingKind ? ClaudeAnswerStream.thinking(value) : undefined;
      if (thinking instanceof UnreadField) return thinking;
      if (id === undefined || id === "" || groupId === undefined || groupId === "") continue;
      const textBlock = kind === ClaudeAnswerStream.textKind;
      blocks.push({
        id,
        groupId,
        textBlock,
        ...(textBlock && text !== undefined ? { text } : {}),
        ...(tool === undefined ? {} : { tool }),
        ...(thinking === undefined ? {} : { thinking }),
      });
    }
    return blocks;
  }

  /**
   * The tool of a block with the name of a tool in `.40` (ticket T20): the
   * input in `.16`, true when `.8` is 2, and the output. The output is the
   * output in `.13`. A block with no `.13` has the output of a command
   * `commandOutput` (ticket T39): the text in `.9` of a block with 3 in
   * `.10.1`, when it is not empty. The class reads the other fields only for
   * a block with a name.
   */
  private static tool(block: ProtobufFields, commandOutput: ToolOutputFact | undefined): ToolFact | undefined | UnreadField {
    const name = block.text(40);
    if (name instanceof UnreadField) return name;
    if (name === undefined || name === "") return undefined;
    const input = block.text(16);
    if (input instanceof UnreadField) return input;
    const state = block.number(8);
    if (state instanceof UnreadField) return state;
    const output = ClaudeAnswerStream.output(block) ?? commandOutput;
    if (output instanceof UnreadField) return output;
    return {
      name,
      ...(input === undefined || input === "" ? {} : { input }),
      done: state === ClaudeAnswerStream.toolDone,
      ...(output === undefined ? {} : { output }),
    };
  }

  /**
   * The output of a tool block in `.13`. An output with a list of pages in
   * `.13.4` gives each page `.13.4.1`, with its title in `1` and its address
   * in `3`. Each other form of output gives an output with no pages: the
   * class does not read it (the owner's decision 2 after T30).
   */
  private static output(block: ProtobufFields): ToolOutputFact | undefined | UnreadField {
    const output = block.oneMessage(13);
    if (output === undefined || output instanceof UnreadField) return output;
    const list = output.oneMessage(4);
    if (list === undefined) return {};
    if (list instanceof UnreadField) return list;
    const values = list.messages(1);
    if (values instanceof UnreadField) return values;
    const pages: PageFact[] = [];
    for (const value of values) {
      const title = value.text(1);
      if (title instanceof UnreadField) return title;
      const address = value.text(3);
      if (address instanceof UnreadField) return address;
      pages.push({ ...(title === undefined || title === "" ? {} : { title }), ...(address === undefined || address === "" ? {} : { address }) });
    }
    return { pages };
  }

  /**
   * The thinking of a block with 1 in `.10.1` (ticket T21): true when `.4`
   * is 1, and the text `1` of each part in `.12`. The class reads `.4` and
   * `.12` only for a thinking block.
   */
  private static thinking(block: ProtobufFields): ThinkingFact | UnreadField {
    const state = block.number(4);
    if (state instanceof UnreadField) return state;
    const values = block.messages(12);
    if (values instanceof UnreadField) return values;
    const parts: string[] = [];
    for (const value of values) {
      const part = value.text(1);
      if (part instanceof UnreadField) return part;
      if (part !== undefined && part !== "") parts.push(part);
    }
    const complete = state === ClaudeAnswerStream.blockComplete;
    return block.has(12) ? { complete, parts } : { complete };
  }

  /** The part in `1.2`, with the ID of its block in `.1`, more text of a text block in `.2`, and more text of the thinking in `.6.1`. */
  private static part(event: ProtobufFields): PartFact | undefined | UnreadField {
    const blockId = event.text(1, 2, 1);
    if (blockId instanceof UnreadField) return blockId;
    const text = event.text(1, 2, 2);
    if (text instanceof UnreadField) return text;
    const thinking = event.text(1, 2, 6, 1);
    if (thinking instanceof UnreadField) return thinking;
    const hasText = text !== undefined && text !== "";
    const hasThinking = thinking !== undefined && thinking !== "";
    if (blockId === undefined || blockId === "" || (!hasText && !hasThinking)) return undefined;
    return { blockId, ...(hasText ? { text } : {}), ...(hasThinking ? { thinking } : {}) };
  }
}
