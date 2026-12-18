import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { ChatGptStreamEvents } from "../chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers, type SubagentMarkerKind } from "../chatgpt/chatgpt-subagent-markers.ts";
import { EventLimitPieces } from "../event-limit-pieces.ts";
import { Poll } from "../poll.ts";
import type { ChatForm } from "./chat-form.ts";
import { TurnTopic, type ChatSocket, type SocketMessage } from "./chat-socket.ts";
import { RequestBody } from "./request-body.ts";
import type { StartedSubagent, SubagentBackend } from "./subagent-backend.ts";

/** A prompt that the AI product received, and that waits for its answer. */
interface WaitingPrompt {
  readonly response: ServerResponse;
  readonly conversationId: string;
  /** The message of the prompt, as the request gives it. */
  readonly inputMessage: unknown;
  /** The start of the answer stream, which the backend sent when the prompt came. */
  readonly started: string;
}

export interface AnswerOptions {
  /**
   * When given, the answer stops after its first text until this promise
   * resolves. If the employee stops the answer before, the backend does not
   * send the rest.
   */
  readonly rest?: Promise<void>;
  /**
   * When given, the AI product calls this tool, gets its output, and thinks,
   * before the first text of the answer.
   */
  readonly tool?: ToolUse;
  /** When given, the AI product shows this scratch pad before the first text of the answer. */
  readonly scratchPad?: ScratchPad;
}

/** A tool that the AI product calls, and the output that the tool gives. */
export interface ToolUse {
  /** The name of the tool, for example "web.run". */
  readonly tool: string;
  readonly output: string;
}

/** What the page shows while the AI product works on an answer. */
export interface ScratchPad {
  /** The note before the work, for example "I'll use the writing skill to draft the story." */
  readonly note: string;
  /** The final summary of the one thought of the work. */
  readonly thought: string;
  /** When given, the summary of a thought after `thought`, which a later patch hides. The page does not show it. */
  readonly hiddenThought?: string;
  /** How long the work took, for example "Worked for 27s". */
  readonly recap: string;
}

/** A message of an answer stream, and the events that change it after the event that adds it. */
interface MessageWithChanges {
  readonly message: Readonly<Record<string, unknown>>;
  readonly changes?: readonly object[];
}

/**
 * How the backend sends each answer: in the conversation stream, or on a
 * topic of the WebSocket after a hand-off in the conversation stream.
 */
export type AnswerDelivery = "conversation-stream" | "handoff";

/**
 * How the backend fails each next prompt: it refuses the prompt with an HTTP
 * status, or it drops the connection before the response. A break after the
 * start of the answer stream makes the answer wait for a resume: see
 * `ChatBackend.breakAnswer()`.
 */
type PromptFailure = { readonly status: number } | "drop-connection";

/** The text of an answer in three pieces: see `ChatBackend.answerEvents()`. */
type AnswerText = readonly [string, string, string];

/** The events of an answer stream. The first part ends with the first text of the answer. */
interface AnswerEvents {
  readonly first: readonly string[];
  readonly rest: readonly string[];
  /** The events of the rest of the answer with another text after the first part, in the form of `rest`. */
  readonly restWith: (text: string) => readonly string[];
}

/**
 * A break of the conversation stream of an answer (ticket T34). With `rest`,
 * the backend sends the rest of the answer at the resume address. Without
 * it, each try of the resume fails.
 */
interface StreamBreak {
  readonly rest: string | undefined;
}

/**
 * How the answer that the backend sends now in the conversation stream goes
 * on after its first part: with the rest, with the stop of the employee, or
 * with a break of the stream.
 */
type AnswerEnd = "rest" | "stopped" | StreamBreak;

/**
 * The backend of the test AI product. It sends ChatGPT's requests and
 * responses, in the form of the fixtures in test/fixtures/chatgpt/:
 *
 * - `GET /backend-api/me` gives the account email. Without a sign-in, the
 *   email is empty.
 * - `POST /backend-api/f/conversation` starts the answer stream at once, as
 *   `text/event-stream`, as ChatGPT does. Its resume token names the
 *   conversation, so a new conversation gets its ID before the answer. Then
 *   the backend waits until the test gives the answer, and streams it. After
 *   `[DONE]`, it keeps the connection open, as ChatGPT does, and the page
 *   aborts the request.
 * - After `sendAnswers("handoff")`, the conversation stream has a hand-off.
 *   Then the answer comes on a topic of the WebSocket, as ChatGPT did on
 *   2 December 2026.
 * - An answer can start with a tool use, as in
 *   conversation-web-search.response.sse: a tool call, the tool response
 *   and a thought. Its text can have citation markers: see `citation()`.
 * - An answer can start with a scratch pad, as in
 *   conversation-handoff-stopped.frames.json: a note, a thought and a recap.
 *   It can also have a thought that a later patch hides.
 * - An answer can start subagents, as in conversation-subagent.response.sse:
 *   the start markers, and then the end markers. The subagent backend gives
 *   the work of each subagent: see `SubagentBackend`.
 * - `POST /backend-api/stop_conversation` names a conversation. The backend
 *   sends no more text of the answer of that conversation. After a
 *   hand-off, it sends the last item of a stopped answer, as in
 *   conversation-handoff-stopped.frames.json.
 * - `sendTooLargeEvent()` writes an event over the limit of the app for one
 *   event to the conversation stream of each answer that the backend sends
 *   now (ticket ER28).
 * - `breakAnswer()` breaks the conversation stream of the answer that the
 *   backend sends now, after its first part (ticket T34). Then
 *   `POST /backend-api/f/conversation/resume` gives the rest of the answer,
 *   as in conversation-resume.response.sse: the body names the conversation
 *   and the count of the events that the page got (`offset`), and the
 *   response has the events of the answer stream from that count. After
 *   `[DONE]`, the backend keeps the connection open, and the page aborts the
 *   request. The backend can also drop the connection of each try of the
 *   resume. A resume of another conversation gets the status 404.
 * - After `refusePrompts()` or `dropPrompts()`, the backend fails each next
 *   prompt. No sample shows the body of an HTTP error of ChatGPT, so the
 *   backend sends a short JSON body. The capture never reads it.
 * - The AI product can change the form of its chat: see `ChatForm`. Then the
 *   backend takes the conversation request at the address of the form, and
 *   sends the answer message on the channel of the form. It reads only the
 *   `conversation_id` and `messages[0]` of the request, so it answers each
 *   form of the request.
 */
export class ChatBackend {
  static readonly accountPath = "/backend-api/me";
  static readonly conversationPath = "/backend-api/f/conversation";
  static readonly stopPath = "/backend-api/stop_conversation";
  /** The address at which the page asks for the rest of an answer whose stream broke (ticket T34). */
  static readonly resumePath = "/backend-api/f/conversation/resume";
  /** The JSON body of the response to a stop request. */
  static readonly stopResponse = { status: "ok", last_message_id: null };
  /** The resume token in each answer stream. It is fake. ChatGPT sends a real token here. */
  static readonly resumeToken = "FAKE.RESUME.TOKEN";
  /** The pause between two events of an answer stream, so that the answer comes in pieces. */
  private static readonly eventPause = 5;
  private static readonly doneEvent = "data: [DONE]\n\n";

  private readonly waiting: WaitingPrompt[] = [];
  private readonly firstAccountRequest = Promise.withResolvers<void>();
  private readonly firstStopRequest = Promise.withResolvers<void>();
  /** The stop of the answer that the backend sends now, for each conversation. A stop request resolves it. */
  private readonly stops = new Map<string, PromiseWithResolvers<void>>();
  /** The conversation stream of the answer that the backend sends now, for each conversation. */
  private readonly answerStreams = new Map<string, ServerResponse>();
  /** The break of the answer that the backend sends now in the conversation stream, for each conversation. `breakAnswer()` resolves it. */
  private readonly breaks = new Map<string, PromiseWithResolvers<StreamBreak>>();
  /**
   * For each conversation whose answer stream broke: the events of the whole
   * answer stream, from its start, for the resume. "fail" when each try of
   * the resume fails.
   */
  private readonly resumes = new Map<string, readonly string[] | "fail">();
  private delivery: AnswerDelivery = "conversation-stream";
  /** How the backend fails each next prompt. Undefined when it answers the prompts. */
  private failure: PromptFailure | undefined;

  constructor(
    /** The email of the account, when the employee is signed in. */
    private readonly account: string,
    /** The WebSocket that carries the answers after a hand-off. */
    private readonly socket: ChatSocket,
    /** The subagents that the next answer starts. */
    private readonly subagents: SubagentBackend,
    /** The form of the chat: the address of the conversation request, and the channel of the answer message. */
    private readonly form: ChatForm,
  ) {}

  /** Handles a request to a backend path. Returns false for another path. */
  handle(request: IncomingMessage, response: ServerResponse, path: string, signedIn: boolean): boolean {
    if (request.method === "GET" && path === ChatBackend.accountPath) {
      this.firstAccountRequest.resolve();
      this.sendAccount(response, signedIn);
      return true;
    }
    if (request.method === "POST" && path === this.form.conversationPath) {
      this.receivePrompt(request, response).catch(() => response.destroy());
      return true;
    }
    if (request.method === "POST" && path === ChatBackend.stopPath) {
      this.receiveStop(request, response).catch(() => response.destroy());
      return true;
    }
    if (request.method === "POST" && path === ChatBackend.resumePath) {
      this.receiveResume(request, response).catch(() => response.destroy());
      return true;
    }
    return false;
  }

  /** Resolves when the backend has the first account request. */
  accountRequested(): Promise<void> {
    return this.firstAccountRequest.promise;
  }

  /** Resolves when the backend has answered the first stop request. */
  stopRequested(): Promise<void> {
    return this.firstStopRequest.promise;
  }

  /** Sets how the backend sends the next answers. The default is in the conversation stream. */
  sendAnswers(delivery: AnswerDelivery): void {
    this.delivery = delivery;
  }

  /** Refuses each next prompt with this HTTP status, for example 401 when the sign-in has expired. */
  refusePrompts(status: number): void {
    this.failure = { status };
  }

  /**
   * Drops the connection of each next prompt before the response, so that the
   * answer stream does not start. The page then sends no resume.
   */
  dropPrompts(): void {
    this.failure = "drop-connection";
  }

  /**
   * Breaks the conversation stream of the answer that the backend sends now,
   * after its first part (ticket T34): the backend drops the connection. The
   * page then asks for the rest of the answer at the resume address. With
   * `rest`, the backend sends the rest of the answer there: the text after
   * the first part. Without it, the backend drops the connection of each try
   * of the resume. Throws when no answer runs in the conversation stream.
   */
  breakAnswer(rest?: string): void {
    const [broken] = this.breaks.values();
    if (broken === undefined) throw new Error("The test AI product sends no answer in the conversation stream now.");
    broken.resolve({ rest });
  }

  /**
   * A citation marker of ChatGPT, as the text of an answer has it: the
   * private-use characters U+E200, U+E202 and U+E201 around the kind `cite`
   * and the reference. The page of ChatGPT shows it as a link.
   */
  static citation(reference: string): string {
    return `\ue200cite\ue202${reference}\ue201`;
  }

  /**
   * Answers the next prompt with `text`, and waits for the prompt if it has
   * not come yet. Resolves with the conversation stream that the backend
   * sent.
   */
  answer(text: string, options: AnswerOptions = {}): Promise<string> {
    return this.sendAnswer(ChatBackend.thirds(text), options.rest ?? Promise.resolve(), options);
  }

  /**
   * Starts to answer the next prompt, and waits for the prompt if it has not
   * come yet. The backend sends the answer up to its first text,
   * `firstPart`, and then nothing more until the employee stops the answer,
   * or until the stream breaks (see `breakAnswer()`). Resolves with the
   * conversation stream that the backend sent, when the answer has ended.
   */
  startAnswer(firstPart: string): Promise<string> {
    // The rest does not come. Only the stop of the employee or a break of the stream ends this answer.
    return this.sendAnswer([firstPart, "", ""], new Promise(() => {}));
  }

  /**
   * Writes an event whose lines have one character more than the limit of
   * the app for one event (ticket ER28) to the conversation stream of each
   * answer that the backend sends now. The event is one comment line, so
   * the page ignores it. Resolves when the backend has written it. Rejects
   * when no answer runs.
   */
  async sendTooLargeEvent(): Promise<void> {
    const streams = [...this.answerStreams.values()];
    if (streams.length === 0) throw new Error("The test AI product sends no answer now.");
    const event = EventLimitPieces.tooLargeEvent();
    await Promise.all(streams.map((response) => new Promise<void>((resolve) => response.write(event, () => resolve()))));
  }

  /**
   * Sends the answer to the next prompt, with the tool use, the scratch pad
   * of `options` and the subagents of the answer first. After its first text,
   * it waits for `rest`, or for the stop of the employee.
   */
  private async sendAnswer(text: AnswerText, rest: Promise<void>, options: AnswerOptions = {}): Promise<string> {
    const prompt = await Poll.until("prompt that the AI product received", () => this.waiting.shift());
    const subagents = this.subagents.startInTurn(prompt.conversationId);
    const answer = this.answerEvents(prompt, text, options, subagents);
    const stop = Promise.withResolvers<void>();
    this.stops.set(prompt.conversationId, stop);
    this.answerStreams.set(prompt.conversationId, prompt.response);
    const end = Promise.race([stop.promise.then((): AnswerEnd => "stopped"), rest.then((): AnswerEnd => "rest")]);
    try {
      // ChatGPT keeps the connection open after [DONE]. The page aborts the request.
      if (this.delivery === "handoff") return prompt.started + (await this.handOff(prompt, answer, end.then((value) => value === "stopped")));
      return prompt.started + (await this.stream(prompt, answer, end));
    } finally {
      this.stops.delete(prompt.conversationId);
      this.answerStreams.delete(prompt.conversationId);
    }
  }

  /**
   * Sends the answer in the conversation stream. After the first part, it
   * waits for `end`, or for a break of the stream (see `breakAnswer()`).
   * Resolves with the events that it sent after the start of the stream.
   */
  private async stream(prompt: WaitingPrompt, answer: AnswerEvents, end: Promise<AnswerEnd>): Promise<string> {
    const { conversationId } = prompt;
    const broken = Promise.withResolvers<StreamBreak>();
    this.breaks.set(conversationId, broken);
    try {
      const sent = await ChatBackend.send(prompt.response, answer.first);
      const after = await Promise.race([end, broken.promise]);
      if (after === "rest") return sent + (await ChatBackend.send(prompt.response, answer.rest));
      // After a stop, the page has aborted the request.
      if (after === "stopped") return sent;
      const { rest } = after;
      const events = [...ChatBackend.streamStart(conversationId), ...answer.first, ...(rest === undefined ? [] : answer.restWith(rest))];
      this.resumes.set(conversationId, rest === undefined ? "fail" : events);
      prompt.response.destroy();
      return sent;
    } finally {
      this.breaks.delete(conversationId);
    }
  }

  /**
   * Sends the answer as ChatGPT did on 2 December 2026. The conversation
   * stream ends with a hand-off to a topic of the WebSocket. When the page
   * subscribes to the topic, the reply has the events before the first text
   * of the answer, in `catchups`. The other events come as messages of the
   * topic, and then the `done` message and a message of another topic. If
   * the employee stops the answer first, the last message of the topic
   * interrupts the answer, and no `done` message comes. Resolves with the
   * rest of the conversation stream, after the start, when the page
   * unsubscribes from the topic.
   */
  private async handOff(prompt: WaitingPrompt, answer: AnswerEvents, stopped: Promise<boolean>): Promise<string> {
    const conversation_id = prompt.conversationId;
    const topic = new TurnTopic(conversation_id);
    const handoff = ChatGptStreamEvents.data(topic.handoff());
    const sent = await ChatBackend.send(prompt.response, [handoff, ChatBackend.doneEvent]);
    const subscribe = await this.socket.waitForCommand("subscribe", topic.id);
    const send = (message: SocketMessage) => this.socket.send(subscribe.connection, [message]);
    // The topic has the events of the conversation stream from its start.
    send(topic.subscribeReply(subscribe.id, [...ChatBackend.streamStart(conversation_id), handoff, ...answer.first.slice(0, -1)]));
    await ChatBackend.sendItems(send, topic, answer.first.slice(-1));
    if (await stopped) {
      send(topic.streamItem(ChatBackend.interruptedEvent()));
    } else {
      await ChatBackend.sendItems(send, topic, answer.rest);
      send(topic.done());
      send({ type: "message", topic_id: "conversations", payload: { type: "conversation-turn-complete", payload: { conversation_id }, metadata: null } });
    }
    await this.socket.waitForCommand("unsubscribe", topic.id);
    return sent;
  }

  /** Sends each event as a stream item of the topic, with a pause after each one. */
  private static async sendItems(send: (message: SocketMessage) => void, topic: TurnTopic, events: readonly string[]): Promise<void> {
    for (const event of events) {
      send(topic.streamItem(event));
      await delay(ChatBackend.eventPause);
    }
  }

  private sendAccount(response: ServerResponse, signedIn: boolean): void {
    const account = signedIn
      ? { object: "user", id: "user-TEST00000000000000000001", name: "Test Employee", email: this.account }
      : { object: "", id: "ua-TEST0000000000000000000000000000", name: "", email: "" };
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ...account, picture: "", created: 1700000000, country: "US" }));
  }

  /**
   * Starts the answer stream of the prompt, and keeps the prompt until the
   * test gives the answer. When the backend fails the prompts, it refuses the
   * prompt, or drops the connection before the response.
   */
  private async receivePrompt(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const fields = await ChatBackend.readBody(request);
    const { failure } = this;
    if (failure === "drop-connection") {
      response.destroy();
      return;
    }
    if (failure !== undefined) {
      ChatBackend.sendError(response, failure.status, "The test AI product refused the request.");
      return;
    }
    const conversationId = typeof fields.conversation_id === "string" ? fields.conversation_id : randomUUID();
    const messages = Array.isArray(fields.messages) ? fields.messages : [];
    ChatBackend.startEventStream(response);
    const started = await ChatBackend.send(response, ChatBackend.streamStart(conversationId));
    this.waiting.push({ response, conversationId, inputMessage: messages[0] ?? null, started });
  }

  /**
   * Answers a resume (ticket T34). When the answer stream of the conversation
   * broke, the response has its events from the offset, as in
   * conversation-resume.response.sse, with no start of the stream again. When
   * each try of the resume fails, the backend drops the connection before the
   * response. Else the status is 404.
   */
  private async receiveResume(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { conversation_id, offset } = await ChatBackend.readBody(request);
    const events = typeof conversation_id === "string" ? this.resumes.get(conversation_id) : undefined;
    if (events === "fail") {
      response.destroy();
      return;
    }
    if (events === undefined || typeof offset !== "number" || !Number.isInteger(offset) || offset < 0 || offset > events.length) {
      ChatBackend.sendError(response, 404, "The test AI product has no answer to resume.");
      return;
    }
    ChatBackend.startEventStream(response);
    // As ChatGPT does: the connection stays open after [DONE]. The page aborts the request.
    await ChatBackend.send(response, events.slice(offset));
  }

  /** Sends an HTTP error with a short JSON body. */
  private static sendError(response: ServerResponse, status: number, detail: string): void {
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ detail }));
  }

  /** Sends the head of an event stream with the status 200. */
  private static startEventStream(response: ServerResponse): void {
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
  }

  /** Stops the answer of the conversation that the body names, if the backend sends it now, and answers the stop request. */
  private async receiveStop(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const fields = await ChatBackend.readBody(request);
    if (typeof fields.conversation_id === "string") this.stops.get(fields.conversation_id)?.resolve();
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(ChatBackend.stopResponse));
    this.firstStopRequest.resolve();
  }

  /** The fields of a JSON body. Rejects when the body is not JSON, or stops before its end. */
  static async readBody(request: IncomingMessage): Promise<Readonly<Record<string, unknown>>> {
    // The list of requests of the site can read the same body: see RequestBody.
    const body: unknown = JSON.parse((await RequestBody.of(request)).toString("utf8"));
    return ChatBackend.isObject(body) ? body : {};
  }

  /**
   * Writes the events one at a time, while the page is connected. It writes
   * each event in two pieces, with a pause after each piece. Resolves with
   * the text of the events that it wrote.
   */
  static async send(response: ServerResponse, events: readonly string[]): Promise<string> {
    let sent = "";
    for (const event of events) {
      for (const piece of ChatBackend.pieces(event)) {
        if (response.destroyed) return sent;
        response.write(piece);
        await delay(ChatBackend.eventPause);
      }
      sent += event;
    }
    return sent;
  }

  /**
   * The UTF-8 bytes of an event, in two pieces. When the event has a
   * character of more than one byte, the first piece ends inside the first
   * such character. Thus the reader of the stream gets a split character.
   * Else the first piece ends in the middle.
   */
  private static pieces(event: string): [Buffer, Buffer] {
    const bytes = Buffer.from(event, "utf8");
    // In UTF-8, the first byte of 0x80 or more is the first byte of a character of more than one byte.
    const wide = bytes.findIndex((byte) => byte >= 0x80);
    const end = wide === -1 ? Math.ceil(bytes.length / 2) : wide + 1;
    return [bytes.subarray(0, end), bytes.subarray(end)];
  }

  /** The events at the start of each conversation stream: the delta encoding and the resume token. */
  private static streamStart(conversation_id: string): string[] {
    return [
      'event: delta_encoding\ndata: "v1"\n\n',
      ChatGptStreamEvents.data({ type: "resume_conversation_token", kind: "topic", token: ChatBackend.resumeToken, conversation_id }),
    ];
  }

  /** The text in three pieces of about the same length. It splits by characters, not by UTF-16 units, so that no piece ends inside an emoji. */
  private static thirds(text: string): AnswerText {
    const characters = Array.from(text);
    const [first, second] = [Math.ceil(characters.length / 3), Math.ceil((2 * characters.length) / 3)];
    const piece = (start: number, end?: number) => characters.slice(start, end).join("");
    return [piece(0, first), piece(first, second), piece(second)];
  }

  /** The text in two pieces of about the same length, split by characters as in `thirds()`. */
  private static halves(text: string): readonly [string, string] {
    const characters = Array.from(text);
    const middle = Math.ceil(characters.length / 2);
    return [characters.slice(0, middle).join(""), characters.slice(middle).join("")];
  }

  /**
   * The events of a complete answer, after the start of the stream, in the
   * form of conversation-complete.response.sse. The first part ends with the
   * first text of the answer. The text comes in three pieces, as ChatGPT
   * sends a longer answer: in a patch list, in an append that names its
   * path, and in the short form `{"v": "text"}`, which repeats the path and
   * the op of the event before it. With a tool use, a scratch pad or
   * subagents, their messages come before the answer message. The answer
   * message is on the channel of the form of the chat.
   */
  private answerEvents(
    prompt: WaitingPrompt,
    [first, second, third]: AnswerText,
    { tool, scratchPad }: AnswerOptions,
    subagents: readonly StartedSubagent[],
  ): AnswerEvents {
    const conversation_id = prompt.conversationId;
    const answerId = randomUUID();
    const messages: MessageWithChanges[] = [
      { message: ChatBackend.message(randomUUID(), "system", null, "finished_successfully") },
      ...(tool === undefined ? [] : ChatBackend.toolMessages(tool)),
      ...(scratchPad === undefined ? [] : ChatBackend.scratchPadMessages(scratchPad)),
      ...ChatBackend.subagentMessages(subagents),
      { message: ChatBackend.message(answerId, "assistant", this.form.answerChannel, "in_progress") },
    ];
    // The first event that adds a message names the path and the op, and so does an event that adds a message after a change.
    // The other events that add a message repeat them.
    const adds: string[] = [];
    let named = true;
    for (const [c, { message, changes = [] }] of messages.entries()) {
      adds.push(ChatGptStreamEvents.delta({ ...(named ? { p: "", o: "add" } : {}), v: { message, conversation_id, error: null }, c }));
      adds.push(...changes.map((change) => ChatGptStreamEvents.delta(change)));
      named = changes.length > 0;
    }
    const append = (part: string) => ({ p: "/message/content/parts/0", o: "append", v: part });
    const marker = { type: "message_marker", conversation_id, message_id: answerId };
    const start = [
      ChatGptStreamEvents.data({ type: "input_message", input_message: prompt.inputMessage, conversation_id }),
      ...adds,
      ChatGptStreamEvents.data({ ...marker, marker: "final_channel_token", event: "first" }),
      ChatGptStreamEvents.delta({ o: "patch", v: [append(first)] }),
    ];
    const restOf = (secondPart: string, thirdPart: string) => [
      ChatGptStreamEvents.delta(append(secondPart)),
      ChatGptStreamEvents.delta({ v: thirdPart }),
      ChatGptStreamEvents.delta({
        p: "",
        o: "patch",
        v: [
          { p: "/message/status", o: "replace", v: "finished_successfully" },
          { p: "/message/end_turn", o: "replace", v: true },
        ],
      }),
      ChatGptStreamEvents.data({ ...marker, marker: "last_token", event: "last" }),
      ChatGptStreamEvents.data({ type: "message_stream_complete", conversation_id }),
      ChatBackend.doneEvent,
    ];
    return { first: start, rest: restOf(second, third), restWith: (text) => restOf(...ChatBackend.halves(text)) };
  }

  /** A message of an answer stream, with no text yet, in the form of the fixtures. */
  private static message(id: string, role: string, channel: string | null, status: string): Readonly<Record<string, unknown>> {
    return {
      id,
      author: { role, name: null, metadata: {} },
      content: { content_type: "text", parts: [""] },
      status,
      end_turn: null,
      weight: 1.0,
      metadata: {},
      recipient: "all",
      channel,
    };
  }

  /**
   * The messages of a tool use, in the form of
   * conversation-web-search.response.sse: the tool call, an assistant
   * message to the tool with no text; the tool response, a message of the
   * tool with its output; and a thought about the output.
   */
  private static toolMessages({ tool, output }: ToolUse): MessageWithChanges[] {
    const finished = (role: string) => ChatBackend.message(randomUUID(), role, null, "finished_successfully");
    const thought = { summary: "Reading the tool output", content: "The tool gave its output.", chunks: [], finished: true };
    return [
      { ...finished("assistant"), recipient: tool },
      { ...finished("tool"), author: { role: "tool", name: tool, metadata: {} }, content: { content_type: "text", parts: [output] } },
      { ...finished("assistant"), content: { content_type: "thoughts", thoughts: [thought] } },
    ].map((message) => ({ message }));
  }

  /**
   * The messages of a scratch pad, in the form of
   * conversation-handoff-stopped.frames.json. The note is an assistant
   * message on the commentary channel. Its text comes in three pieces, as the
   * text of an answer, and then its status changes to finished. The thought
   * first has a draft summary and is not finished. Then a patch gives it its
   * final summary and finishes it, and the status of its message changes to
   * finished. When the scratch pad has a hidden thought, it comes next, in a
   * finished thoughts message. Then a patch appends
   * `is_visually_hidden_from_conversation: true` to the metadata of its
   * message (ticket ER23). The recap comes last.
   */
  private static scratchPadMessages({ note, thought, hiddenThought, recap }: ScratchPad): MessageWithChanges[] {
    const [start, middle, end] = ChatBackend.thirds(note);
    const assistant = (channel: string | null, status: string, content: object) => ({
      ...ChatBackend.message(randomUUID(), "assistant", channel, status),
      content,
    });
    const finished = { p: "/message/status", o: "replace", v: "finished_successfully" };
    const draft = { summary: "Thinking", content: "Thinking", chunks: [], finished: false };
    const replace = (field: string, value: unknown) => ({ p: `/message/content/thoughts/0/${field}`, o: "replace", v: value });
    const hidden: MessageWithChanges[] =
      hiddenThought === undefined
        ? []
        : [
            {
              message: assistant(null, "finished_successfully", {
                content_type: "thoughts",
                thoughts: [{ summary: hiddenThought, content: hiddenThought, chunks: [], finished: true }],
              }),
              changes: [{ p: "", o: "patch", v: [{ p: "/message/metadata", o: "append", v: { is_visually_hidden_from_conversation: true } }] }],
            },
          ];
    return [
      {
        message: assistant("commentary", "in_progress", { content_type: "text", parts: [start] }),
        changes: [{ p: "/message/content/parts/0", o: "append", v: middle }, { v: end }, finished],
      },
      {
        message: assistant(null, "in_progress", { content_type: "thoughts", thoughts: [draft] }),
        changes: [{ p: "", o: "patch", v: [replace("summary", thought), replace("content", thought), replace("finished", true)] }, finished],
      },
      ...hidden,
      { message: assistant(null, "finished_successfully", { content_type: "reasoning_recap", content: recap }) },
    ];
  }

  /**
   * The markers of subagents, in the form of
   * conversation-subagent.response.sse: see `ChatGptSubagentMarkers`. The
   * start marker of each subagent comes first, and then the end marker of
   * each one, as in the sample of 4 December 2026 in the README of the
   * fixtures.
   */
  private static subagentMessages(subagents: readonly StartedSubagent[]): MessageWithChanges[] {
    const marker = (subagent: StartedSubagent, kind: SubagentMarkerKind): MessageWithChanges => ({
      message: { id: randomUUID(), ...ChatGptSubagentMarkers.message(kind, subagent.path, subagent.threadId, subagent.markerId(kind)), end_turn: false },
    });
    return [...subagents.map((subagent) => marker(subagent, "started")), ...subagents.map((subagent) => marker(subagent, "completed"))];
  }

  /**
   * The last event of an answer that the employee stopped after a hand-off,
   * as in conversation-handoff-stopped.frames.json. It interrupts the
   * answer. No `message_stream_complete` comes after it.
   */
  private static interruptedEvent(): string {
    const finish = { finish_details: { type: "interrupted", reason: "client_stopped" }, is_complete: true };
    return ChatGptStreamEvents.delta({
      p: "",
      o: "patch",
      v: [
        { p: "/message/status", o: "replace", v: "finished_successfully" },
        { p: "/message/metadata", o: "append", v: finish },
      ],
    });
  }

  private static isObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
