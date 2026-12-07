import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { JsonObject } from "../../../src/lucidio-app/capture/json-object.ts";
import { WebSocketConnection } from "../../../src/shared/web-socket-connection.ts";
import { Poll } from "../poll.ts";

/** A message of the socket. Each frame is a JSON array of messages. */
export type SocketMessage = Readonly<Record<string, unknown>>;

/** A command that the page sent. */
interface Command {
  readonly connection: WebSocketConnection;
  /** The ID that the reply to the command names. */
  readonly id: unknown;
  readonly type: string | undefined;
  readonly topic: string | undefined;
}

/**
 * The WebSocket of the test AI product. It acts as ChatGPT's WebSocket at
 * ws.chatgpt.com, in the form of conversation-handoff.frames.json:
 *
 * - Each frame is a JSON array of messages.
 * - The page sends commands: `connect` with its sign-in token, `subscribe`
 *   to a topic, `presence`, and `unsubscribe`.
 * - The socket replies to `presence` and `unsubscribe` at once. The backend
 *   replies to `subscribe`, and sends the messages of the topic.
 *
 * The socket keeps the text of each frame that the page sent, and of each
 * text frame that the site sent. A scenario can also take the frames from the
 * page since its last take: see `takeFramesFromPage()`.
 */
export class ChatSocket {
  /** The path of the socket. ChatGPT's path ends with the ID of the user. */
  static readonly path = "/ws/user/user-TEST00000000000000000001";

  /** The text of each frame that the page sent, in their order. */
  readonly framesFromPage: string[] = [];
  /** The text of each text frame that the site sent to the page, in their order. */
  readonly framesToPage: string[] = [];
  private readonly connections: WebSocketConnection[] = [];
  private readonly commands: Command[] = [];
  /** The number of frames from the page that `takeFramesFromPage()` gave. */
  private framesTaken = 0;

  /** Accepts a WebSocket of the page. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const connection = WebSocketConnection.accept(request, socket, head, (from, text) => this.receive(from, text));
    if (connection !== undefined) this.connections.push(connection);
  }

  /** The number of WebSockets that the page opened, also the WebSockets that closed. */
  get opened(): number {
    return this.connections.length;
  }

  /** Waits until the page has a WebSocket open, and has sent its `connect` command on it. */
  async waitForConnect(): Promise<void> {
    await Poll.until("connect command of the page", () =>
      this.commands.some(({ connection, type }) => type === "connect" && connection.open) ? true : undefined,
    );
  }

  /** Waits until the page sends a command of this type for the topic. */
  waitForCommand(type: string, topic: string): Promise<Command> {
    return Poll.until(`${type} command for ${topic}`, () =>
      this.commands.find((command) => command.type === type && command.topic === topic),
    );
  }

  /** Sends one text frame with these messages. */
  send(connection: WebSocketConnection, messages: readonly SocketMessage[]): void {
    this.sendText(connection, JSON.stringify(messages));
  }

  /**
   * Sends each frame on the newest open WebSocket of the page: a string as a
   * text frame, and bytes as a binary frame. Waits for the WebSocket first.
   */
  async sendToPage(frames: readonly (string | Uint8Array)[]): Promise<void> {
    const connection = await Poll.until("WebSocket of the page", () => this.connections.findLast((open) => open.open));
    for (const frame of frames) {
      if (typeof frame === "string") this.sendText(connection, frame);
      else connection.sendBinary(frame);
    }
  }

  /** The text of each frame that the page sent since the last call, in their order. `framesFromPage` keeps all frames. */
  takeFramesFromPage(): string[] {
    const frames = this.framesFromPage.slice(this.framesTaken);
    this.framesTaken = this.framesFromPage.length;
    return frames;
  }

  /** Closes each WebSocket at once. */
  close(): void {
    for (const connection of this.connections) connection.destroy();
  }

  private sendText(connection: WebSocketConnection, text: string): void {
    this.framesToPage.push(text);
    connection.sendText(text);
  }

  private receive(connection: WebSocketConnection, text: string): void {
    this.framesFromPage.push(text);
    for (const message of JsonObject.parseArray(text) ?? []) {
      const fields = JsonObject.from(message);
      const command = fields?.object("command");
      if (fields === undefined || command === undefined) continue;
      const received = { connection, id: fields.field("id"), type: command.string("type"), topic: command.string("topic_id") };
      this.commands.push(received);
      // The socket replies at once to these two commands. The backend replies to "subscribe".
      if (received.type === "presence" || received.type === "unsubscribe") {
        const topic = received.topic === undefined ? {} : { topic_id: received.topic };
        this.send(connection, [{ id: received.id, type: "reply", reply: { type: received.type, ...topic } }]);
      }
    }
  }
}

/**
 * The messages of the topic of one conversation turn, in the form of
 * conversation-handoff.frames.json. Each event of the answer stream is one
 * stream item, with an ID and the ID of the item before it.
 */
export class TurnTopic {
  /** The topic: `conversation-turn-` and the turn ID. */
  readonly id: string;
  private readonly turnId = randomUUID();
  private lastItemId: string | null = null;

  constructor(private readonly conversationId: string) {
    this.id = `conversation-turn-${this.turnId}`;
  }

  /** The `stream_handoff` event of the conversation stream. Its options name this topic. */
  handoff(): object {
    const option = (type: string) => ({ type, topic_id: this.id });
    return {
      type: "stream_handoff",
      conversation_id: this.conversationId,
      turn_exchange_id: this.turnId,
      options: [option("resume_sse_endpoint"), option("subscribe_ws_topic")],
    };
  }

  /** The reply to the subscribe command. `events` are the events of the topic that came before the subscription. */
  subscribeReply(commandId: unknown, events: readonly string[]): SocketMessage {
    const catchups = events.map((event) => this.streamItem(event));
    return { id: commandId, type: "reply", reply: { type: "subscribe", topic_id: this.id, recovered: true, catchups } };
  }

  /** A message with one event of the answer stream. */
  streamItem(event: string): SocketMessage {
    const id = randomUUID();
    const item = {
      type: "stream-item",
      conversation_id: this.conversationId,
      turn_id: this.turnId,
      encoded_item: event,
      stream_item_id: id,
      parent_stream_item_id: this.lastItemId,
      server_timestamp_ms: Date.now(),
    };
    this.lastItemId = id;
    return this.message(item);
  }

  /** The last message of the topic. */
  done(): SocketMessage {
    return this.message({ type: "done", conversation_id: this.conversationId, turn_id: this.turnId });
  }

  private message(item: object): SocketMessage {
    return {
      type: "message",
      topic_id: this.id,
      payload: { type: "conversation-turn-stream", payload: item, metadata: null },
      offset: `${Date.now()}-0`,
    };
  }
}
