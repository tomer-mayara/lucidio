import { LinkMessages, type RequestMessage, type TimingMessage } from "../link/link-messages.ts";
import type { McpReading } from "../tool-server/mcp-exchange.ts";
import type { BodyRedaction } from "./body-redaction.ts";
import type { CallSink, LinkEvent } from "./call-line.ts";

/**
 * A moment on the laptop: the time of the day for the lines, and the time of
 * a monotonic clock in ms for the durations, for example `performance.now()`.
 */
export interface LaptopMoment {
  readonly time: Date;
  readonly clock: number;
}

/** A request of the relay that the laptop part answered. */
export interface AnsweredCall {
  readonly request: RequestMessage;
  /** What the tool server found in the request. */
  readonly reading: McpReading;
  /** The reply that the laptop part sent. */
  readonly reply: { readonly status: number; readonly body: string };
  /** When the request came to the laptop part. */
  readonly laptopIn: LaptopMoment;
  /** When the laptop part sent the reply. */
  readonly laptopOut: LaptopMoment;
}

/**
 * Makes the lines of the call record, and gives them to the sink (plan of
 * Phase 0 task 6, rule 7). It has no input or output: the laptop part gives
 * the moments and the messages.
 *
 * A call gives a request line and a reply line. The timing line of the call
 * comes later, when the times of the relay come. Each duration uses one
 * clock: `toolMs` the monotonic clock of the laptop part, and `relayMs` the
 * monotonic clock of the relay. Thus the clocks of the relay and the laptop
 * need not agree, and a change of the clock of the day does not change a
 * duration.
 *
 * Each request body and each reply body goes to the record after the data
 * rules of rule 8: see `BodyRedaction`. One `BodyRedaction` serves all lines,
 * so a value gets the same placeholder in each line of the record.
 */
export class CallRecorder {
  /** The time of the tool in ms, for each call that has no timing line yet. */
  private readonly toolTimes = new Map<number, number>();

  constructor(
    private readonly sink: CallSink,
    private readonly bodies: BodyRedaction,
  ) {}

  /** Writes a link line. */
  link(event: LinkEvent, time: Date): void {
    this.sink.write({ kind: "link", time: time.toISOString(), event });
  }

  /**
   * Writes the request line and the reply line of a call, with the bodies
   * after the data rules, and keeps the time of the tool until the timing
   * comes.
   */
  call({ request, reading, reply, laptopIn, laptopOut }: AnsweredCall): void {
    const { id, httpMethod, path, headerNames, body } = request;
    const { era, method, tool } = reading;
    const names = { ...(method === undefined ? {} : { method }), ...(tool === undefined ? {} : { tool }) };
    this.sink.write({ kind: "request", id, laptopIn: laptopIn.time.toISOString(), httpMethod, path, headerNames, era, ...names, body: this.bodies.body(body) });
    this.sink.write({ kind: "reply", id, laptopOut: laptopOut.time.toISOString(), status: reply.status, body: this.bodies.body(reply.body) });
    this.toolTimes.set(id, LinkMessages.duration(laptopOut.clock - laptopIn.clock));
  }

  /**
   * Writes the timing line of a call: the times of the relay, the time of
   * the tool, and the time that the relay and the link added. Writes nothing
   * for a request that the laptop part did not answer, or that has a timing
   * line. The relay sends the times only on the link that got the request,
   * after the reply. Thus this does not occur on a link that operates
   * correctly.
   */
  timing({ id, relayIn, relayOut, relayMs }: TimingMessage): void {
    const toolMs = this.toolTimes.get(id);
    if (toolMs === undefined) return;
    this.toolTimes.delete(id);
    this.sink.write({ kind: "timing", id, relayIn, relayOut, relayMs, toolMs, addedMs: LinkMessages.duration(relayMs - toolMs) });
  }
}
