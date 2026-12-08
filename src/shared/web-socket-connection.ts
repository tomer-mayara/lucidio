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

/** A rule that a frame from the client breaks. */
type Breach =
  /** The frame breaks RFC 6455. */
  | "protocol-error"
  /** The frame makes the message too big: longer than the limit, or in too many frames. */
  | "too-big";

/** A frame header from the client that the connection can read. */
type FrameStart =
  /** The header is complete, and the frame obeys the rules. The payload has `length` bytes, and starts at `start`. */
  | { readonly start: number; readonly length: number }
  /** The header is not complete yet. */
  | "incomplete"
  | Breach;

/**
 * The server side of one WebSocket connection, after RFC 6455, with no
 * package. The test site and the test relay use it (plan of Phase 0 task 6,
 * "The parts"). The server sends each message as one frame with no mask. The
 * client sends masked frames, and the connection joins the frames of a
 * message that the client sends in parts. The connection accepts no
 * extension and no subprotocol. It answers a ping with a pong. Of the pongs
 * of the client, it keeps only if they answer the pings of the server: see
 * `answersPings` and `pongDue`.
 *
 * The close (RFC 6455, sections 5.5.1 and 7.1.1). The connection answers the
 * close frame of the client with a close frame with the same status code.
 * When the server starts the close with `close()`, the connection reads the
 * messages of the client until the close frame of the client comes. When
 * both close frames have gone, the connection reads no more frames. It
 * destroys the TCP connection when its data has gone, and does not wait for
 * the client to close its side. After each close frame of the server, the
 * client has 1 second to send its close frame. Then the connection destroys
 * the TCP connection. Thus a client that keeps its side of the TCP
 * connection open, or a connection that broke, cannot keep the connection.
 * When the client closes its side of the TCP connection with no close frame,
 * the connection also reads no more frames, and destroys the TCP connection
 * when its data has gone.
 *
 * A message from the client has a limit on its size (plan, item 4), and a
 * limit of 1024 frames. The connection reads the length of each frame in its
 * header, before the payload comes. When the payload makes the message longer
 * than the limit, the connection fails with the code 1009. When the frame
 * makes the message longer than 1024 frames, the connection also fails with
 * the code 1009.
 *
 * The connection fails with the code 1002 at a frame that breaks RFC 6455
 * (sections 5.4 and 5.5). The header of the frame shows each of these errors:
 *
 * - a frame with a reserved opcode,
 * - a control frame that is not the last frame, or that has a payload of
 *   more than 125 bytes,
 * - a frame with the opcode 0 when no message is open,
 * - a text or binary frame while a message is open.
 *
 * When the connection fails, it sends a close frame with the status code.
 * Then it drops the bytes that it kept, and each byte that comes after, also
 * the close frame of the client. Thus the TCP connection closes when the
 * client closes it, or 1 second after the close frame of the server.
 *
 * Thus, while the connection waits for the remaining part of a frame or a
 * message, it keeps no more than these data:
 *
 * - the limit, in no more than 1024 frames,
 * - one control frame of 125 bytes or less,
 * - the header of one frame.
 */
export class WebSocketConnection {
  /** The text that RFC 6455 adds to the key of the client, in section 1.3. */
  private static readonly keyGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  /** The frame types of RFC 6455, section 5.2. The other opcodes are reserved. */
  private static readonly opcode = { continuation: 0x0, text: 0x1, binary: 0x2, close: 0x8, ping: 0x9, pong: 0xa } as const;
  /** The bit of the first byte that marks the last frame of a message. */
  private static readonly finalBit = 0x80;
  /** The bit of the second byte that marks a masked frame. */
  private static readonly maskBit = 0x80;
  /** The largest payload of a control frame, in bytes (RFC 6455, section 5.5). */
  private static readonly maxControlBytes = 125;
  /**
   * The largest number of frames in a message. The connection keeps each
   * frame of a message until the last frame comes. Each frame uses memory,
   * also a frame with no payload. Thus the connection must also count the
   * frames, not only the bytes. A client usually sends a message in one frame.
   */
  private static readonly maxMessageFrames = 1024;
  /** The status code of the close for each rule that a frame breaks (RFC 6455, section 7.4.1). */
  private static readonly failCodes: Readonly<Record<Breach, number>> = { "protocol-error": 1002, "too-big": 1009 };
  /** The time, in ms, that the client has to answer a close frame of the server. Then the connection destroys the TCP connection. */
  private static readonly closeWaitMs = 1000;
  /** The default limit of the size of a message, in bytes: 16 MiB. The messages of the test site are much smaller. */
  private static readonly defaultMaxMessageBytes = 16 * 1024 * 1024;

  /** The bytes from the client that do not make a complete frame yet. */
  private received = Buffer.alloc(0);
  /** The frames of a message that has no last frame yet. */
  private parts: Frame[] = [];
  /** The number of payload bytes in `parts`. */
  private partBytes = 0;
  private closeSent = false;
  /** True after a frame that breaks a rule, and after the close frames: the connection reads no more frames, and drops each byte that comes. */
  private dropping = false;
  /** True after the first pong of the client. */
  private ponged = false;
  /** True from a ping of the server until the next data of the client. */
  private pongWaited = false;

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
    // The client closed its side with no close frame. It can send no close frame now (RFC 6455, section 7.1.5: the code 1006).
    socket.on("end", () => connection.endTcp());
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

  /**
   * True when the client has answered a ping of the server with a pong, at
   * least one time. A proxy can drop the pongs. Thus false does not show
   * that the client has gone.
   */
  get answersPings(): boolean {
    return this.ponged;
  }

  /**
   * True from `ping()` until the next data of the client: the pong, or other
   * data. Thus a pong that waits behind a long message of the client does not
   * make a connection that works look broken.
   */
  get pongDue(): boolean {
    return this.pongWaited;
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
   * Sends a ping frame with no payload. The client answers with a pong: see
   * `pongDue`. Thus a link with no messages has data at intervals. Does
   * nothing after the close frame.
   */
  ping(): void {
    if (this.send(WebSocketConnection.opcode.ping, new Uint8Array(0))) this.pongWaited = true;
  }

  /**
   * Sends a close frame with the status code, and closes the side of the
   * server of the TCP connection. The client can continue to send messages
   * until its close frame. Then the connection destroys the TCP connection
   * when its data has gone. When the close frame of the client does not come
   * in 1 second, the connection destroys the TCP connection. Does nothing
   * after a close frame.
   */
  close(code: number): void {
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code, 0);
    this.sendClose(payload);
  }

  /** Closes the connection at once, with no close frame. */
  destroy(): void {
    this.socket.destroy();
  }

  private receive(data: Buffer): void {
    // The first data of a connection is often empty. Data with no bytes is not an answer to a ping.
    if (data.length === 0) return;
    this.pongWaited = false;
    if (this.dropping) return;
    this.received = Buffer.concat([this.received, data]);
    for (let frame = this.nextFrame(); frame !== undefined; frame = this.nextFrame()) this.handle(frame);
  }

  /**
   * Takes the first complete frame from the bytes that the client sent. See
   * RFC 6455, section 5.2. When the header of the frame shows that the frame
   * breaks a rule, fails the connection, and gives undefined.
   */
  private nextFrame(): Frame | undefined {
    const bytes = this.received;
    const frameStart = this.frameStart(bytes);
    if (frameStart === "incomplete") return undefined;
    if (typeof frameStart === "string") {
      this.fail(WebSocketConnection.failCodes[frameStart]);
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

  /** Reads the length of the payload in the header of the first frame. Then examines the frame with `breach()`. */
  private frameStart(bytes: Buffer): FrameStart {
    if (bytes.length < 2) return "incomplete";
    const [first = 0, second = 0] = bytes;
    let length = second & 0x7f;
    let start = 2;
    // A length of 126 or 127 means that the next 2 or 8 bytes give the length.
    if (length === 126 && bytes.length >= 4) [length, start] = [bytes.readUInt16BE(2), 4];
    else if (length === 127 && bytes.length >= 10) [length, start] = [Number(bytes.readBigUInt64BE(2)), 10];
    else if (length >= 126) return "incomplete";
    return this.breach(first, length) ?? { start, length };
  }

  /**
   * The rule that a frame breaks, from the first byte of its header and the
   * length of its payload. Undefined when the frame obeys the rules.
   *
   * - A control frame (close, ping or pong) can come between the frames of a
   *   message. It must be the last frame, with a payload of 125 bytes or less
   *   (RFC 6455, section 5.5).
   * - A text or binary frame starts a message, when no message is open. A
   *   frame with the opcode 0 continues the open message (RFC 6455, section
   *   5.4). The payload of the frame and the parts of its message together
   *   must not be longer than the limit, and the message must not have more
   *   than 1024 frames.
   * - Each other opcode is reserved.
   */
  private breach(first: number, length: number): Breach | undefined {
    const { opcode, finalBit, maxControlBytes, maxMessageFrames } = WebSocketConnection;
    const type = first & 0x0f;
    if (type === opcode.close || type === opcode.ping || type === opcode.pong) {
      return (first & finalBit) !== 0 && length <= maxControlBytes ? undefined : "protocol-error";
    }
    const open = this.parts.length > 0;
    const inSequence = type === opcode.continuation ? open : (type === opcode.text || type === opcode.binary) && !open;
    if (!inSequence) return "protocol-error";
    return this.parts.length >= maxMessageFrames || this.partBytes + length > this.maxMessageBytes ? "too-big" : undefined;
  }

  /**
   * Fails the connection: sends a close frame with the status code, and
   * drops the bytes that it kept and each byte that comes after. When the
   * client does not close the TCP connection in 1 second, `sendClose()`
   * destroys it.
   */
  private fail(code: number): void {
    this.stopReading();
    this.close(code);
  }

  /** Reads no more frames: drops the bytes that the connection kept, and each byte that comes after. */
  private stopReading(): void {
    this.dropping = true;
    this.received = Buffer.alloc(0);
    this.parts = [];
    this.partBytes = 0;
  }

  private handle(frame: Frame): void {
    const { opcode } = WebSocketConnection;
    switch (frame.opcode) {
      case opcode.close:
        // The reply has the status code of the client. After close(), the close frame of the server went before.
        this.sendClose(frame.payload.subarray(0, 2));
        this.endTcp();
        return;
      case opcode.ping:
        this.send(opcode.pong, frame.payload);
        return;
      case opcode.pong:
        this.ponged = true;
        return;
    }
    // A text or binary frame starts a message. A frame with the opcode 0 continues it. `breach()` refused each other frame.
    this.parts.push(frame);
    this.partBytes += frame.payload.length;
    if (!frame.final) return;
    const [start] = this.parts;
    const message = Buffer.concat(this.parts.map((part) => part.payload));
    this.parts = [];
    this.partBytes = 0;
    if (start?.opcode === opcode.text) this.onText(this, message.toString("utf8"));
  }

  /**
   * Sends a close frame with this payload, and closes the side of the server
   * of the TCP connection, if no close frame went before. When the client
   * does not answer in 1 second, destroys the TCP connection.
   */
  private sendClose(payload: Uint8Array): void {
    if (this.closeSent) return;
    this.send(WebSocketConnection.opcode.close, payload);
    this.closeSent = true;
    this.endSide();
  }

  /**
   * Closes the side of the server of the TCP connection, if it is open. When
   * the TCP connection does not close in 1 second, destroys it.
   */
  private endSide(): void {
    if (this.socket.destroyed || this.socket.writableEnded) return;
    this.socket.end();
    // A client that keeps its side open, or a connection that broke, cannot keep the connection. The timer does not keep the process running, and it stops when the TCP connection closes.
    const timer = setTimeout(() => this.destroy(), WebSocketConnection.closeWaitMs).unref();
    this.socket.once("close", () => clearTimeout(timer));
  }

  /**
   * The client can send no more frames: both close frames have gone, or the
   * client closed its side of the TCP connection. The server closes the TCP
   * connection immediately (RFC 6455, section 5.5.1), when its data has gone
   * to the system. It does not wait for the client to close its side.
   */
  private endTcp(): void {
    this.stopReading();
    this.endSide();
    if (this.socket.writableFinished) this.socket.destroy();
    else this.socket.once("finish", () => this.socket.destroy());
  }

  /** Sends a frame. Gives false, and sends nothing, after the close frame or when the socket cannot write. */
  private send(opcode: number, payload: Uint8Array): boolean {
    if (this.closeSent || !this.socket.writable) return false;
    this.socket.write(Buffer.concat([WebSocketConnection.header(opcode, payload.length), payload]));
    return true;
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
