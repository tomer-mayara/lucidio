import type { McpEra } from "../tool-server/mcp-exchange.ts";

/**
 * One line of a call record (plan of Phase 0 task 6, rule 7). The laptop part
 * writes one JSON object for each line, in the order of the events. `kind`
 * names the line.
 *
 * Each time is in UTC, with milliseconds: `YYYY-MM-DDTHH:mm:ss.sssZ`. Each
 * duration is a number of milliseconds, to 0.001 ms. `id` is the number that
 * the relay gave to the request. It is not an ID of the AI product.
 */
export type CallLine = LinkLine | RequestLine | ReplyLine | TimingLine;

/** What occurred to the link: the relay accepted the link key, the link closed, or the relay refused the link. */
export type LinkEvent = "opened" | "closed" | "refused";

/** The link opened, closed or was refused. */
interface LinkLine {
  readonly kind: "link";
  readonly time: string;
  readonly event: LinkEvent;
}

/** A request came from the relay. */
export interface RequestLine {
  readonly kind: "request";
  readonly id: number;
  /** When the request came to the laptop part. */
  readonly laptopIn: string;
  readonly httpMethod: string;
  /** The path of the address, with no query. */
  readonly path: string;
  /** The names of the headers, in lower case. The relay sends no header value (rule 1). */
  readonly headerNames: readonly string[];
  /** The MCP version family of the request (plan, rule 5). */
  readonly era: McpEra;
  /** The JSON-RPC method, when the body has one. */
  readonly method?: string;
  /** The tool of a `tools/call`, when the body names one. */
  readonly tool?: string;
  /**
   * The body after the data rules of rule 8: the location has only the names
   * of its fields, and the IDs and the tokens have placeholders. See
   * `BodyRedaction`.
   */
  readonly body: string;
}

/** The laptop part sent the reply. */
export interface ReplyLine {
  readonly kind: "reply";
  readonly id: number;
  /** When the laptop part sent the reply. */
  readonly laptopOut: string;
  readonly status: number;
  /** The body of the reply after the data rules of rule 8, as in the request line. */
  readonly body: string;
}

/** The times of the relay came. The relay sends them after the reply went out. */
export interface TimingLine {
  readonly kind: "timing";
  readonly id: number;
  /** When the relay had the whole request, on the clock of the relay. */
  readonly relayIn: string;
  /** When the relay had written the reply, on the clock of the relay. */
  readonly relayOut: string;
  /** `relayOut` minus `relayIn`, on the monotonic clock of the relay. */
  readonly relayMs: number;
  /** `laptopOut` minus `laptopIn`, on the monotonic clock of the laptop part. */
  readonly toolMs: number;
  /** The time that the relay and the link add: `relayMs` minus `toolMs`. */
  readonly addedMs: number;
}

/** Takes the lines of a call record, for example to write them to a file. */
export interface CallSink {
  write(line: CallLine): void;
}
