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
 * the commands of a method until the test lets them go, make them fail, or
 * give their result itself. It can also hold the reply of the browser to a
 * command that the browser got. It can also refuse an attach. It records the
 * events and the detaches of the real debugger, and counts the reads of
 * streamed data: see `dataReads()`. Neither changes what the page sends or
 * receives.
 */
export class DebuggerProbe {
  /** The commands that were sent, in their order. */
  readonly commands: CdpMessage[] = [];
  /** The reason of each detach of the real debugger, in their order. */
  readonly detaches: string[] = [];
  /** The time of each call of `attach()`, from `performance.now()`, also of the calls that the probe refused. */
  readonly attaches: number[] = [];
  /** The commands that have their result or their error. */
  private readonly settled: CdpMessage[] = [];
  /** The commands that the browser replied to, also when the probe holds the reply. */
  private readonly replied: CdpMessage[] = [];
  /** The events of the debugger, in their order. */
  private readonly events: CdpMessage[] = [];
  /** The number of reads of the data of the `Network.dataReceived` events, by request ID. See `dataReads()`. */
  private readonly dataReadCounts = new Map<string, number>();
  /** Give this to the code under test instead of the real debugger. */
  readonly debugger: Debugger;
  /** The release of the held commands, by method. */
  private readonly held = new Map<string, Promise<void>>();
  /** The releases of the next held commands, by method, in their order. See `holdNext()`. */
  private readonly nextHeld = new Map<string, Promise<void>[]>();
  /** The release of the replies of the browser, by method. See `holdReply()`. */
  private readonly heldReplies = new Map<string, Promise<void>>();
  /** The number of next commands that fail, by method. */
  private readonly failures = new Map<string, number>();
  /** The result of each command, by method, that the probe gives in the place of the browser. See `giveResult()`. */
  private readonly results = new Map<string, object>();
  /** The number of next calls of `attach()` that the probe refuses. */
  private refusedAttaches = 0;

  constructor(private readonly target: Debugger) {
    target.on("message", (_event, method: string, params: unknown) => this.events.push(this.received(method, params)));
    target.on("detach", (_event, reason: string) => this.detaches.push(reason));
    this.debugger = new Proxy(target, {
      get: (object, property) => {
        if (property === "sendCommand") return (method: string, params?: object) => this.send(method, params);
        if (property === "attach") return () => this.attach();
        const value: unknown = Reflect.get(object, property);
        return typeof value === "function" ? value.bind(object) : value;
      },
    });
  }

  /** Holds each command with this method until `release` resolves. Then sends it. */
  hold(method: string, release: Promise<void>): void {
    this.held.set(method, release);
  }

  /**
   * Sends each command with this method to the browser at once, but holds the
   * reply of the browser, its result or its error, until `release` resolves,
   * as a browser whose reply comes late. Thus the browser acts on the command
   * before the code under test has its reply: for example, it streams a
   * response body. `hold()` holds a command before the browser gets it.
   */
  holdReply(method: string, release: Promise<void>): void {
    this.heldReplies.set(method, release);
  }

  /**
   * Holds only the next command with this method until `release` resolves.
   * Then sends it. Each call holds one more command, with its own release, in
   * the order of the calls. Such a command does not wait for the release of
   * `hold()`. When `release` rejects, the probe does not send the command,
   * and the command fails with that error.
   */
  holdNext(method: string, release: Promise<void>): void {
    this.nextHeld.set(method, [...(this.nextHeld.get(method) ?? []), release]);
  }

  /** Makes the next `count` commands with this method fail, as when the browser refuses them. The probe does not send them. */
  fail(method: string, count = Number.POSITIVE_INFINITY): void {
    this.failures.set(method, count);
  }

  /**
   * Makes only the next command with this method fail with `error`, as when
   * the browser refuses it with this error: see `holdNext()`. The probe does
   * not send it.
   */
  refuseNext(method: string, error: Error): void {
    const refused = Promise.reject(error);
    // The probe waits for the release only when the code under test sends the command.
    refused.catch(() => {});
    this.holdNext(method, refused);
  }

  /**
   * Gives `result` for each command with this method, as a browser whose
   * result has other fields, for example no body. The probe does not send
   * the commands.
   */
  giveResult(method: string, result: object): void {
    this.results.set(method, result);
  }

  /** Makes the next `count` calls of `attach()` throw, as when another debugger is attached to the page. */
  refuseAttach(count: number): void {
    this.refusedAttaches = count;
  }

  /** Waits until the command with this method, for this request, has its result or its error. */
  waitForSettled(method: string, requestId: string): Promise<CdpMessage> {
    return DebuggerProbe.waitFor(`settled ${method} command for request ${requestId}`, this.settled, method, requestId);
  }

  /** Waits until the browser has replied to the command with this method, for this request, also when the probe holds the reply. */
  waitForReply(method: string, requestId: string): Promise<CdpMessage> {
    return DebuggerProbe.waitFor(`reply to the ${method} command for request ${requestId}`, this.replied, method, requestId);
  }

  /** Waits until `count` commands with this method have their result or their error. */
  async waitForCommands(method: string, count: number): Promise<void> {
    await Poll.until(`${count} settled ${method} commands`, () =>
      this.settled.filter((command) => command.method === method).length >= count ? true : undefined,
    );
  }

  /** Waits for the first event that matches. */
  waitForEvent(what: string, matches: (event: CdpMessage) => boolean): Promise<CdpMessage> {
    return Poll.until(what, () => this.events.find(matches));
  }

  /**
   * The number of reads of the field `data` of the `Network.dataReceived`
   * events of this request, by the code under test. The browser gives this
   * field, in base64, only while it streams the body. Code must read the
   * field before it can decode it.
   */
  dataReads(requestId: string): number {
    return this.dataReadCounts.get(requestId) ?? 0;
  }

  private attach(): void {
    this.attaches.push(performance.now());
    if (this.refusedAttaches > 0) {
      this.refusedAttaches -= 1;
      throw new Error("The test refused the attach.");
    }
    this.target.attach();
  }

  private async send(method: string, params: object | undefined): Promise<unknown> {
    const command = DebuggerProbe.message(method, params);
    this.commands.push(command);
    try {
      await (this.nextHeld.get(method)?.shift() ?? this.held.get(method));
      const failures = this.failures.get(method) ?? 0;
      if (failures > 0) {
        this.failures.set(method, failures - 1);
        throw new Error(`The test made ${method} fail.`);
      }
      const result = this.results.get(method);
      if (result !== undefined) return result;
      const reply: Promise<unknown> = this.target.sendCommand(method, params);
      const release = (): Promise<void> | undefined => {
        this.replied.push(command);
        return this.heldReplies.get(method);
      };
      await reply.then(release, release);
      return await reply;
    } finally {
      this.settled.push(command);
    }
  }

  /**
   * The message of an event, as the probe records it. In a
   * `Network.dataReceived` event with the field `data`, the probe makes the
   * field count each read, and give the same data: see `dataReads()`. The
   * code under test gets this event. The message has a copy of the event from
   * before the change, so a read by the test does not count.
   */
  private received(method: string, params: unknown): CdpMessage {
    const message = DebuggerProbe.message(method, params);
    const { requestId } = message;
    if (method !== "Network.dataReceived" || requestId === undefined || typeof params !== "object" || params === null || !("data" in params)) return message;
    const { data } = params;
    const copy = { ...params };
    Object.defineProperty(params, "data", {
      enumerable: true,
      get: () => {
        this.dataReadCounts.set(requestId, this.dataReads(requestId) + 1);
        return data;
      },
    });
    return { ...message, params: copy };
  }

  private static waitFor(what: string, commands: readonly CdpMessage[], method: string, requestId: string): Promise<CdpMessage> {
    return Poll.until(what, () => commands.find((command) => command.method === method && command.requestId === requestId));
  }

  private static message(method: string, params: unknown): CdpMessage {
    const requestId = typeof params === "object" && params !== null && "requestId" in params ? params.requestId : undefined;
    return { method, params, requestId: typeof requestId === "string" ? requestId : undefined };
  }
}
