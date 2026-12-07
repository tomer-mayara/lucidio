import { McpRequests, type McpClientRequest } from "./mcp-requests.ts";
import type { TestClient } from "./test-client.ts";

/** What the dry run expects: `linked`, a laptop part is linked to the relay, or `unlinked`, no laptop part is linked. */
export type DryRunExpectation = "linked" | "unlinked";

/** Takes the lines of the dry run. The program gives its stdout, and a test keeps the lines. */
export interface DryRunConsole {
  line(text: string): void;
}

/** The choices of one dry run. */
export interface DryRunOptions {
  readonly expectation: DryRunExpectation;
  /** The number of `lookup_record` calls between the two writes: 1 or more. */
  readonly lookups: number;
}

/** The requests of a dry run in their order, in three parts. */
interface DryRunRequests {
  /** The requests of scenario 1 in both MCP versions, and the first write. */
  readonly before: readonly McpClientRequest[];
  /** The `lookup_record` calls between the two writes. The summary gives their times. */
  readonly lookups: readonly McpClientRequest[];
  /** The last write. */
  readonly after: readonly McpClientRequest[];
}

/** What a request of the dry run got, as its line gives it. */
interface Outcome {
  readonly label: string;
  /** The HTTP status of the reply, or the error code when the request got no reply. */
  readonly status: string;
  /** True when the request got its expected status. */
  readonly expected: boolean;
  /** The time from the send to the end of the reply body, or to the error, in ms. */
  readonly ms: number;
}

/**
 * The dry run of item 6 (plan of Phase 0 task 6, "Item 6: the relay on
 * Render"). The test client sends these requests to the relay, each one after
 * the reply of the one before:
 *
 * 1. MCP 2025-11-25: `initialize`, the notification
 *    `notifications/initialized`, `tools/list`, and `lookup_record` for R-1.
 * 2. MCP 2026-07-28: `server/discover`, `tools/list`, and `lookup_record`
 *    for R-1.
 * 3. MCP 2026-07-28: `update_record_status` sets R-1 to `closed`. Then
 *    `lookup_record` for R-1, `lookups` times. Then `update_record_status`
 *    sets R-1 to `open` again. Thus the next dry run starts from the same
 *    state.
 *
 * The requests have only the fake values of `McpRequests`: no token and no
 * secret. The dry run sends each request, also after a request that did not
 * get its expected status. The expected status is 200, or 202 for a
 * notification, with `linked`, and 503 with `unlinked` (plan, rule 3).
 *
 * The dry run writes one line for each request: `<n> <label> <status> <ms>
 * ms`. The label is the JSON-RPC method, and for a `tools/call` also the
 * tool name. The status is the HTTP status, or, when the request got no
 * reply, the error code of the runtime, for example `ECONNREFUSED`. The time
 * is from the send to the end of the reply body at the client, with 1
 * decimal. The last line is the summary. It gives the number of requests,
 * and how many got the expected status. It also gives the median, the 90th
 * percentile and the maximum time of the `lookup_record` calls between the
 * two writes. No line has a body, a header value, a JSON-RPC ID, a `_meta`
 * value or the address of the relay.
 */
export class DryRun {
  /** The record of each tool call. */
  private static readonly recordId = "R-1";
  /** The form of an error code that a line can show. An error message can have the address, thus a line never shows one. */
  private static readonly errorCodeForm = /^[A-Za-z][A-Za-z0-9_]*$/;

  constructor(
    private readonly client: TestClient,
    private readonly console: DryRunConsole,
    private readonly options: DryRunOptions,
  ) {}

  /** Sends each request, and writes a line for each, and then the summary. Resolves with true when each request got its expected status. */
  async run(): Promise<boolean> {
    const { before, lookups, after } = this.requests();
    const outcomes: Outcome[] = [];
    for (const request of [...before, ...lookups, ...after]) {
      const outcome = await this.send(request);
      outcomes.push(outcome);
      this.console.line(`${outcomes.length} ${outcome.label} ${outcome.status} ${outcome.ms.toFixed(1)} ms`);
    }
    const expected = outcomes.filter((outcome) => outcome.expected).length;
    const lookupTimes = outcomes.slice(before.length, before.length + lookups.length).map((outcome) => outcome.ms);
    const calls = lookupTimes.length === 1 ? "call" : "calls";
    this.console.line(
      `Summary: ${outcomes.length} requests, ${expected} with the expected status. ` +
        `Client time of the ${lookupTimes.length} lookup_record ${calls} between the two writes: ${TimeSummary.of(lookupTimes).text()}.`,
    );
    return expected === outcomes.length;
  }

  /** The requests, made before the first send. Thus the JSON-RPC IDs of each MCP version count up in the order of the sends. */
  private requests(): DryRunRequests {
    const legacy = new McpRequests("2025-11-25");
    const modern = new McpRequests("2026-07-28");
    const lookup = (requests: McpRequests): McpClientRequest => requests.callTool("lookup_record", { recordId: DryRun.recordId });
    const write = (status: "open" | "closed"): McpClientRequest => modern.callTool("update_record_status", { recordId: DryRun.recordId, status });
    /** The requests of scenario 1 in one MCP version: the start requests, the list of the tools, and a lookup. */
    const scenario = (requests: McpRequests): McpClientRequest[] => [...requests.start(), requests.listTools(), lookup(requests)];
    return {
      before: [...scenario(legacy), ...scenario(modern), write("closed")],
      lookups: Array.from({ length: this.options.lookups }, () => lookup(modern)),
      after: [write("open")],
    };
  }

  /** Sends the request, and waits for the end of its reply body. */
  private async send(request: McpClientRequest): Promise<Outcome> {
    const { label, notification } = DryRun.describe(request);
    const expected = this.options.expectation === "unlinked" ? 503 : notification ? 202 : 200;
    const sent = performance.now();
    const status = await this.client.send(request).then(
      (reply) => String(reply.status),
      (error: unknown) => DryRun.errorCode(error),
    );
    return { label, status, expected: status === String(expected), ms: performance.now() - sent };
  }

  /** The label of the request: its JSON-RPC method, and for a `tools/call` also the tool name. A message with no ID is a notification. */
  private static describe({ body }: McpClientRequest): { readonly label: string; readonly notification: boolean } {
    const message: unknown = JSON.parse(body);
    const method = String(DryRun.property(message, "method"));
    const tool = method === "tools/call" ? ` ${String(DryRun.property(DryRun.property(message, "params"), "name"))}` : "";
    return { label: `${method}${tool}`, notification: DryRun.property(message, "id") === undefined };
  }

  /**
   * The error code of a request with no reply, for example `ECONNREFUSED`:
   * the code of the cause of the error (Node), or of the error (Bun). The
   * word `failed` when the error has no such code. Never the message of the
   * error: it can have the address of the relay.
   */
  private static errorCode(error: unknown): string {
    const codes = [DryRun.property(DryRun.property(error, "cause"), "code"), DryRun.property(error, "code")];
    const code = codes.find((value): value is string => typeof value === "string" && DryRun.errorCodeForm.test(value));
    return code ?? "failed";
  }

  /** The property of a value, also when it is not enumerable, as the cause of an error. Undefined when the value is not an object. */
  private static property(value: unknown, name: string): unknown {
    return typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;
  }
}

/**
 * The median, the 90th percentile and the maximum of times, in ms. A
 * percentile is the linear interpolation between the two closest ranks, as
 * the default of NumPy and the function PERCENTILE.INC of a spreadsheet.
 */
export class TimeSummary {
  private constructor(
    /** The times, from the shortest to the longest. */
    private readonly sorted: readonly number[],
  ) {}

  /** The summary of these times, in any order. Throws when there is no time. */
  static of(times: readonly number[]): TimeSummary {
    if (times.length === 0) throw new Error("A summary needs one time or more.");
    return new TimeSummary(times.toSorted((first, second) => first - second));
  }

  /** `median <m> ms, 90th percentile <p> ms, maximum <x> ms`, each time with 1 decimal. */
  text(): string {
    const [median, p90, max] = [0.5, 0.9, 1].map((fraction) => this.percentile(fraction).toFixed(1));
    return `median ${median} ms, 90th percentile ${p90} ms, maximum ${max} ms`;
  }

  /** The percentile at this fraction, from 0 to 1. The fraction 1 gives the maximum. */
  private percentile(fraction: number): number {
    const rank = (this.sorted.length - 1) * fraction;
    const lower = this.sorted[Math.floor(rank)] ?? NaN;
    const upper = this.sorted[Math.ceil(rank)] ?? NaN;
    return lower + (rank - Math.floor(rank)) * (upper - lower);
  }
}
