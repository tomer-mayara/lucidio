import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { connect, type Socket } from "node:net";
import { Poll } from "./poll.ts";

/** How a raw WebSocket client opens its connection. */
export interface RawClientOptions {
  /** The text messages that go in the same TCP write as the upgrade request. */
  readonly firstTexts?: readonly string[];
  /** True: the client keeps its side of the TCP connection open when the server closes its side. Thus the client can continue to send. */
  readonly allowHalfOpen?: boolean;
  /** True: the client answers each ping of the server with a pong, until `stopPongs()`. */
  readonly answerPings?: boolean;
}

/**
 * A WebSocket client for tests on a TCP socket, after RFC 6455, with no
 * package. The WebSocket of the runtime cannot do these things that this
 * client does. This client sends text messages in the same TCP write as the
 * upgrade request. It can send after the close frame of the server. It can
 * send a message in parts, a frame with each opcode, and the header of a
 * frame with no payload. Thus it can also send frames that break RFC 6455.
 * It counts the pings of the server, and answers them only when the test
 * asks for it.
 *
 * The client masks each frame that it sends, with each payload length. It
 * reads only frames from the server with a payload of 125 bytes or less, and
 * each message in one frame.
 */
export class RawWebSocketClient {
  /** The largest payload length that the second byte of a frame header can give (RFC 6455, section 5.2). */
  private static readonly maxShortLength = 125;
  /** The bit of the first byte that marks the last frame of a message. */
  private static readonly finalBit = 0x80;
  /** The frame types of RFC 6455, section 5.2, that the client sends or reads. */
  private static readonly opcode = { continuation: 0x0, text: 0x1, close: 0x8, ping: 0x9, pong: 0xa } as const;
  /** The bit of the second byte that marks a masked frame. */
  private static readonly maskBit = 0x80;

  /** The text of each text message from the server, in their order. */
  readonly texts: string[] = [];
  /** Resolves when the server has closed its side of the TCP connection. */
  readonly ended: Promise<void>;
  /** The HTTP status of the response to the upgrade request. Undefined until the whole header has come. */
  private status: number | undefined;
  /** The status code of the close frame from the server. Undefined until that frame comes. */
  private code: number | undefined;
  /** The number of ping frames from the server. */
  private pingCount = 0;
  /** The bytes from the server that the client has not read yet. */
  private received = Buffer.alloc(0);

  private constructor(
    private readonly socket: Socket,
    /** True while the client answers each ping with a pong. */
    private answerPings: boolean,
  ) {
    socket.on("data", (data: Buffer) => this.receive(data));
    // A write after the server destroyed its socket gives an error, for example a reset. Then the connection closes.
    socket.on("error", () => socket.destroy());
    this.ended = new Promise((resolve) => socket.once("end", () => resolve()));
  }

  /**
   * Opens a WebSocket to the host, the port and the path of the address.
   * Sends the first texts in the same TCP write as the upgrade request.
   * Resolves after the response 101 of the server. Rejects after another
   * response.
   */
  static async open(address: URL, { firstTexts = [], allowHalfOpen = false, answerPings = false }: RawClientOptions = {}): Promise<RawWebSocketClient> {
    const socket = connect({ host: address.hostname, port: Number(address.port), allowHalfOpen });
    const client = new RawWebSocketClient(socket, answerPings);
    await once(socket, "connect");
    socket.write(Buffer.concat([RawWebSocketClient.upgradeRequest(address), ...firstTexts.map((text) => RawWebSocketClient.textFrame(text))]));
    const status = await Poll.until(`response to the upgrade request to ${address.href}`, () => client.status);
    if (status !== 101) {
      socket.destroy();
      throw new Error(`The server answered the upgrade request with HTTP ${status}.`);
    }
    return client;
  }

  /** True until the TCP connection closes, also after a reset. */
  get connected(): boolean {
    return !this.socket.destroyed;
  }

  /** The number of ping frames from the server. The client answers them only with the option `answerPings`. */
  get pings(): number {
    return this.pingCount;
  }

  /** The status code of the close frame from the server. Waits for the frame. */
  closeCode(): Promise<number> {
    return Poll.until("close frame from the server", () => this.code);
  }

  /** The text of the text message with this index, from 0. Waits for the message. */
  text(index: number): Promise<string> {
    return Poll.until(`text message ${index + 1} from the server`, () => this.texts[index]);
  }

  /** Sends a text message as one masked frame. Does nothing after the TCP connection closed. */
  sendText(text: string): void {
    this.write(RawWebSocketClient.textFrame(text));
  }

  /**
   * Sends a text message in parts: one masked frame for each part. The first
   * frame has the opcode of a text message, and each next frame the opcode
   * 0. Only the last frame has the bit of the last frame.
   */
  sendParts(parts: readonly string[]): void {
    const { text, continuation } = RawWebSocketClient.opcode;
    this.write(Buffer.concat(parts.map((part, index) => RawWebSocketClient.frame(index === 0 ? text : continuation, Buffer.from(part, "utf8"), index === parts.length - 1))));
  }

  /**
   * Sends one masked frame with this opcode and this payload. When `final`
   * is false, the frame does not have the bit of the last frame.
   */
  sendFrame(opcode: number, payload: string, final = true): void {
    this.write(RawWebSocketClient.frame(opcode, Buffer.from(payload, "utf8"), final));
  }

  /**
   * Sends only the header and the mask of a last frame whose payload has
   * `length` bytes: a text frame, or a frame with this opcode. The payload
   * does not come.
   */
  sendHeader(length: number, opcode: number = RawWebSocketClient.opcode.text): void {
    this.write(RawWebSocketClient.header(opcode, length, true));
  }

  /**
   * Sends a close frame with this status code. The client does not close
   * its side of the TCP connection, and can continue to send.
   */
  sendClose(code: number): void {
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    this.write(RawWebSocketClient.frame(RawWebSocketClient.opcode.close, payload, true));
  }

  /**
   * Closes the side of the client of the TCP connection, with no close
   * frame. The client can still read, when it has the option `allowHalfOpen`.
   */
  halfClose(): void {
    this.socket.end();
  }

  /** From now, the client does not answer a ping. */
  stopPongs(): void {
    this.answerPings = false;
  }

  /** Closes the TCP connection at once. */
  destroy(): void {
    this.socket.destroy();
  }

  private receive(data: Buffer): void {
    this.received = Buffer.concat([this.received, data]);
    if (this.status === undefined) this.readStatus();
    if (this.status !== undefined) this.readFrames();
  }

  /** Reads the status of the response to the upgrade request, when the whole header has come. */
  private readStatus(): void {
    const headerEnd = this.received.indexOf("\r\n\r\n");
    if (headerEnd < 0) return;
    // The status line starts with "HTTP/1.1 " and the status, for example "HTTP/1.1 101 Switching Protocols".
    this.status = Number(this.received.toString("latin1", 9, 12));
    this.received = this.received.subarray(headerEnd + 4);
  }

  /** Reads each complete frame from the server. The frames of the server have no mask. */
  private readFrames(): void {
    while (this.received.length >= 2) {
      const [first = 0, second = 0] = this.received;
      const length = second & 0x7f;
      if (length > RawWebSocketClient.maxShortLength) throw new Error("The raw WebSocket client reads only payloads of 125 bytes or less.");
      if (this.received.length < 2 + length) return;
      const payload = this.received.subarray(2, 2 + length);
      this.received = this.received.subarray(2 + length);
      const opcode = first & 0x0f;
      if (opcode === RawWebSocketClient.opcode.text) this.texts.push(payload.toString("utf8"));
      else if (opcode === RawWebSocketClient.opcode.close && payload.length >= 2) this.code = payload.readUInt16BE(0);
      else if (opcode === RawWebSocketClient.opcode.ping) this.readPing(payload);
    }
  }

  /** Counts a ping of the server, and answers it with a pong with the same payload, when the client answers pings (RFC 6455, section 5.5.3). */
  private readPing(payload: Buffer): void {
    this.pingCount += 1;
    if (this.answerPings) this.write(RawWebSocketClient.frame(RawWebSocketClient.opcode.pong, payload, true));
  }

  /** Writes the bytes, when the TCP connection is open. */
  private write(bytes: Buffer): void {
    if (this.connected) this.socket.write(bytes);
  }

  /** The upgrade request to the path of the address (RFC 6455, section 4.1). */
  private static upgradeRequest(address: URL): Buffer {
    const lines = [
      `GET ${address.pathname}${address.search} HTTP/1.1`,
      `host: ${address.host}`,
      "upgrade: websocket",
      "connection: Upgrade",
      `sec-websocket-key: ${randomBytes(16).toString("base64")}`,
      "sec-websocket-version: 13",
    ];
    return Buffer.from(`${lines.join("\r\n")}\r\n\r\n`, "latin1");
  }

  /** A text message in one masked frame. */
  private static textFrame(text: string): Buffer {
    return RawWebSocketClient.frame(RawWebSocketClient.opcode.text, Buffer.from(text, "utf8"), true);
  }

  /** A masked frame (RFC 6455, sections 5.2 and 5.3). The header and the payload use the same mask. */
  private static frame(opcode: number, payload: Buffer, final: boolean): Buffer {
    const header = RawWebSocketClient.header(opcode, payload.length, final);
    const mask = header.subarray(-4);
    return Buffer.concat([header, Uint8Array.from(payload, (byte, index) => byte ^ (mask[index % 4] ?? 0))]);
  }

  /** The header of a masked frame with this payload length, with a new mask at its end. The length takes 0, 2 or 8 more bytes. */
  private static header(opcode: number, length: number, final: boolean): Buffer {
    const first = (final ? RawWebSocketClient.finalBit : 0) | opcode;
    const mask = randomBytes(4);
    if (length <= RawWebSocketClient.maxShortLength) return Buffer.concat([Buffer.from([first, RawWebSocketClient.maskBit | length]), mask]);
    // The length 126 or 127 in the second byte means that the next 2 or 8 bytes give the length.
    const twoBytes = length <= 0xffff;
    const extended = Buffer.alloc(twoBytes ? 2 : 8);
    if (twoBytes) extended.writeUInt16BE(length);
    else extended.writeBigUInt64BE(BigInt(length));
    return Buffer.concat([Buffer.from([first, RawWebSocketClient.maskBit | (twoBytes ? 126 : 127)]), extended, mask]);
  }
}
