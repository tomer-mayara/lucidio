import type { CallRecorder, LaptopMoment } from "../call-record/call-recorder.ts";
import type { RequestMessage, TimingMessage } from "../link/link-messages.ts";
import type { McpAnswer, McpHttpRequest, McpReading } from "../tool-server/mcp-exchange.ts";
import type { LinkReply, RelayLinkListener } from "./relay-link.ts";

/** The test MCP server, as the laptop part uses it: `TestToolServer`, or a fake in a test. */
export interface ToolServer {
  answer(request: McpHttpRequest): McpAnswer;
}

/** The clock of the laptop part: the time of the day, and a monotonic clock for the durations. */
export interface LaptopClock {
  now(): LaptopMoment;
}

/** Takes the console lines of the laptop part. A test keeps the lines. */
export interface LaptopConsole {
  line(text: string): void;
}

/** The clocks of the computer: the time of the day, and `performance.now()`, which is monotonic. */
export class SystemClock implements LaptopClock {
  now(): LaptopMoment {
    return { time: new Date(), clock: performance.now() };
  }
}

/** The error output of the process, the console of `laptop-main.ts`. */
class ErrorOutput implements LaptopConsole {
  line(text: string): void {
    console.error(text);
  }
}

/**
 * The laptop part (plan of Phase 0 task 6, "Design"). It answers each request
 * of the relay with the test MCP server, and gives each event of the link to
 * the call recorder (rule 7).
 *
 * `laptopIn` is the moment when the request comes. `laptopOut` is the moment
 * just before the reply goes on the link. The laptop part writes the lines
 * of a call after the reply went out, so that the call record does not slow
 * the call.
 *
 * When the tool server fails, the laptop part does not stop (plan, item 4).
 * It answers HTTP 500 with the JSON-RPC error -32603, with the JSON-RPC ID of
 * the request when the body has one, else with the ID null. The call record
 * gets the request line and the reply line, as for each call. The request
 * line has the era `none`, and no method and no tool, because the tool
 * server did not read the request. The console gets one line with the
 * number of the request, and with no body and no message of the error,
 * because such a message can have a part of the body.
 */
export class LaptopPart implements RelayLinkListener {
  /** The JSON-RPC error of a request that the tool server failed on: -32603, "internal error" of JSON-RPC 2.0. */
  private static readonly failure = { code: -32603, message: "The test tool server failed." } as const;
  /** What the call record shows of a request that the tool server did not read. */
  private static readonly unread: McpReading = { era: "none", method: undefined, tool: undefined };

  constructor(
    private readonly server: ToolServer,
    private readonly recorder: CallRecorder,
    private readonly clock: LaptopClock,
    /** The console of the laptop part. The default is the error output of the process. */
    private readonly console: LaptopConsole = new ErrorOutput(),
  ) {}

  linked(): void {
    this.recorder.link("opened", this.clock.now().time);
  }

  request(request: RequestMessage, reply: (reply: LinkReply) => void): void {
    const laptopIn = this.clock.now();
    const answer = this.answer(request);
    const laptopOut = this.clock.now();
    reply(answer.reply);
    this.recorder.call({ request, reading: answer.reading, reply: answer.reply, laptopIn, laptopOut });
  }

  timing(timing: TimingMessage): void {
    this.recorder.timing(timing);
  }

  closed(refused: boolean): void {
    this.recorder.link(refused ? "refused" : "closed", this.clock.now().time);
  }

  /** The answer of the tool server, or the answer HTTP 500 when the tool server fails. */
  private answer({ id, httpMethod, path, headerNames, body }: RequestMessage): McpAnswer {
    try {
      return this.server.answer({ httpMethod, path, headerNames, body });
    } catch {
      this.console.line(`The test tool server failed on request ${id}. The laptop part answered HTTP 500 with the JSON-RPC error ${LaptopPart.failure.code}.`);
      const error = JSON.stringify({ jsonrpc: "2.0", id: LaptopPart.requestId(body), error: LaptopPart.failure });
      return { reading: LaptopPart.unread, reply: { status: 500, contentType: "application/json", body: error } };
    }
  }

  /** The JSON-RPC ID in the body: a string or a number. Null when the body is not a JSON object with such an ID. */
  private static requestId(body: string): string | number | null {
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      return null;
    }
    if (typeof message !== "object" || message === null || Array.isArray(message) || !("id" in message)) return null;
    const { id } = message;
    return typeof id === "string" || typeof id === "number" ? id : null;
  }
}
