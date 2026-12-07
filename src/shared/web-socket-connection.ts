import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

/** A complete frame from the client. */
interface Frame {
  /** True for the last frame of a message. */
  readonly final: boolean;
  readonly opcode: number;
  /** The payload, with no mask. */
  readonly payload: Buffer;
}

/** A frame header from the client that the connection can read. */
type FrameStart =
  /** The header is complete. The payload has `length` bytes, and starts at `start`. */
  | { readonly start: number; readonly length: number }
  /** The header is not complete yet. */
  | "incomplete"
  /** The payload makes the message longer than the limit. */
  | "too-big";

/**
 * The server side of one WebSocket connection, after RFC 6455, with no
 * package. The test site and the test relay use it (plan of Phase 0 task 6,
 * "The parts"). The server sends each message as one frame with no mask. The
 * client sends masked frames, and the connection joins the frames of a
 * message that the client sends in parts. The connection accepts no
 * extension and no subprotocol. It answers a ping with a pong, and a close
 * frame with a close frame. It ignores a pong.
 *
 * A message from the client has a limit on its size (plan, item 4). The
 * connection reads the length of each frame in its header, before the
 * payload comes. When the payload makes the message longer than the limit,
 * the connection closes with the code 1009. Then it drops the bytes that it
 * kept, and each byte that comes after. Thus, while it waits for the rest of
 * a frame or a message, the connection keeps no more than the limit and the
 * header of one frame.
 */
export class WebSocketConnection {
  /** The text that RFC 6455 adds to the key of the client, in section 1.3. */
  private static readonly keyGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  /** The frame types of RFC 6455, section 5.2. */
  private static readonly opcode = { text: 0x1, binary: 0x2, close: 0x8, ping: 0x9, pong: 0xa } as const;
  /** The bit of the first byte that marks the last frame of a message. */
  private static readonly finalBit = 0x80;
  /** The bit of the opcode that marks a control frame: close, ping or pong. A control frame is not a part of a message. */
  private static readonly controlBit = 0x8;
  /** The bit of the second byte that marks a masked frame. */
  private static readonly maskBit = 0x80;
  /** The status code of a close for a message that is too big (RFC 6455, section 7.4.1). */
  private static readonly tooBigCode = 1009;
  /** The default limit of the size of a message, in bytes: 16 MiB. The messages of the test site are much smaller. */
  private static readonly defaultMaxMessageBytes = 16 * 1024 * 1024;

  /** The bytes from the client that do not make a complete frame yet. */
  private received = Buffer.alloc(0);
  /** The frames of a message that has no last frame yet. */
  private parts: Frame[] = [];
  /** The number of payload bytes in `parts`. */
  private partBytes = 0;
  private closeSent = false;
  /** True after a message over the limit: the connection reads no more frames, and drops each byte that comes. */
  private dropping = false;

  private constructor(
    private readonly socket: Duplex,
    private readonly onText: (connection: WebSocketConnection, text: string) => void,
    private readonly maxMessageBytes: number,
  ) {}

  /**
   * Accepts the upgrade request of the client, and sends the handshake
   * response. `head` is the first data of the connection. `onText` gets the
   * text of each text message from the client. `onClose` gets the connection
   * once, when its TCP connection has closed, for each cause.
   * `maxMessageBytes` is the limit of the size of a message from the client:
   * see the class. The default is 16 MiB. Gives undefined, and refuses the
   * request, when it is not a WebSocket request of version 13.
   *
   * The connection reads `head`, and the data that comes after it, only after
   * `accept()` returns. Thus the caller can keep the connection before
   * `onText` gets the first message. This is also true when the client sent
   * that message in the same TCP write as the upgrade request.
   */
  static accept(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    onText: (connection: WebSocketConnection, text: string) => void,
    onClose?: (connection: WebSocketConnection) => void,
    maxMessageBytes = WebSocketConnection.defaultMaxMessageBytes,
  ): WebSocketConnection | undefined {
    // The client can close the connection at any time, for example when the window of a page closes.
    socket.on("error", () => socket.destroy());
    const key = request.headers["sec-websocket-key"];
    if (request.headers.upgrade?.toLowerCase() !== "websocket" || request.headers["sec-websocket-version"] !== "13" || key === undefined) {
      socket.end("HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n");
      return undefined;
    }
    const accept = createHash("sha1").update(`${key}${WebSocketConnection.keyGuid}`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);
    const connection = new WebSocketConnection(socket, onText, maxMessageBytes);
    // A socket emits "close" once.
    if (onClose !== undefined) socket.on("close", () => onClose(connection));
    // The socket holds the next data until the connection reads `head`. Thus the data stays in the correct sequence.
    socket.pause();
    queueMicrotask(() => {
      connection.receive(head);
      socket.on("data", (data: Buffer) => connection.receive(data));
      socket.resume();
    });
    return connection;
  }

  /** True until the connection closes. */
  get open(): boolean {
    return !this.socket.destroyed;
  }

  /** Sends a text message as one frame. Does nothing after the close frame. */
  sendText(text: string): void {
    this.send(WebSocketConnection.opcode.text, Buffer.from(text, "utf8"));
  }

  /** Sends a binary message as one frame. Does nothing after the close frame. */
  sendBinary(data: Uint8Array): void {
    this.send(WebSocketConnection.opcode.binary, data);
  }

  /**
   * Sends a ping frame with no payload. The client answers with a pong, and
   * the connection ignores the pong. Thus a link with no messages has data
   * at intervals. Does nothing after the close frame.
   */
  ping(): void {
    this.send(WebSocketConnection.opcode.ping, new Uint8Array(0));
  }

  /**
   * Sends a close frame with the status code, and then closes the TCP
   * connection when the data has gone. Does nothing after a close frame.
   */
  close(code: number): void {
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code, 0);
    this.endWith(payload);
  }

  /** Closes the connection at once, with no close frame. */
  destroy(): void {
    this.socket.destroy();
  }

  private receive(data: Buffer): void {
    if (this.dropping) return;
    this.received = Buffer.concat([this.received, data]);
    for (let frame = this.nextFrame(); frame !== undefined; frame = this.nextFrame()) this.handle(frame);
  }

  /**
   * Takes the first complete frame from the bytes that the client sent. See
   * RFC 6455, section 5.2. When the header of the frame gives a payload that
   * makes the message too big, closes the connection with the code 1009, and
   * gives undefined.
   */
  private nextFrame(): Frame | undefined {
    const bytes = this.received;
    const frameStart = this.frameStart(bytes);
    if (frameStart === "incomplete") return undefined;
    if (frameStart === "too-big") {
      this.closeTooBig();
      return undefined;
    }
    const [first = 0, second = 0] = bytes;
    const { start, length } = frameStart;
    const maskLength = (second & WebSocketConnection.maskBit) === 0 ? 0 : 4;
    const end = start + maskLength + length;
    if (bytes.length < end) return undefined;
    const mask = bytes.subarray(start, start + maskLength);
    const payload = Buffer.from(bytes.subarray(start + maskLength, end));
    if (maskLength > 0) for (let index = 0; index < payload.length; index += 1) payload[index] ^= mask[index % 4];
    // An empty subarray keeps all of `bytes` in memory, also the body of the last message.
    this.received = end === bytes.length ? Buffer.alloc(0) : bytes.subarray(end);
    return { final: (first & WebSocketConnection.finalBit) !== 0, opcode: first & 0x0f, payload };
  }

  /**
   * Reads the length of the payload in the header of the first frame. The
   * payload of a control frame must not be longer than the limit. The
   * payload of another frame and the parts of its message together must not
   * be longer than the limit.
   */
  private frameStart(bytes: Buffer): FrameStart {
    if (bytes.length < 2) return "incomplete";
    const [first = 0, second = 0] = bytes;
    let length = second & 0x7f;
    let start = 2;
    // A length of 126 or 127 means that the next 2 or 8 bytes give the length.
    if (length === 126 && bytes.length >= 4) [length, start] = [bytes.readUInt16BE(2), 4];
    else if (length === 127 && bytes.length >= 10) [length, start] = [Number(bytes.readBigUInt64BE(2)), 10];
    else if (length >= 126) return "incomplete";
    const kept = (first & WebSocketConnection.controlBit) === 0 ? this.partBytes : 0;
    return kept + length > this.maxMessageBytes ? "too-big" : { start, length };
  }

  /** Closes the connection with the code 1009, and drops the bytes that it kept and each byte that comes after. */
  private closeTooBig(): void {
    this.dropping = true;
    this.received = Buffer.alloc(0);
    this.parts = [];
    this.partBytes = 0;
    this.close(WebSocketConnection.tooBigCode);
  }

  private handle(frame: Frame): void {
    const { opcode } = WebSocketConnection;
    switch (frame.opcode) {
      case opcode.close:
        // The reply has the status code of the client, and then the server closes the TCP connection.
        this.endWith(frame.payload.subarray(0, 2));
        return;
      case opcode.ping:
        this.send(opcode.pong, frame.payload);
        return;
      case opcode.pong:
        return;
    }
    // A text or binary frame starts a message. A frame with the opcode 0 continues it.
    this.parts.push(frame);
    this.partBytes += frame.payload.length;
    if (!frame.final) return;
    const [start] = this.parts;
    const message = Buffer.concat(this.parts.map((part) => part.payload));
    this.parts = [];
    this.partBytes = 0;
    if (start?.opcode === opcode.text) this.onText(this, message.toString("utf8"));
  }

  /** Sends a close frame with this payload, if no close frame went before, and then closes the TCP connection. */
  private endWith(payload: Uint8Array): void {
    this.send(WebSocketConnection.opcode.close, payload);
    this.closeSent = true;
    this.socket.end();
  }

  private send(opcode: number, payload: Uint8Array): void {
    if (this.closeSent || !this.socket.writable) return;
    this.socket.write(Buffer.concat([WebSocketConnection.header(opcode, payload.length), payload]));
  }

  /** The header of the last frame of a message, with no mask. See RFC 6455, section 5.2. */
  private static header(opcode: number, length: number): Buffer {
    const first = WebSocketConnection.finalBit | opcode;
    if (length < 126) return Buffer.from([first, length]);
    if (length <= 0xffff) {
      const header = Buffer.from([first, 126, 0, 0]);
      header.writeUInt16BE(length, 2);
      return header;
    }
    const header = Buffer.alloc(10);
    header.writeUInt8(first, 0);
    header.writeUInt8(127, 1);
    header.writeBigUInt64BE(BigInt(length), 2);
    return header;
  }
}
