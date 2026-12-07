import { Poll } from "./poll.ts";

/** How a WebSocket closed: the status code and the reason of the close frame that the client received. */
export interface ClientClose {
  readonly code: number;
  readonly reason: string;
}

/**
 * A WebSocket client for tests, with the WebSocket of the runtime. It keeps
 * the text of each text message and the data of each binary message that it
 * receives, and how the connection closed.
 */
export class WebSocketClient {
  /** The text of each text message from the server, in their order. */
  readonly texts: string[] = [];
  /** The data of each binary message from the server, in their order. */
  readonly binaries: Uint8Array[] = [];
  /** Resolves when the connection has closed. */
  readonly closed: Promise<ClientClose>;

  private constructor(private readonly socket: WebSocket) {
    socket.binaryType = "arraybuffer";
    socket.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      if (typeof data === "string") this.texts.push(data);
      else if (data instanceof ArrayBuffer) this.binaries.push(new Uint8Array(data));
    });
    this.closed = new Promise((resolve) => {
      socket.addEventListener("close", ({ code, reason }) => resolve({ code, reason }));
    });
  }

  /** Opens a WebSocket to the address. Rejects when the connection does not open. */
  static async open(address: URL): Promise<WebSocketClient> {
    const client = new WebSocketClient(new WebSocket(address));
    await new Promise<void>((resolve, reject) => {
      client.socket.addEventListener("open", () => resolve(), { once: true });
      client.socket.addEventListener("close", () => reject(new Error(`The WebSocket to ${address.href} did not open.`)), { once: true });
    });
    return client;
  }

  /** Sends a text message. */
  send(text: string): void {
    this.socket.send(text);
  }

  /** Starts the close handshake, with this status code. */
  close(code?: number): void {
    this.socket.close(code);
  }

  /** The text of the text message with this index, from 0. Waits for the message. */
  text(index: number): Promise<string> {
    return Poll.until(`text message ${index + 1} from the server`, () => this.texts[index]);
  }
}
