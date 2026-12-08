/** One OTLP/HTTP request of the sender: a POST with a body. */
export interface LogRequest {
  /** The full address of the logs endpoint, as the policy gives it. */
  readonly url: string;
  /**
   * The headers of the request, also the headers of the policy. A value can
   * be a key: the transport gives it only to the request, and never shows it
   * (plan of the policy file and the OTEL records, rule 12).
   */
  readonly headers: Readonly<Record<string, string>>;
  /** The body: JSON in gzip. */
  readonly body: Uint8Array<ArrayBuffer>;
  /** Stops the request, also while the transport reads the body of the answer: the time limit, or the quit of the app. */
  readonly signal: AbortSignal;
}

/** The answer of the server to one request. */
export interface LogAnswer {
  /** The HTTP status. */
  readonly status: number;
  /** The value of the `Retry-After` header, or undefined when the answer has none. */
  readonly retryAfter: string | undefined;
  /** The whole body, as text. It comes from the server: it never goes to a line or to a console message (rule 12). */
  readonly body: string;
}

/**
 * The network of the sender: the port that `OtlpLogExporter` sends through
 * (plan of the policy file and the OTEL records, rule 11). The audit log
 * uses no Electron, so the app gives an adapter, `ElectronLogTransport`.
 *
 * An adapter sends no cookie, and does not follow a redirect: a redirect
 * could send the lines and the headers of the policy to another host.
 */
export interface LogTransport {
  /**
   * Sends the request, and reads the whole answer. Resolves when the server
   * answers, also with an error status. Rejects when no answer comes: no
   * connection, a redirect that the transport did not follow, or the signal
   * stopped the request.
   */
  send(request: LogRequest): Promise<LogAnswer>;
  /** False when the transport knows that the laptop is offline. */
  isOnline(): boolean;
}

/** Reads the answer of `fetch` for the exporter. The transport of the app and the transport of the tests read it in the same way. */
export class FetchAnswer {
  /** The status, the `Retry-After` header and the whole body of `response`. */
  static async read(response: Response): Promise<LogAnswer> {
    return { status: response.status, retryAfter: response.headers.get("retry-after") ?? undefined, body: await response.text() };
  }
}
