import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { Poll } from "../poll.ts";

/** A prompt that the AI product received, and that waits for its answer. */
interface WaitingPrompt {
  readonly response: ServerResponse;
  readonly conversationId: string;
  /** The message of the prompt, as the request gives it. */
  readonly inputMessage: unknown;
}

export interface AnswerOptions {
  /** When given, the answer stops after its first text until this promise resolves. */
  readonly rest?: Promise<void>;
}

/**
 * The backend of the test AI product. It sends ChatGPT's requests and
 * responses, in the form of the fixtures in test/fixtures/chatgpt/:
 *
 * - `GET /backend-api/me` gives the account email. Without a sign-in, the
 *   email is empty.
 * - `POST /backend-api/f/conversation` waits until the test gives the answer.
 *   Then it streams the answer as `text/event-stream`. After `[DONE]`, it
 *   keeps the connection open, as ChatGPT does, and the page aborts the
 *   request. A new conversation gets its ID from the stream.
 */
export class ChatBackend {
  static readonly accountPath = "/backend-api/me";
  static readonly conversationPath = "/backend-api/f/conversation";
  /** The resume token in each answer stream. ChatGPT sends a real token here. */
  static readonly resumeToken = "FAKE.RESUME.TOKEN";
  /** The pause between two events of an answer stream, so that the answer comes in pieces. */
  private static readonly eventPause = 5;

  private readonly waiting: WaitingPrompt[] = [];
  private readonly firstAccountRequest = Promise.withResolvers<void>();

  constructor(
    /** The email of the account, when the employee is signed in. */
    private readonly account: string,
  ) {}

  /** Handles a request to a backend path. Returns false for another path. */
  handle(request: IncomingMessage, response: ServerResponse, path: string, signedIn: boolean): boolean {
    if (request.method === "GET" && path === ChatBackend.accountPath) {
      this.firstAccountRequest.resolve();
      this.sendAccount(response, signedIn);
      return true;
    }
    if (request.method === "POST" && path === ChatBackend.conversationPath) {
      this.receivePrompt(request, response).catch(() => response.destroy());
      return true;
    }
    return false;
  }

  /** Resolves when the backend has the first account request. */
  accountRequested(): Promise<void> {
    return this.firstAccountRequest.promise;
  }

  /**
   * Answers the next prompt with `text`, and waits for the prompt if it has
   * not come yet. Resolves with the event stream that the backend sent.
   */
  async answer(text: string, options: AnswerOptions = {}): Promise<string> {
    const prompt = await Poll.until("prompt that the AI product received", () => this.waiting.shift());
    const { first, rest } = ChatBackend.answerEvents(prompt, text);
    prompt.response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
    let sent = await ChatBackend.send(prompt.response, first);
    await options.rest;
    sent += await ChatBackend.send(prompt.response, rest);
    // ChatGPT keeps the connection open after [DONE]. The page aborts the request.
    return sent;
  }

  private sendAccount(response: ServerResponse, signedIn: boolean): void {
    const account = signedIn
      ? { object: "user", id: "user-TEST00000000000000000001", name: "Test Employee", email: this.account }
      : { object: "", id: "ua-TEST0000000000000000000000000000", name: "", email: "" };
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ...account, picture: "", created: 1700000000, country: "US" }));
  }

  private async receivePrompt(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const fields = ChatBackend.isObject(body) ? body : {};
    const conversationId = typeof fields.conversation_id === "string" ? fields.conversation_id : randomUUID();
    const messages = Array.isArray(fields.messages) ? fields.messages : [];
    this.waiting.push({ response, conversationId, inputMessage: messages[0] ?? null });
  }

  /** Writes the events one at a time, while the page is connected. Resolves with the text that it wrote. */
  private static async send(response: ServerResponse, events: readonly string[]): Promise<string> {
    let sent = "";
    for (const event of events) {
      if (response.destroyed) break;
      response.write(event);
      sent += event;
      await delay(ChatBackend.eventPause);
    }
    return sent;
  }

  /**
   * The events of a complete answer, in the form of
   * conversation-complete.response.sse. The first part ends with the first
   * text of the answer. The text comes in two patches.
   */
  private static answerEvents(prompt: WaitingPrompt, text: string): { first: string[]; rest: string[] } {
    const conversation_id = prompt.conversationId;
    const answerId = randomUUID();
    const middle = Math.ceil(text.length / 2);
    const message = (id: string, role: string, channel: string | null, status: string) => ({
      id,
      author: { role, name: null, metadata: {} },
      content: { content_type: "text", parts: [""] },
      status,
      end_turn: null,
      weight: 1.0,
      metadata: {},
      recipient: "all",
      channel,
    });
    const append = (part: string) => ({ p: "/message/content/parts/0", o: "append", v: part });
    const marker = { type: "message_marker", conversation_id, message_id: answerId };
    const first = [
      'event: delta_encoding\ndata: "v1"\n\n',
      ChatBackend.data({ type: "resume_conversation_token", kind: "topic", token: ChatBackend.resumeToken, conversation_id }),
      ChatBackend.data({ type: "input_message", input_message: prompt.inputMessage, conversation_id }),
      ChatBackend.delta({ p: "", o: "add", v: { message: message(randomUUID(), "system", null, "finished_successfully"), conversation_id, error: null }, c: 0 }),
      ChatBackend.delta({ v: { message: message(answerId, "assistant", "final", "in_progress"), conversation_id, error: null }, c: 1 }),
      ChatBackend.data({ ...marker, marker: "final_channel_token", event: "first" }),
      ChatBackend.delta({ o: "patch", v: [append(text.slice(0, middle))] }),
    ];
    const rest = [
      ChatBackend.delta({ v: [append(text.slice(middle)), { p: "/message/end_turn", o: "replace", v: null }] }),
      ChatBackend.delta({ v: [{ p: "/message/status", o: "replace", v: "finished_successfully" }, { p: "/message/end_turn", o: "replace", v: true }] }),
      ChatBackend.data({ ...marker, marker: "last_token", event: "last" }),
      ChatBackend.data({ type: "message_stream_complete", conversation_id }),
      "data: [DONE]\n\n",
    ];
    return { first, rest };
  }

  private static data(event: object): string {
    return `data: ${JSON.stringify(event)}\n\n`;
  }

  private static delta(event: object): string {
    return `event: delta\n${ChatBackend.data(event)}`;
  }

  private static isObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
