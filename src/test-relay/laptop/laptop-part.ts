import type { CallRecorder, LaptopMoment } from "../call-record/call-recorder.ts";
import type { RequestMessage, TimingMessage } from "../link/link-messages.ts";
import type { McpAnswer, McpHttpRequest } from "../tool-server/mcp-exchange.ts";
import type { LinkReply, RelayLinkListener } from "./relay-link.ts";

/** The test MCP server, as the laptop part uses it: `TestToolServer`, or a fake in a test. */
export interface ToolServer {
  answer(request: McpHttpRequest): McpAnswer;
}

/** The clock of the laptop part: the time of the day, and a monotonic clock for the durations. */
export interface LaptopClock {
  now(): LaptopMoment;
}

/** The clocks of the computer: the time of the day, and `performance.now()`, which is monotonic. */
export class SystemClock implements LaptopClock {
  now(): LaptopMoment {
    return { time: new Date(), clock: performance.now() };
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
 */
export class LaptopPart implements RelayLinkListener {
  constructor(
    private readonly server: ToolServer,
    private readonly recorder: CallRecorder,
    private readonly clock: LaptopClock,
  ) {}

  linked(): void {
    this.recorder.link("opened", this.clock.now().time);
  }

  request(request: RequestMessage, reply: (reply: LinkReply) => void): void {
    const laptopIn = this.clock.now();
    const { httpMethod, path, headerNames, body } = request;
    const answer = this.server.answer({ httpMethod, path, headerNames, body });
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
}
