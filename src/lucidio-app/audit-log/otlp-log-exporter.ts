import { gzipSync } from "node:zlib";
import type { LogAnswer, LogTransport } from "./log-transport.ts";

/**
 * Where the sender sends the records: the OTEL settings of the policy, as
 * plain values. `main.ts` gives them, because the audit log does not use
 * the policy.
 */
export interface OtelDestination {
  /** The full address of the logs endpoint. The exporter uses it as it is, and adds no path (O8). */
  readonly logsEndpoint: string;
  /** The headers of the policy, for example the key. A value goes only to the request (rule 12). */
  readonly headers: Readonly<Record<string, string>>;
}

/** The lines of one file of the send buffer, and the run that wrote them. */
export interface LogBatch {
  /** The run ID, and the version of the app of the run. The version is undefined when the app does not know it. */
  readonly run: { readonly id: string; readonly appVersion: string | undefined };
  /** Each line, as it is in the send buffer, with no line end. */
  readonly lines: readonly string[];
}

/**
 * What the sender must do after one request (plan of the policy file and
 * the OTEL records, rule 11):
 *
 * - `accepted`: OTEL accepted the request. Delete the lines, and do not send
 *   them again. `refusedRecords` is the count of the records that OTEL
 *   refused in a partial success: 0 for a full success, and never more
 *   than the lines of the request (O5).
 * - `try-again`: keep the lines, and send them again later. `retryAfterMs`
 *   is the wait of `Retry-After`, or undefined when the answer has none.
 * - `refused`: 400 or 413. OTEL refused the request, which must not go
 *   again (O6, O7).
 * - `stop`: keep the lines, and stop until the policy changes: the key, the
 *   address or the format is wrong, or the server has an error.
 */
export type ExportResult =
  | { readonly kind: "accepted"; readonly refusedRecords: number }
  | { readonly kind: "try-again"; readonly retryAfterMs: number | undefined }
  | { readonly kind: "refused" | "stop"; readonly status: number };

/** A value of OTLP JSON: an `AnyValue` with a string (O2, O9). */
type StringValue = { readonly stringValue: string };
/** An attribute of OTLP JSON. */
type KeyValue = { readonly key: string; readonly value: StringValue };

/**
 * The wrapper of the OTLP/HTTP logs API (plan of the policy file and the
 * OTEL records, rules 10 and 11). It makes one request from the lines of one
 * file of the send buffer, sends it through the port `LogTransport`, and
 * reads the answer.
 *
 * - **One record for each line (rule 10).** The body is the line as it is,
 *   as a `stringValue`. The record has the time of the line in ns, as a
 *   decimal string (O2), and the severity `WARN` (13) for an error or a gap
 *   line, else `INFO` (9). Its attributes are `lucidio.type`, `user.email`
 *   (absent for the user `unknown`) and `lucidio.product`. The resource and
 *   the scope are those of the run that wrote the lines.
 * - **The request.** `POST` to the address of the policy as it is, in JSON
 *   with gzip (O1, O2, O4), with the headers of the policy and
 *   `User-Agent: Lucidio/<version>` (O8). The app version of the user agent
 *   is the version that sends.
 * - **The answer (rule 11).** See `ExportResult`. The body of the answer
 *   goes to no line and to no message: the exporter only reads if it is a
 *   JSON object, and the count of refused records.
 */
export class OtlpLogExporter {
  /** The `service.name` and the name of the scope of each record. */
  private static readonly serviceName = "lucidio-app";
  /** The statuses that OTLP sends again after a wait (O6). */
  private static readonly retryable: ReadonlySet<number> = new Set([408, 429, 502, 503, 504]);
  /** The statuses of a request that OTEL refused, and that must not go again (O6, O7). */
  private static readonly refusals: ReadonlySet<number> = new Set([400, 413]);
  /** The line types of the severity WARN. */
  private static readonly warnTypes: ReadonlySet<unknown> = new Set(["error", "gap"]);
  /** The hosts of an address on the laptop itself, as `URL.hostname` gives them. */
  private static readonly laptopHosts: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
  /** The user of a line when the app does not know the account. */
  private static readonly unknownUser = "unknown";
  private static readonly tryAgain: ExportResult = { kind: "try-again", retryAfterMs: undefined };

  constructor(
    private readonly transport: LogTransport,
    /** The version of the app that sends, for the user agent. */
    private readonly appVersion: string,
    /** The time now, in ms since 1970, for an HTTP date of `Retry-After`. */
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * False when the transport says that the laptop is offline. An address on
   * the laptop itself (localhost, 127.0.0.1 or [::1]) needs no network, so
   * the exporter can always reach it.
   */
  canReach(destination: OtelDestination): boolean {
    const host = URL.parse(destination.logsEndpoint)?.hostname;
    return (host !== undefined && OtlpLogExporter.laptopHosts.has(host)) || this.transport.isOnline();
  }

  /**
   * Sends the lines of `batch` in one request to `destination`, and reads
   * the answer. `signal` stops the request: then the result is `try-again`.
   * Never rejects for a failure of the network.
   */
  async export(destination: OtelDestination, batch: LogBatch, signal: AbortSignal): Promise<ExportResult> {
    const body = gzipSync(JSON.stringify(OtlpLogExporter.requestBody(batch)));
    let answer: LogAnswer;
    try {
      answer = await this.transport.send({
        url: destination.logsEndpoint,
        // The policy cannot set these names (rule 2), so the headers of the policy change none of them.
        headers: { ...destination.headers, "Content-Type": "application/json", "Content-Encoding": "gzip", "User-Agent": `Lucidio/${this.appVersion}` },
        body: new Uint8Array(body),
        signal,
      });
    } catch {
      // No connection, the time limit, the quit, a redirect that the transport did not follow, or a 200 with a body of more than 64 KiB, which is not an answer of OTLP.
      return OtlpLogExporter.tryAgain;
    }
    return this.read(answer, batch.lines.length);
  }

  /** What the sender must do after `answer`, for a request of `lineCount` lines. */
  private read(answer: LogAnswer, lineCount: number): ExportResult {
    const { status } = answer;
    if (status === 200) return OtlpLogExporter.success(answer.body, lineCount);
    if (OtlpLogExporter.retryable.has(status)) return { kind: "try-again", retryAfterMs: this.retryAfterMs(answer.retryAfter) };
    if (OtlpLogExporter.refusals.has(status)) return { kind: "refused", status };
    if (status >= 400 && status <= 599) return { kind: "stop", status };
    // A redirect that the transport gave as an answer, or a status of success that is not 200: not an answer of OTLP (O5).
    return OtlpLogExporter.tryAgain;
  }

  /**
   * The result of a 200: a full or a partial success when the body is empty
   * or a JSON object of OTLP (O5). Another body, for example the HTML page
   * of a captive portal or a proxy, is not an answer of OTLP.
   */
  private static success(body: string, lineCount: number): ExportResult {
    if (body.trim() === "") return { kind: "accepted", refusedRecords: 0 };
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      return OtlpLogExporter.tryAgain;
    }
    if (!OtlpLogExporter.isObject(value)) return OtlpLogExporter.tryAgain;
    const partialSuccess = OtlpLogExporter.field(value, "partialSuccess");
    // In the JSON form of protobuf, null is the default value of each field: here, no partial success.
    if (partialSuccess === undefined || partialSuccess === null) return { kind: "accepted", refusedRecords: 0 };
    if (!OtlpLogExporter.isObject(partialSuccess)) return OtlpLogExporter.tryAgain;
    const refused = OtlpLogExporter.count(OtlpLogExporter.field(partialSuccess, "rejectedLogRecords") ?? 0);
    return refused === undefined ? OtlpLogExporter.tryAgain : { kind: "accepted", refusedRecords: Number(refused < lineCount ? refused : lineCount) };
  }

  /** A 64-bit count of OTLP JSON: a whole number from 0, as a number or as a decimal string (O2). Undefined for another value. */
  private static count(value: unknown): bigint | undefined {
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (typeof value === "string" && /^[0-9]+$/.test(value)) return BigInt(value);
    return undefined;
  }

  /** The wait of `Retry-After`, in ms: a number of seconds, or an HTTP date. A date in the past is 0. Undefined for another value. */
  private retryAfterMs(value: string | undefined): number | undefined {
    const text = value?.trim() ?? "";
    if (/^[0-9]+$/.test(text)) return Number(text) * 1000;
    // A number with a sign is not a number of seconds, and not a date.
    if (!/[A-Za-z]/.test(text)) return undefined;
    const date = Date.parse(text);
    return Number.isNaN(date) ? undefined : Math.max(0, date - this.now());
  }

  /** The `ExportLogsServiceRequest` of the lines: one resource, one scope, and one record for each line. */
  private static requestBody(batch: LogBatch): object {
    const { id, appVersion } = batch.run;
    const resource = [OtlpLogExporter.attribute("service.name", OtlpLogExporter.serviceName), OtlpLogExporter.attribute("service.version", appVersion), OtlpLogExporter.attribute("service.instance.id", id)];
    return {
      resourceLogs: [
        {
          resource: { attributes: resource.filter((item) => item !== undefined) },
          scopeLogs: [{ scope: { name: OtlpLogExporter.serviceName, version: appVersion }, logRecords: batch.lines.map((line) => OtlpLogExporter.logRecord(line)) }],
        },
      ],
    };
  }

  /** The record of one line (rule 10). A line that is not a JSON object goes as it is, with no time and no attributes. */
  private static logRecord(line: string): object {
    const fields = OtlpLogExporter.lineFields(line);
    const field = (name: string): unknown => OtlpLogExporter.field(fields, name);
    const timeText = field("time");
    const time = typeof timeText === "string" ? Date.parse(timeText) : Number.NaN;
    const warn = OtlpLogExporter.warnTypes.has(field("type"));
    const user = field("user") === OtlpLogExporter.unknownUser ? undefined : field("user");
    const attributes = [OtlpLogExporter.attribute("lucidio.type", field("type")), OtlpLogExporter.attribute("user.email", user), OtlpLogExporter.attribute("lucidio.product", field("product"))];
    return {
      // A time in ms since 1970, as ns in a decimal string (O2).
      ...(Number.isNaN(time) ? {} : { timeUnixNano: (BigInt(time) * 1_000_000n).toString() }),
      severityNumber: warn ? 13 : 9,
      severityText: warn ? "WARN" : "INFO",
      body: { stringValue: line },
      attributes: attributes.filter((item) => item !== undefined),
    };
  }

  /** The fields of the line, or no field when the line is not a JSON object. */
  private static lineFields(line: string): Readonly<Record<string, unknown>> {
    try {
      const value: unknown = JSON.parse(line);
      return OtlpLogExporter.isObject(value) ? value : {};
    } catch {
      return {};
    }
  }

  /** An attribute with a string value, or undefined when the value is not a string. */
  private static attribute(key: string, value: unknown): KeyValue | undefined {
    return typeof value === "string" ? { key, value: { stringValue: value } } : undefined;
  }

  /** The value of an own field of the object, never of its prototype. */
  private static field(value: Readonly<Record<string, unknown>>, name: string): unknown {
    return Object.hasOwn(value, name) ? value[name] : undefined;
  }

  private static isObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
