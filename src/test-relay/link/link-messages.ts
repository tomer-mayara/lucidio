/** The laptop part sends the link key in its first message (plan of Phase 0 task 6, rule 2). */
interface HelloMessage {
  readonly type: "hello";
  readonly key: string;
}

/** The reply of the laptop part to the request with the number `id` (plan, rule 1). */
export interface ReplyMessage {
  readonly type: "reply";
  readonly id: number;
  /** A final HTTP status: 200 to 599. */
  readonly status: number;
  /** The media type of the body. A reply with no body has none. */
  readonly contentType?: string;
  /** The body as text. Empty when the reply has no body. */
  readonly body: string;
}

/** The relay accepted the link key. Only then does the relay send requests on the link. */
interface LinkedMessage {
  readonly type: "linked";
}

/**
 * An HTTP request that came to the relay (plan, rule 1). It has the names of
 * the headers, and no header value.
 */
export interface RequestMessage {
  readonly type: "request";
  /** The number that the relay gave to the request: 1 for the first request after the start of the relay. */
  readonly id: number;
  /** The HTTP method, for example `POST`. */
  readonly httpMethod: string;
  /** The path of the address, with no query, for example `/mcp`. */
  readonly path: string;
  /** The names of the headers, in lower case. */
  readonly headerNames: readonly string[];
  /** The body as text. Empty when the request has no body. */
  readonly body: string;
}

/**
 * The times of the relay for the request with the number `id` (plan, rules 1
 * and 7). The relay sends them after the reply went out.
 */
export interface TimingMessage {
  readonly type: "timing";
  readonly id: number;
  /** When the relay had the whole request, in UTC with milliseconds. */
  readonly relayIn: string;
  /** When the relay had written the reply, in UTC with milliseconds. */
  readonly relayOut: string;
  /** The time from `relayIn` to `relayOut` in ms, on the monotonic clock of the relay. */
  readonly relayMs: number;
}

/** A message from the laptop part to the relay. */
export type LaptopMessage = HelloMessage | ReplyMessage;

/** A message from the relay to the laptop part. */
export type RelayMessage = LinkedMessage | RequestMessage | TimingMessage;

/** The fields of a JSON object that came on the link, before the checks. */
type Fields = Readonly<Record<string, unknown>>;

/**
 * The messages on the link between the relay and the laptop part (plan of
 * Phase 0 task 6, rules 1 and 2). The laptop part opens a WebSocket to the
 * path `/link` of the relay. Each message is one text message with one JSON
 * object, and `type` names the message. The first message of the laptop part
 * is `hello`, with the link key. The key is never in the address.
 *
 * Each side reads each message as unknown data, and checks each field before
 * it uses the message.
 */
export class LinkMessages {
  /** The path of the link on the relay. */
  static readonly path = "/link";
  /** The status code of the close frame when the relay refuses a link: 1008, "policy violation" (RFC 6455, section 7.4.1). */
  static readonly refusedCode = 1008;

  /** The text of the message on the link. */
  static text(message: LaptopMessage | RelayMessage): string {
    return JSON.stringify(message);
  }

  /** A duration in ms, to 0.001 ms, as the timing message and the call record give it. */
  static duration(milliseconds: number): number {
    return Math.round(milliseconds * 1000) / 1000;
  }

  /** The message of the laptop part in the text, or undefined when the text is not one. */
  static fromLaptop(text: string): LaptopMessage | undefined {
    const fields = LinkMessages.fields(text);
    if (fields?.type === "hello") return typeof fields.key === "string" ? { type: "hello", key: fields.key } : undefined;
    if (fields?.type === "reply") return LinkMessages.reply(fields);
    return undefined;
  }

  /** The message of the relay in the text, or undefined when the text is not one. */
  static fromRelay(text: string): RelayMessage | undefined {
    const fields = LinkMessages.fields(text);
    if (fields?.type === "linked") return { type: "linked" };
    if (fields?.type === "request") return LinkMessages.request(fields);
    if (fields?.type === "timing") return LinkMessages.timing(fields);
    return undefined;
  }

  private static reply({ id, status, contentType, body }: Fields): ReplyMessage | undefined {
    if (!LinkMessages.isId(id) || !LinkMessages.isFinalStatus(status) || typeof body !== "string") return undefined;
    if (contentType === undefined) return { type: "reply", id, status, body };
    // A media type with a line end would add a header to the reply of the relay.
    return typeof contentType === "string" && /^[\x20-\x7e]+$/.test(contentType) ? { type: "reply", id, status, contentType, body } : undefined;
  }

  private static request({ id, httpMethod, path, headerNames, body }: Fields): RequestMessage | undefined {
    if (!LinkMessages.isId(id) || typeof httpMethod !== "string" || httpMethod === "" || typeof path !== "string" || !path.startsWith("/")) return undefined;
    return LinkMessages.isTexts(headerNames) && typeof body === "string" ? { type: "request", id, httpMethod, path, headerNames, body } : undefined;
  }

  private static timing({ id, relayIn, relayOut, relayMs }: Fields): TimingMessage | undefined {
    if (!LinkMessages.isId(id) || typeof relayIn !== "string" || typeof relayOut !== "string") return undefined;
    return typeof relayMs === "number" && Number.isFinite(relayMs) && relayMs >= 0 ? { type: "timing", id, relayIn, relayOut, relayMs } : undefined;
  }

  /** The fields of the JSON object in the text, or undefined when the text is not a JSON object. */
  private static fields(text: string): Fields | undefined {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return undefined;
    }
    return LinkMessages.isFields(value) ? value : undefined;
  }

  private static isFields(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  private static isTexts(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
  }

  /** A request number: an integer from 1. */
  private static isId(value: unknown): value is number {
    return Number.isSafeInteger(value) && Number(value) > 0;
  }

  /** The status of a final HTTP response: an integer from 200 to 599. */
  private static isFinalStatus(value: unknown): value is number {
    return Number.isInteger(value) && Number(value) >= 200 && Number(value) <= 599;
  }
}
