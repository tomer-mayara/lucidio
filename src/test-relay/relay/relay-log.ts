/**
 * Takes the console lines of the relay (plan of Phase 0 task 6, rule 4).
 * `relay-main.ts` gives the console of the process. A test keeps the lines.
 */
export interface RelayConsole {
  line(text: string): void;
}

/** An HTTP request, as its console line gives it. */
export interface LoggedRequest {
  /** The number that the relay gave to the request. */
  readonly number: number;
  /** When the request came to the relay. */
  readonly came: Date;
  /** The HTTP method, for example `POST`. */
  readonly method: string;
  /** The path of the address, with no query. The line gives only its class. */
  readonly path: string;
  /** The HTTP status of the answer. Undefined when the client went away before the answer. */
  readonly status: number | undefined;
  /** The time from `came` to the end of the answer, in ms. */
  readonly ms: number;
}

/** What occurred to a link: the relay accepted its key, a new link replaced it, the relay refused it, or it closed. */
export type LinkLogEvent = "accepted" | "replaced" | "refused" | "closed";

/**
 * The console lines of the relay (plan of Phase 0 task 6, rule 4). Thus the
 * console counts the requests and the refused calls. The lines have these
 * forms:
 *
 * - `<time> request <number> <method> <path> <status> <ms> ms`: one line
 *   for each HTTP request, when the answer has gone, or when the client
 *   went away. The time is when the request came. The status is `-` when
 *   the client went away before the answer. The duration is in ms, to
 *   0.001 ms.
 * - `<time> link <number> <event>`: one line at each event of a link.
 *
 * Each time is in UTC, with milliseconds. The path is `/mcp`, `/link` or
 * `other`. A line has no body, no header value, no query, no JSON-RPC ID, no
 * link key and no address of the client.
 */
export class RelayLog {
  /** The paths that a line gives. Each other path is `other`, because a client can put an ID in a path. */
  private static readonly knownPaths: readonly string[] = ["/mcp", "/link"];

  constructor(private readonly console: RelayConsole) {}

  /** Writes the line of an HTTP request. */
  request({ number, came, method, path, status, ms }: LoggedRequest): void {
    const pathClass = RelayLog.knownPaths.includes(path) ? path : "other";
    this.console.line(`${came.toISOString()} request ${number} ${method} ${pathClass} ${status ?? "-"} ${ms.toFixed(3)} ms`);
  }

  /** Writes the line of an event of the link with this number. */
  link(number: number, event: LinkLogEvent, time: Date): void {
    this.console.line(`${time.toISOString()} link ${number} ${event}`);
  }
}
