import type { LinkKey } from "../link/link-key.ts";
import { LinkMessages, type LaptopMessage, type RequestMessage, type TimingMessage } from "../link/link-messages.ts";

/** The reply of the laptop part to a request. The link adds the number of the request. */
export interface LinkReply {
  readonly status: number;
  /** The media type of the body, or undefined when the reply has no body. */
  readonly contentType: string | undefined;
  readonly body: string;
}

/** What the laptop part does at each event of the link. */
export interface RelayLinkListener {
  /** The relay accepted the link key. */
  linked(): void;
  /** A request came from the relay. `reply` sends the reply on the link. */
  request(request: RequestMessage, reply: (reply: LinkReply) => void): void;
  /** The times of the relay for a request came, after the reply went out. */
  timing(timing: TimingMessage): void;
  /**
   * The link closed, or did not open. `refused` is true when the relay
   * refused the link before it accepted it, for example because of a wrong
   * key. This event comes once.
   */
  closed(refused: boolean): void;
}

/**
 * The link of the laptop part to the relay (plan of Phase 0 task 6, rules 1
 * and 2). It wraps the WebSocket client of the runtime: Node and Bun both
 * have one, so the laptop part uses no package. Only this class uses that
 * client.
 *
 * The laptop part opens the WebSocket to the path `/link` of the relay. The
 * address has no key: the first message is `hello`, with the link key. The
 * relay then sends `linked`, the requests, and the times of each request.
 * The link gives them to the listener, and sends each reply of the listener.
 */
export class RelayLink {
  /** The status code of a normal close (RFC 6455, section 7.4.1). */
  private static readonly normalClose = 1000;

  private linked = false;

  private constructor(
    private readonly socket: WebSocket,
    private readonly listener: RelayLinkListener,
  ) {}

  /** Opens the link to `address`, the address of the link on the relay, and sends the key when the WebSocket is open. */
  static open(address: URL, key: LinkKey, listener: RelayLinkListener): RelayLink {
    const link = new RelayLink(new WebSocket(address), listener);
    link.socket.addEventListener("open", () => link.send({ type: "hello", key: key.text() }));
    link.socket.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      if (typeof data === "string") link.receive(data);
    });
    // A WebSocket that does not open, or that fails, also gives this event, after the event "error".
    link.socket.addEventListener("close", ({ code }) => listener.closed(!link.linked && code === LinkMessages.refusedCode));
    return link;
  }

  /** Starts the close handshake. The listener gets `closed()` when the link has closed. */
  close(): void {
    this.socket.close(RelayLink.normalClose);
  }

  private receive(text: string): void {
    const message = LinkMessages.fromRelay(text);
    if (message?.type === "linked") {
      this.linked = true;
      this.listener.linked();
    } else if (message?.type === "request") {
      const { id } = message;
      this.listener.request(message, ({ status, contentType, body }) => this.send({ type: "reply", id, status, contentType, body }));
    } else if (message?.type === "timing") {
      this.listener.timing(message);
    }
  }

  /** Sends the message when the link is open. */
  private send(message: LaptopMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(LinkMessages.text(message));
  }
}
