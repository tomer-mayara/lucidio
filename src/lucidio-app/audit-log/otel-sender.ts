import type { BufferedFile } from "./buffered-event-log.ts";
import type { ExportResult, OtelDestination, OtlpLogExporter } from "./otlp-log-exporter.ts";

/** The send buffer, as the sender uses it: `BufferedEventLog`. */
export interface SendBuffer {
  /** Calls `follower` each time that the buffer closes a full line file. It calls it in a write, so the follower returns at once. */
  whenFileCloses(follower: () => void): void;
  /** Closes the open line file, when a file is open. */
  closeOpenFile(): void;
  /** The oldest closed line file, with its complete lines, or undefined when the buffer has none. */
  oldestClosedFile(): BufferedFile | undefined;
  /** Deletes a closed line file, after OTEL accepted it. */
  remove(file: BufferedFile): void;
}

/** The timers of the sender. A unit test gives a fake clock. */
export interface SenderClock {
  /** Calls `callback` once after `ms` ms. Gives a function that cancels the call. */
  after(ms: number, callback: () => void): () => void;
}

/** The options of the sender. Each option has a default. */
export interface SenderOptions {
  /** The longest wait before the sender tries again, in ms. The default is 5 minutes. A development setting can make it shorter (rule 13). */
  readonly longestWaitMs?: number;
  /** The time between two sends of the open file, in ms. The default is 5 seconds. */
  readonly sendIntervalMs?: number;
  readonly clock?: SenderClock;
  /** A random number from 0 to less than 1, for the random part of each wait. */
  readonly random?: () => number;
}

/** The timers of Node. A timer does not keep the process open. */
class SystemClock implements SenderClock {
  after(ms: number, callback: () => void): () => void {
    const timer = setTimeout(callback, ms).unref();
    return () => clearTimeout(timer);
  }
}

/**
 * Sends the lines of the send buffer to the OTEL of the policy, and deletes
 * the lines that OTEL accepted (plan of the policy file and the OTEL
 * records, rules 5, 8 and 11).
 *
 * - **When.** It sends when the buffer closes a full file. Each 5 seconds,
 *   when it has nothing else to send, it asks the buffer to close the open
 *   file, when that file has lines. Thus a line waits about 5 seconds at
 *   most while OTEL accepts the requests.
 * - **What.** One file in one request, the oldest file first, one request at
 *   a time. Thus the log tool gets the lines in order. A file of an earlier
 *   run goes with the resource of its own run. A file with no complete line
 *   goes without a request.
 * - **No policy (rule 5).** It sends nothing, and the lines stay. When a
 *   policy comes, it sends the lines that the buffer kept.
 * - **The answers (rule 11).** See `ExportResult`. Each request has a time
 *   limit of 30 seconds. After no answer, it waits 1, 2, 4 … seconds, up to
 *   5 minutes, each wait with a random part of up to 20 %, or the time of
 *   `Retry-After`. While the transport says that the laptop is offline, it
 *   does not try. After a stop answer, it keeps the file, and sends nothing
 *   until a new policy or a new start of the app, with one console error.
 * - **Quit.** `stop()` stops the request in progress at once, and does not
 *   wait for the network. Then the sender sends nothing and deletes
 *   nothing. Thus OTEL can get the lines of that request again at the next
 *   start.
 *
 * A console error names only the status and the host of the address, never
 * its path or its query, a header value, or the body of the answer (rule 12).
 */
export class OtelSender {
  /** The time between two sends of the open file, in ms (rule 11). */
  private static readonly sendIntervalMs = 5000;
  /** The time limit of each request, in ms (rule 11). */
  private static readonly timeLimitMs = 30_000;
  /** The first wait after a request with no success, in ms. Also the shortest wait of `Retry-After`. */
  private static readonly firstWaitMs = 1000;
  /** The longest wait, in ms: 5 minutes (rule 11). */
  private static readonly longestWaitMs = 300_000;
  /** The largest random part of a wait: 20 %. */
  private static readonly randomPart = 0.2;

  /** The OTEL settings of the policy, or undefined until the app has a policy. Private with `#`, so that an inspection does not show the headers. */
  #destination: OtelDestination | undefined;
  /** `new` until `start()`, and `ended` after `stop()`. */
  private state: "new" | "running" | "ended" = "new";
  /** True after a stop answer or an error of the buffer, until the next policy. */
  private halted = false;
  /** The number of policies that the sender got. A result of a request to an earlier policy does not stop the sender. */
  private policies = 0;
  /** The number of tries with no success since the last success. */
  private failures = 0;
  /** The request in progress. */
  private request: AbortController | undefined;
  /** Cancels the wait before the next try, while the sender waits. */
  private cancelWait: (() => void) | undefined;
  /** Cancels the next send of the open file. */
  private cancelTick: (() => void) | undefined;
  private readonly longestWaitMs: number;
  private readonly sendIntervalMs: number;
  private readonly clock: SenderClock;
  private readonly random: () => number;

  constructor(
    private readonly buffer: SendBuffer,
    private readonly exporter: Pick<OtlpLogExporter, "export" | "canReach">,
    /** Writes a console error. */
    private readonly reportError: (message: string) => void,
    options: SenderOptions = {},
  ) {
    this.longestWaitMs = options.longestWaitMs ?? OtelSender.longestWaitMs;
    this.sendIntervalMs = options.sendIntervalMs ?? OtelSender.sendIntervalMs;
    this.clock = options.clock ?? new SystemClock();
    this.random = options.random ?? Math.random;
    // The buffer calls the follower in a write of a line: the send starts after the write.
    buffer.whenFileCloses(() => queueMicrotask(() => void this.pump()));
  }

  /** Starts to send: at once the closed files that the buffer has, and then each new file. */
  start(): void {
    if (this.state !== "new") return;
    this.state = "running";
    this.scheduleTick();
    void this.pump();
  }

  /**
   * Sends to `destination` from now: the OTEL settings of a new policy. A
   * new policy ends a stop and a wait: the sender tries again at once.
   */
  use(destination: OtelDestination): void {
    if (this.state === "ended") return;
    this.#destination = destination;
    this.policies += 1;
    this.halted = false;
    this.failures = 0;
    this.endWait();
    void this.pump();
  }

  /** Stops the sender for good, at the quit of the app: it stops the request in progress, and then sends and deletes nothing. */
  stop(): void {
    this.state = "ended";
    this.endWait();
    this.cancelTick?.();
    this.request?.abort();
  }

  /** True when the sender can start a request now: it runs, has a policy, has no stop, and no request or wait is in progress. */
  private get idle(): boolean {
    return this.state === "running" && !this.halted && this.#destination !== undefined && this.request === undefined && this.cancelWait === undefined;
  }

  /** Each send time: when the sender is idle, it closes the open file, and sends it. */
  private scheduleTick(): void {
    this.cancelTick = this.clock.after(this.sendIntervalMs, () => {
      this.scheduleTick();
      if (this.idle && this.closeOpenFile()) void this.pump();
    });
  }

  /** Sends the closed files, oldest first, until the buffer has none, or until a try fails. Only one call sends at a time. */
  private async pump(): Promise<void> {
    while (this.idle) {
      const destination = this.#destination;
      if (destination === undefined) return;
      if (!this.exporter.canReach(destination)) {
        this.wait(this.sendIntervalMs);
        return;
      }
      const file = this.useBuffer(() => this.buffer.oldestClosedFile());
      if (file === undefined) return;
      if (file.lines.length === 0) {
        if (!this.removeFile(file)) return;
        continue;
      }
      const policies = this.policies;
      const result = await this.send(destination, file);
      if (this.state === "ended") return;
      // A new policy came during the request: try again at once with it, also after a stop or no answer.
      if (policies !== this.policies && result.kind !== "accepted") continue;
      if (!this.accept(result, file, destination)) return;
    }
  }

  /** Sends one file, with the time limit. */
  private async send(destination: OtelDestination, file: BufferedFile): Promise<ExportResult> {
    const request = new AbortController();
    this.request = request;
    const endTimeLimit = this.clock.after(OtelSender.timeLimitMs, () => request.abort());
    try {
      return await this.exporter.export(destination, file, request.signal);
    } finally {
      endTimeLimit();
      this.request = undefined;
    }
  }

  /** Does what the result tells. Returns true when the sender can send the next file at once. */
  private accept(result: ExportResult, file: BufferedFile, destination: OtelDestination): boolean {
    const host = URL.parse(destination.logsEndpoint)?.host ?? "the address of the policy";
    switch (result.kind) {
      case "accepted":
        if (!this.removeFile(file)) return false;
        this.failures = 0;
        // Item 6 also writes a gap line refused-by-otel with the count.
        if (result.refusedRecords > 0) {
          this.reportError(`OTEL at ${host} refused ${result.refusedRecords} of the ${file.lines.length} records of a request. Lucidio does not send them again, because OTEL accepted the request.`);
        }
        return true;
      case "try-again":
        this.failures += 1;
        this.wait(this.waitMs(result.retryAfterMs));
        return false;
      // Item 6 cuts the file of a refused request in two halves, sends each half, and writes a gap line refused-by-otel. Until then, the sender stops as after 401.
      case "refused":
      case "stop":
        this.halt(`Lucidio stopped sending the records to OTEL at ${host}, because OTEL answered ${result.status}.`);
        return false;
    }
  }

  /**
   * The wait before the next try: the time of `Retry-After`, from 1 second
   * to the longest wait. With no `Retry-After`, 1, 2, 4 … seconds, up to the
   * longest wait, less a random part of up to 20 %.
   */
  private waitMs(retryAfterMs: number | undefined): number {
    if (retryAfterMs !== undefined) return Math.min(Math.max(retryAfterMs, OtelSender.firstWaitMs), this.longestWaitMs);
    const wait = Math.min(OtelSender.firstWaitMs * 2 ** (this.failures - 1), this.longestWaitMs);
    return wait * (1 - OtelSender.randomPart * this.random());
  }

  /** Waits `ms` ms, and then sends again. */
  private wait(ms: number): void {
    this.cancelWait = this.clock.after(ms, () => {
      this.cancelWait = undefined;
      void this.pump();
    });
  }

  private endWait(): void {
    this.cancelWait?.();
    this.cancelWait = undefined;
  }

  /** Closes the open file of the buffer. Returns false after an error of the buffer. */
  private closeOpenFile(): boolean {
    return (
      this.useBuffer(() => {
        this.buffer.closeOpenFile();
        return true;
      }) ?? false
    );
  }

  /** Deletes the file from the buffer. Returns false after an error of the buffer. */
  private removeFile(file: BufferedFile): boolean {
    return (
      this.useBuffer(() => {
        this.buffer.remove(file);
        return true;
      }) ?? false
    );
  }

  /**
   * The result of an action on the buffer, or undefined when it throws. An
   * error of the buffer stops the sending: the error names only its code,
   * because its message has the path of the file.
   */
  private useBuffer<T>(action: () => T): T | undefined {
    try {
      return action();
    } catch (error) {
      const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "no code";
      this.halt(`Lucidio stopped sending the records to OTEL, because it cannot read or delete a file of the send buffer (${code}).`);
      return undefined;
    }
  }

  /** Stops the sending until the next policy, with one console error. */
  private halt(reason: string): void {
    this.halted = true;
    this.reportError(`${reason} The records stay in the send buffer. Lucidio sends them when the policy file changes, or when the app starts again.`);
  }
}
