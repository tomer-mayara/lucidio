import type { Debugger } from "electron";
import { Poll } from "./poll.ts";

/** A CDP command or event, as the probe saw it. */
export interface CdpMessage {
  readonly method: string;
  readonly params: unknown;
  /** The `requestId` parameter, when the message has one. */
  readonly requestId: string | undefined;
}

/**
 * Wraps the real debugger of a page for a test. The wrapper sends each
 * command to the real debugger, and the probe records it. The probe can hold
 * the commands of one method until the test lets them go. It also records
 * the events of the real debugger.
 */
export class DebuggerProbe {
  /** The commands that were sent, in their order. */
  readonly commands: CdpMessage[] = [];
  /** The commands that have their result or their error. */
  private readonly settled: CdpMessage[] = [];
  /** The events of the debugger, in their order. */
  private readonly events: CdpMessage[] = [];
  /** Give this to the code under test instead of the real debugger. */
  readonly debugger: Debugger;
  private held: { method: string; release: Promise<void> } | undefined;

  constructor(private readonly target: Debugger) {
    target.on("message", (_event, method: string, params: unknown) => this.events.push(DebuggerProbe.message(method, params)));
    this.debugger = new Proxy(target, {
      get: (object, property) => {
        if (property === "sendCommand") return (method: string, params?: object) => this.send(method, params);
        const value: unknown = Reflect.get(object, property);
        return typeof value === "function" ? value.bind(object) : value;
      },
    });
  }

  /** Holds each command with this method until `release` resolves. */
  hold(method: string, release: Promise<void>): void {
    this.held = { method, release };
  }

  /** Waits until the command with this method, for this request, has its result or its error. */
  waitForSettled(method: string, requestId: string): Promise<CdpMessage> {
    return Poll.until(`settled ${method} command for request ${requestId}`, () =>
      this.settled.find((command) => command.method === method && command.requestId === requestId),
    );
  }

  /** Waits for the first event that matches. */
  waitForEvent(what: string, matches: (event: CdpMessage) => boolean): Promise<CdpMessage> {
    return Poll.until(what, () => this.events.find(matches));
  }

  private async send(method: string, params: object | undefined): Promise<unknown> {
    const command = DebuggerProbe.message(method, params);
    this.commands.push(command);
    if (this.held?.method === method) await this.held.release;
    try {
      const result: unknown = await this.target.sendCommand(method, params);
      return result;
    } finally {
      this.settled.push(command);
    }
  }

  private static message(method: string, params: unknown): CdpMessage {
    const requestId = typeof params === "object" && params !== null && "requestId" in params ? params.requestId : undefined;
    return { method, params, requestId: typeof requestId === "string" ? requestId : undefined };
  }
}
