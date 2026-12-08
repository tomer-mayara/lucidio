import type { BufferedFile } from "./buffered-event-log.ts";
import type { ExportResult, LogBatch, OtelDestination, OtlpLogExporter } from "./otlp-log-exporter.ts";
import { RecordText } from "./record-text.ts";

/** The send buffer, as the sender uses it: `BufferedEventLog`. */
export interface SendBuffer {
  /** Calls `follower` each time that the buffer closes a full line file. It calls it in a write, so the follower returns at once. */
  whenFileCloses(follower: () => void): void;
  /** Closes the open line file, when a file is open. */
  closeOpenFile(): void;
  /** The oldest closed line file, with its complete lines, or undefined when the buffer has none. */
  oldestClosedFile(): BufferedFile | undefined;
  /**
   * Deletes the first `count` lines of a closed line file, after OTEL
   * accepted them, or refused them for good. By default, each line: then the
   * file goes. Else the other lines stay in their order.
   */
  remove(file: BufferedFile, count?: number): void;
  /** Writes a gap line `refused-by-otel`: OTEL refused `lostLines` lines, and `lastLine` is the last line of the refused request. */
  writeRefusedGap(lostLines: number, lastLine: string): void;
}

/**
 * The parts of a file that the sender sends one by one, after OTEL refused a
 * request of the file with 400 or 413 (rule 11).
 */
interface FileParts {
  /** The name of the file. */
  readonly name: string;
  /**
   * The line count of each part that waits, the next part last. The next part
   * starts at the first line of the file, because the sender deletes the
   * lines of each part that OTEL accepted.
   */
  readonly counts: number[];
}

/** What the sender uses of the current policy, as plain values. */
interface SenderPolicy {
  /** The OTEL settings. */
  readonly destination: OtelDestination;
  /** The text setting, `records.text`: false when the policy turns off the text (rule 7). */
  readonly text: boolean;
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
 * - **No text (P12).** When the current policy turns off the text, it
 *   removes the text from each line of a request, as rule 7 tells. Thus a
 *   line from before the policy, or from a policy that kept the text, goes
 *   with no text. The lines in the buffer do not change, and rule 11 counts
 *   them as they are. A request keeps the text setting of the policy at its
 *   start, also when a new policy comes before the answer.
 * - **The answers (rule 11).** See `ExportResult`. Each request has a time
 *   limit of 30 seconds. After no answer, it waits 1, 2, 4 … seconds, up to
 *   5 minutes, each wait with a random part of up to 20 %, or the time of
 *   `Retry-After`. While the transport says that the laptop is offline, it
 *   does not try. After a stop answer, it keeps the file, and sends nothing
 *   until a new policy or a new start of the app, with one console error.
 * - **Refused records (rule 11).** After a partial success, it deletes the
 *   lines of the request, and writes a gap line `refused-by-otel` with the
 *   count. After 400 or 413, it does not send the request again: it cuts
 *   the lines in two halves, and sends each half as a new request, the
 *   first half first. When OTEL accepts a half, the buffer deletes its
 *   lines. A single line that OTEL still refuses goes away with a gap line
 *   `refused-by-otel` only when OTEL accepted a request after the current
 *   policy came, and fewer than 10 lines went away since OTEL last accepted
 *   a request. Else the sender keeps the line, and stops as after 401. A
 *   partial success that refuses each record is not an accepted request
 *   for this rule. When each refused line is a gap line `refused-by-otel`,
 *   the sender writes no gap line, but one console error. Thus a refused
 *   gap line starts no loop.
 * - **Quit.** `stop()` stops the request in progress at once, and does not
 *   wait for the network. Then the sender sends nothing, deletes nothing and
 *   writes no gap line. Thus OTEL can get the lines of that request again at
 *   the next start.
 *
 * A console error names only the status and the host of the address, never
 * its path or its query, a header value, or the body of the answer (rule 12).
 */
export class OtelSender {
  /** The most lines that go away after 400 or 413 since OTEL last accepted a request (rule 11). */
  private static readonly mostRefusedLines = 10;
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

  /** The OTEL settings and the text setting of the policy, or undefined until the app has a policy. Private with `#`, so that an inspection does not show the headers. */
  #policy: SenderPolicy | undefined;
  /** `new` until `start()`, and `ended` after `stop()`. */
  private state: "new" | "running" | "ended" = "new";
  /** True after a stop answer or an error of the buffer, until the next policy. */
  private halted = false;
  /** The number of policies that the sender got. A result of a request to an earlier policy does not stop the sender. */
  private policies = 0;
  /** The number of tries with no success since the last success. */
  private failures = 0;
  /** True when OTEL accepted a request after the current policy came. */
  private acceptedWithPolicy = false;
  /** The number of single lines that went away after 400 or 413 since OTEL last accepted a request. */
  private refusedLines = 0;
  /** The parts of the oldest file after a refusal, or undefined when the sender sends the whole file. */
  private parts: FileParts | undefined;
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
   * Sends to `destination` from now: the OTEL settings of a new policy.
   * `text` is the text setting of the policy, `records.text`. When it is
   * false, each next request has no text, also the lines from before the
   * policy (P12). A new policy ends a stop and a wait: the sender tries
   * again at once, with the whole oldest file.
   */
  use(destination: OtelDestination, text: boolean): void {
    if (this.state === "ended") return;
    this.#policy = { destination, text };
    this.policies += 1;
    this.halted = false;
    this.failures = 0;
    this.acceptedWithPolicy = false;
    this.parts = undefined;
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
    return this.state === "running" && !this.halted && this.#policy !== undefined && this.request === undefined && this.cancelWait === undefined;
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
      // The settings of the policy at the start of the request. A new policy during the request does not change them.
      const policy = this.#policy;
      if (policy === undefined) return;
      const { destination } = policy;
      if (!this.exporter.canReach(destination)) {
        this.wait(this.sendIntervalMs);
        return;
      }
      const file = this.useBuffer(() => this.buffer.oldestClosedFile());
      if (file === undefined) return;
      if (file.lines.length === 0) {
        if (!this.removeLines(file, 0)) return;
        continue;
      }
      const lines = this.nextLines(file);
      const policies = this.policies;
      // When the policy turns off the text, only the request loses it. Rule 11 deletes, cuts and counts the lines of the buffer as they are.
      const result = await this.send(destination, { ...file, lines: policy.text ? lines : lines.map((line) => RecordText.removedFromLine(line)) });
      if (this.state === "ended") return;
      // A new policy came during the request: try again at once with it, also after a stop or no answer.
      const samePolicy = policies === this.policies;
      if (!samePolicy && result.kind !== "accepted") continue;
      if (!this.accept(result, file, lines, destination, samePolicy)) return;
    }
  }

  /** The lines of the next request of the file: its next part after a refusal, or all its lines. */
  private nextLines(file: BufferedFile): readonly string[] {
    const count = this.parts?.name === file.name ? this.parts.counts.at(-1) : undefined;
    if (count === undefined || count > file.lines.length) {
      this.parts = undefined;
      return file.lines;
    }
    return file.lines.slice(0, count);
  }

  /** Sends the lines of one request, with the time limit. */
  private async send(destination: OtelDestination, batch: LogBatch): Promise<ExportResult> {
    const request = new AbortController();
    this.request = request;
    const endTimeLimit = this.clock.after(OtelSender.timeLimitMs, () => request.abort());
    try {
      return await this.exporter.export(destination, batch, request.signal);
    } finally {
      endTimeLimit();
      this.request = undefined;
    }
  }

  /**
   * Does what the result of the request of `lines`, the first lines of
   * `file`, tells. `samePolicy` is false when a new policy came during the
   * request. Returns true when the sender can send again at once.
   */
  private accept(result: ExportResult, file: BufferedFile, lines: readonly string[], destination: OtelDestination, samePolicy: boolean): boolean {
    switch (result.kind) {
      case "accepted":
        return this.accepted(file, lines, result.refusedRecords, destination, samePolicy);
      case "try-again":
        this.failures += 1;
        this.wait(this.waitMs(result.retryAfterMs));
        return false;
      case "refused":
        return this.refused(file, lines, result.status, destination);
      case "stop":
        this.halt(`Lucidio stopped sending the records to OTEL at ${OtelSender.hostOf(destination)}, because OTEL answered ${result.status}.`);
        return false;
    }
  }

  /**
   * OTEL accepted the request: deletes its lines, and writes a gap line for
   * the records that OTEL refused in a partial success. When a new policy
   * came during the request, OTEL at the old address accepted it. Then OTEL
   * at the new address must still accept a request before a single refused
   * line can go away. A partial success that refuses each record of the
   * request is not an accepted request for rule 11: OTEL kept no record, so
   * a single refused line still cannot go away, and the count of the lines
   * that went away does not start again.
   */
  private accepted(file: BufferedFile, lines: readonly string[], refusedRecords: number, destination: OtelDestination, samePolicy: boolean): boolean {
    if (!this.removeLines(file, lines.length)) return false;
    this.failures = 0;
    if (refusedRecords < lines.length) {
      if (samePolicy) this.acceptedWithPolicy = true;
      this.refusedLines = 0;
    }
    return refusedRecords === 0 || this.writeRefusedGap(refusedRecords, lines, destination);
  }

  /**
   * OTEL refused the request with 400 or 413, and the request must not go
   * again: sends its two halves, or lets a single line go away with a gap
   * line. Keeps a single line, and stops, when OTEL accepted no request with
   * the current policy, or after 10 lines since OTEL last accepted a request.
   */
  private refused(file: BufferedFile, lines: readonly string[], status: number, destination: OtelDestination): boolean {
    if (lines.length > 1) {
      this.cut(file, lines.length);
      return true;
    }
    if (!this.acceptedWithPolicy || this.refusedLines >= OtelSender.mostRefusedLines) {
      this.halt(`Lucidio stopped sending the records to OTEL at ${OtelSender.hostOf(destination)}, because OTEL answered ${status} to one line.`);
      return false;
    }
    if (!this.removeLines(file, 1)) return false;
    this.refusedLines += 1;
    return this.writeRefusedGap(1, lines, destination);
  }

  /** Cuts the next part of the file, of `count` lines, in two halves. The first half goes first. */
  private cut(file: BufferedFile, count: number): void {
    const counts = this.parts?.name === file.name ? this.parts.counts : [];
    counts.pop();
    const first = Math.ceil(count / 2);
    counts.push(count - first, first);
    this.parts = { name: file.name, counts };
  }

  /**
   * Writes the gap line `refused-by-otel` of `count` refused records of the
   * request of `lines`. When each of these lines is a gap line
   * `refused-by-otel`, writes one console error in its place.
   */
  private writeRefusedGap(count: number, lines: readonly string[], destination: OtelDestination): boolean {
    if (lines.every((line) => OtelSender.isRefusedGap(line))) {
      this.reportError(
        `OTEL at ${OtelSender.hostOf(destination)} refused ${count} gap lines refused-by-otel. Lucidio does not send them again, and writes no gap line for them.`,
      );
      return true;
    }
    const lastLine = lines.at(-1) ?? "";
    return (
      this.useBuffer(() => {
        this.buffer.writeRefusedGap(count, lastLine);
        return true;
      }) ?? false
    );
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

  /** Deletes the first `count` lines of the file from the buffer, and ends the part of these lines. Returns false after an error of the buffer. */
  private removeLines(file: BufferedFile, count: number): boolean {
    const removed =
      this.useBuffer(() => {
        this.buffer.remove(file, count);
        return true;
      }) ?? false;
    if (removed) this.parts?.counts.pop();
    if (this.parts?.counts.length === 0) this.parts = undefined;
    return removed;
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

  /** The host of the address, for a console error: never its path or its query, which can have a key (rule 12). */
  private static hostOf(destination: OtelDestination): string {
    return URL.parse(destination.logsEndpoint)?.host ?? "the address of the policy";
  }

  /** True when the line is a gap line `refused-by-otel`. */
  private static isRefusedGap(line: string): boolean {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      return false;
    }
    return typeof value === "object" && value !== null && "type" in value && value.type === "gap" && "reason" in value && value.reason === "refused-by-otel";
  }
}
