import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { ProtobufFrame, ProtobufMessage } from "../../../src/lucidio-app/capture/protobuf-message.ts";
import { EventLimitPieces } from "../event-limit-pieces.ts";
import { ClaudeStreamEvents, type SearchPage, type StreamCommand, type StreamConversation, type StreamPrompt } from "./claude-stream-events.ts";

/** A conversation of the test Claude. */
interface SiteConversation extends StreamConversation {
  /** The model of the conversation. A prompt or a change of the model changes it. */
  model: string;
  /** True for a conversation that the site has before the page opens: the page opens it from the list. */
  readonly stored: boolean;
  /** True when the conversation has messages: a conversation that the site has before the page opens, or after a prompt (ticket T37). */
  hasMessages: boolean;
  /** The open stream of the conversation, or undefined. */
  stream: ServerResponse | undefined;
}

/** The last prompt of the page: its conversation, the prompt, and the text of its answer after `startAnswer()`. */
interface LastPrompt {
  readonly conversation: SiteConversation;
  readonly prompt: StreamPrompt;
  text?: string;
}

/** A conversation that the site has before the page opens: its ID and its title, for the list of the page. */
export interface StoredConversation {
  readonly id: string;
  readonly title: string;
}

/**
 * The fields of a protobuf message that the test site reads, by the path of
 * their numbers. A field that is absent, or that has another form, gives
 * undefined. The site reads the bodies of its page only, so it checks less
 * than the reader of the app.
 */
class SiteFields {
  private constructor(private readonly message: ProtobufMessage) {}

  /** The fields of the message of these bytes, or undefined when the bytes are not a message. */
  static of(bytes: Uint8Array): SiteFields | undefined {
    const message = ProtobufMessage.read(bytes);
    return message instanceof ProtobufMessage ? new SiteFields(message) : undefined;
  }

  /** True when the message has the field with this number. */
  has(number: number): boolean {
    return this.message.field(number).length > 0;
  }

  /** The text at the path. */
  text(...path: readonly number[]): string | undefined {
    const field = this.last(path);
    return field?.wireType === "length" ? ProtobufMessage.text(field.bytes) : undefined;
  }

  /** The varint at the path, as a number. */
  number(...path: readonly number[]): number | undefined {
    const field = this.last(path);
    return field?.wireType === "varint" ? Number(field.varint) : undefined;
  }

  /** The first value of the last field of the path. */
  private last(path: readonly number[]): ReturnType<ProtobufMessage["field"]>[number] | undefined {
    const [number, ...rest] = path;
    if (number === undefined) return undefined;
    const [field] = this.message.field(number);
    if (rest.length === 0 || field?.wireType !== "length") return rest.length === 0 ? field : undefined;
    return SiteFields.of(field.bytes)?.last(rest);
  }
}

/**
 * The conversations of the test Claude, and the answer stream of each
 * (plan of more AI products, ticket T15). The page opens the stream of a
 * conversation with `POST …/ConversationService/StreamTimeline`, and its
 * body is a frame with the conversation ID in field 1, as
 * stream-open.request.frame.json. A request with a position in `2.1`, as
 * stream-resume.request.frame.json, opens the stream again. The site
 * answers in the form of the fixtures (see `ClaudeStreamEvents`):
 *
 * - For a request with no position, for a conversation that has messages
 *   (ticket T37): one compressed event that lists the messages, two
 *   heartbeats, and the frame with the flag 2, and then the end of the
 *   stream. Only the list names the model of the conversation. The response
 *   is an event stream, as list-first.response.events.json, when the request
 *   has field 15, as at an open from the list. With no field 15, as at a
 *   load of the page, the response has the type `application/connect+proto`,
 *   as reload-list.response.frames.json. A conversation has messages when
 *   the site has it before the page opens, or after a prompt in it.
 * - For a request with a position: an event stream with two heartbeats, and
 *   no model. The stream stays open.
 * - For a new conversation with no messages: an event stream with the
 *   conversation, with the model that the page selected last in the `PATCH`
 *   of the model. The stream stays open.
 *
 * At each prompt of the page, the site writes the events of the prompt to
 * the open stream of its conversation. `answer()` writes the answer. The
 * answer can also come in two steps (ticket T17): `startAnswer()` writes its
 * start with a first part, and `endAnswer()` writes a last part and its end.
 * `sendTooLargeEvent()` writes an event over the limit of the app for one
 * event (ticket ER28).
 * At a stop of the page, the action of field 3, the site writes the events
 * after a stop to the open stream of the conversation of the stop. A
 * conversation has one open stream at most: a new stream of the conversation
 * takes its place. The site counts the events that it writes to each stream.
 * After `changeForm()`, each prompt also writes a compressed frame whose bytes
 * no compression knows, and then a complete answer (ticket T19). After
 * `searchWeb()`, the next answer of `answer()` has a web search before its
 * text (ticket T20). After `showThinking()`, the next answer of `answer()`
 * has the thinking before its text and before a web search (ticket T21).
 * After `runCommand()`, the next answer of `answer()` runs a command before
 * its text, after a web search (ticket T39).
 */
export class ClaudeConversationStreams {
  /** The media type of a response with the frames of the Connect protocol, one after the other (ticket T37). */
  private static readonly framesType = "application/connect+proto";
  /** The text of the answer that comes after the frame of `changeForm()`. */
  private static readonly changedFormAnswer = "This answer comes after a frame that the app cannot read.";

  private readonly conversations = new Map<string, SiteConversation>();
  /** The model of the last `PATCH` of the model. It is the model of a new conversation. */
  private selectedModel: string;
  /** The last prompt, or undefined before the first prompt. */
  private lastPrompt: LastPrompt | undefined;
  /** The count of the events that the site wrote to each stream. */
  private readonly written = new WeakMap<ServerResponse, number>();
  /** True when Claude changed the form of its answer stream: see `changeForm()`. */
  private changedForm = false;
  /** The web search of the next answer, with the pages that it finds, or undefined when the next answer has no web search (ticket T20). */
  private search: { readonly query: string; readonly pages: SearchPage[] } | undefined;
  /** The parts of the thinking of the next answer, or undefined when the next answer has no thinking (tickets T21 and T36). */
  private thinking: readonly string[] | undefined;
  /** The command of the next answer, with its output, or undefined when the next answer runs no command (ticket T39). */
  private command: StreamCommand | undefined;

  constructor(
    /** The model of a new conversation before the first `PATCH` of the model. */
    defaultModel: string,
  ) {
    this.selectedModel = defaultModel;
  }

  /** The ID of the conversation with the title `title` that the site has before the page opens. Throws when it has none. */
  idOf(title: string): string {
    const stored = this.stored.find((conversation) => conversation.title === title);
    if (stored === undefined) throw new Error(`The test Claude has no conversation with the title ${title}.`);
    return stored.id;
  }

  /** The conversations that the site has before the page opens, in their order. */
  get stored(): StoredConversation[] {
    return [...this.conversations.values()].filter(({ stored }) => stored).map(({ id, title = "" }) => ({ id, title }));
  }

  /** Adds a conversation with the model `model` to the list of the site. Gives its title. */
  add(model: string): string {
    const id = randomUUID();
    const title = `Stored conversation ${this.stored.length + 1}`;
    this.conversations.set(id, { id, model, title, stored: true, hasMessages: true, stream: undefined });
    return title;
  }

  /**
   * Claude changed the form of its answer stream (ticket T19). From now on,
   * after the events of each prompt, the site writes a compressed frame
   * whose bytes no compression knows (see
   * `ClaudeStreamEvents.unknownCompression()`), and then the events of a
   * complete answer of the prompt. The frame ends the open answer, so the
   * events of the answer must give no response line. The page reads the
   * stream as usual.
   */
  changeForm(): void {
    this.changedForm = true;
  }

  /**
   * The next answer of `answer()` has a web search for `query` before its
   * text (ticket T20). The search finds the pages of `findPage()`.
   */
  searchWeb(query: string): void {
    this.search = { query, pages: [] };
  }

  /** The next answer of `answer()` shows the thinking in the parts `parts` before its text (tickets T21 and T36). */
  showThinking(parts: readonly string[]): void {
    this.thinking = parts;
  }

  /** The web search of the next answer finds the page `title` at `address`. Throws when the next answer has no web search. */
  findPage(title: string, address: string): void {
    if (this.search === undefined) throw new Error("The next answer of the test Claude has no web search.");
    this.search.pages.push({ title, address });
  }

  /** The next answer of `answer()` runs the command `input` before its text (ticket T39), with an empty output until `giveOutput()`. */
  runCommand(input: string): void {
    this.command = { input, output: "" };
  }

  /** The command of the next answer gives the output `output`. Throws when the next answer runs no command. */
  giveOutput(output: string): void {
    if (this.command === undefined) throw new Error("The next answer of the test Claude runs no command.");
    this.command = { ...this.command, output };
  }

  /** The page selected `model` in the `PATCH` of the model. It is the model of each next new conversation. */
  selectModel(model: string | undefined): void {
    if (model !== undefined) this.selectedModel = model;
  }

  /**
   * Answers the request of a stream, with the bytes of its body. A body with
   * no conversation ID gets the status 400.
   */
  open(body: Uint8Array, response: ServerResponse): void {
    const frame = ProtobufFrame.read(body);
    const fields = frame instanceof ProtobufFrame ? SiteFields.of(frame.message) : undefined;
    const id = fields?.text(1);
    if (fields === undefined || id === undefined) {
      response.writeHead(400).end();
      return;
    }
    const conversation = this.conversation(id);
    if (!fields.has(2) && conversation.hasMessages) {
      const frames = !fields.has(15);
      response.writeHead(200, { "content-type": frames ? ClaudeConversationStreams.framesType : "text/event-stream", "cache-control": "no-cache" });
      this.write(response, frames ? ClaudeStreamEvents.reloadList(conversation) : ClaudeStreamEvents.listed(conversation));
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    response.flushHeaders();
    if (fields.has(2)) this.write(response, ClaudeStreamEvents.resumed());
    else this.write(response, ClaudeStreamEvents.newConversation(conversation));
    conversation.stream = response;
    response.on("close", () => {
      if (conversation.stream === response) conversation.stream = undefined;
    });
  }

  /**
   * Takes the body of an action of `PerformAction`. A prompt (field 2) with
   * its model in `2.7.2` and a change of the model (field 27) change the
   * model of the conversation in `1.2`. A prompt writes its events to the
   * open stream of its conversation, when it has one, and then the frame and
   * the answer of `changeForm()` when Claude changed the form of its stream.
   * A stop (field 3)
   * writes the events after a stop, with the ID of the page in `1.1.1` and
   * the counter in `1.1.2` of the stop, to that stream (ticket T17).
   */
  action(body: Uint8Array): void {
    const fields = SiteFields.of(body);
    const id = fields?.text(1, 2);
    if (fields === undefined || id === undefined) return;
    const conversation = this.conversation(id);
    if (fields.has(27)) conversation.model = fields.text(27, 1, 2) ?? conversation.model;
    if (fields.has(3) && conversation.stream !== undefined) this.write(conversation.stream, ClaudeStreamEvents.stop(fields.text(1, 1, 1) ?? "", fields.number(1, 1, 2) ?? 0));
    if (!fields.has(2)) return;
    conversation.hasMessages = true;
    conversation.model = fields.text(2, 7, 2) ?? conversation.model;
    const prompt: StreamPrompt = {
      promptId: fields.text(2, 1) ?? "",
      answerId: fields.text(2, 2) ?? "",
      text: fields.text(2, 3) ?? "",
      pageId: fields.text(1, 1, 1) ?? "",
      counter: fields.number(1, 1, 2) ?? 0,
    };
    this.lastPrompt = { conversation, prompt };
    const changed = this.changedForm
      ? [...ClaudeStreamEvents.unknownCompression(), ...ClaudeStreamEvents.answer(conversation, prompt, ClaudeConversationStreams.changedFormAnswer)]
      : [];
    if (conversation.stream !== undefined) this.write(conversation.stream, [...ClaudeStreamEvents.prompt(conversation, prompt), ...changed]);
  }

  /**
   * Writes the answer `text` of the last prompt to the open stream of its
   * conversation, with the thinking of `showThinking()`, the web search of
   * `searchWeb()` and the command of `runCommand()` before its text when
   * there are (tickets T21, T20 and T39).
   * Resolves when the site has written the
   * events, with the count of the events that the site wrote to that
   * stream. Rejects when no prompt came, or when its conversation has no
   * open stream.
   */
  async answer(text: string): Promise<number> {
    const { last, stream } = this.answering();
    const { search, thinking, command } = this;
    this.search = undefined;
    this.thinking = undefined;
    this.command = undefined;
    await this.writeAll(stream, ClaudeStreamEvents.answer(last.conversation, last.prompt, text, { thinking, search, command }));
    return this.written.get(stream) ?? 0;
  }

  /**
   * Writes the start of the answer of the last prompt, with the first part
   * `part` of its text, to the open stream of its conversation (ticket T17).
   * Resolves when the site has written the events, with the count of the
   * events that the site wrote to that stream. Rejects as `answer()` does.
   */
  async startAnswer(part: string): Promise<number> {
    const { last, stream } = this.answering();
    last.text = part;
    await this.writeAll(stream, ClaudeStreamEvents.answerStart(last.conversation, last.prompt, part));
    return this.written.get(stream) ?? 0;
  }

  /**
   * Writes the last part `part` of the answer that `startAnswer()` started,
   * and the end of the answer with all its text, to the open stream of its
   * conversation (ticket T17). Resolves when the site has written the
   * events. Rejects as `answer()` does, and when no answer started.
   */
  async endAnswer(part: string): Promise<void> {
    const { last, stream } = this.answering();
    const { conversation, prompt, text } = last;
    if (text === undefined) throw new Error("The test Claude did not start the answer of the last prompt.");
    await this.writeAll(stream, [...ClaudeStreamEvents.answerPart(conversation, prompt, part), ...ClaudeStreamEvents.answerEnd(conversation, prompt, text + part)]);
  }

  /**
   * Writes an event whose lines have one character more than the limit of
   * the app for one event (ticket ER28) to the open stream of the
   * conversation of the last prompt. The event is one comment line, so the
   * page only counts it. Resolves as `startAnswer()` does. Rejects as
   * `answer()` does.
   */
  async sendTooLargeEvent(): Promise<number> {
    const { stream } = this.answering();
    await this.writeAll(stream, [EventLimitPieces.tooLargeEvent()]);
    return this.written.get(stream) ?? 0;
  }

  /**
   * The last prompt, with the open stream of its conversation. Throws when
   * no prompt came, or when its conversation has no open stream.
   */
  private answering(): { readonly last: LastPrompt; readonly stream: ServerResponse } {
    const last = this.lastPrompt;
    if (last === undefined) throw new Error("The page of the test Claude sent no prompt.");
    const { stream } = last.conversation;
    if (stream === undefined) throw new Error("The conversation of the last prompt has no open stream.");
    return { last, stream };
  }

  /** Writes the events to the stream. Resolves when the site has written them. */
  private async writeAll(stream: ServerResponse, events: readonly string[]): Promise<void> {
    this.write(stream, events);
    await new Promise<void>((resolve) => stream.write("", () => resolve()));
  }

  /** The conversation with this ID. The site adds a new conversation with no messages for an ID that it does not know. */
  private conversation(id: string): SiteConversation {
    const conversation = this.conversations.get(id) ?? { id, model: this.selectedModel, stored: false, hasMessages: false, stream: undefined };
    this.conversations.set(id, conversation);
    return conversation;
  }

  /** Writes the events, or the frames of a response of the type `application/connect+proto`, to the stream, if the page did not close it, and counts them. */
  private write(stream: ServerResponse, events: readonly (string | Uint8Array)[]): void {
    if (stream.writableEnded || stream.destroyed) return;
    for (const event of events) stream.write(event);
    this.written.set(stream, (this.written.get(stream) ?? 0) + events.length);
  }
}
