import { LinkMessages, type RelayMessage, type RequestMessage, type TimingMessage } from "../../../src/test-relay/link/link-messages.ts";
import { Poll } from "../poll.ts";
import { WebSocketClient, type ClientClose } from "../web-socket-client.ts";

/**
 * A laptop part for the tests of the relay: a WebSocket client on the link,
 * with no `RelayLink`. It sends the messages of the laptop part as the test
 * gives them, and reads each message of the relay.
 */
export class FakeLaptop {
  private constructor(private readonly client: WebSocketClient) {}

  /** Opens a WebSocket to the link of the relay, and sends nothing. */
  static async open(relay: URL): Promise<FakeLaptop> {
    const address = new URL(LinkMessages.path, relay);
    address.protocol = "ws:";
    return new FakeLaptop(await WebSocketClient.open(address));
  }

  /** Opens the link with this key, and waits until the relay accepts it. */
  static async link(relay: URL, key: string): Promise<FakeLaptop> {
    const laptop = await FakeLaptop.open(relay);
    laptop.send({ type: "hello", key });
    await Poll.until("the linked message of the relay", () => laptop.messages.find((message) => message?.type === "linked"));
    return laptop;
  }

  /** Each message of the relay, in their order. A text that is not a message of the relay is undefined. */
  get messages(): (RelayMessage | undefined)[] {
    return this.client.texts.map((text) => LinkMessages.fromRelay(text));
  }

  /** The text of each message of the relay, in their order. */
  get texts(): readonly string[] {
    return this.client.texts;
  }

  /** Resolves when the link has closed. */
  get closed(): Promise<ClientClose> {
    return this.client.closed;
  }

  /** The request message with this index, from 0. Waits for it. */
  request(index: number): Promise<RequestMessage> {
    return Poll.until(`request message ${index + 1}`, () => this.messages.filter((message): message is RequestMessage => message?.type === "request")[index]);
  }

  /** The timing message of the request `id`. Waits for it. */
  timing(id: number): Promise<TimingMessage> {
    return Poll.until(`the timing of request ${id}`, () =>
      this.messages.find((message): message is TimingMessage => message?.type === "timing" && message.id === id),
    );
  }

  /** Sends a message as the laptop part, or a text that is not a message. */
  send(message: Parameters<typeof LinkMessages.text>[0] | string): void {
    this.client.send(typeof message === "string" ? message : LinkMessages.text(message));
  }

  /** Starts the close handshake. */
  close(): void {
    this.client.close(1000);
  }
}
