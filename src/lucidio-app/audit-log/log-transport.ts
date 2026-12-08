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
  /**
   * The body of a 200, as text, of at most 64 KiB. Empty for another status,
   * because the exporter does not read it. It comes from the server: it
   * never goes to a line or to a console message (rule 12).
   */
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
   * Sends the request, and reads the answer: the body of a 200, and no body
   * for another status. Resolves when the server answers, also with an
   * error status. Rejects when no answer comes: no connection, a redirect
   * that the transport did not follow, or the signal stopped the request.
   * Also rejects for a 200 with a body of more than 64 KiB, because that
   * is not an OTLP answer (rule 11).
   */
  send(request: LogRequest): Promise<LogAnswer>;
  /** False when the transport knows that the laptop is offline. */
  isOnline(): boolean;
}

/** Reads the answer of `fetch` for the exporter. The transport of the app and the transport of the tests read it in the same way. */
export class FetchAnswer {
  /** The most bytes of the body of a 200 that the transport reads. An OTLP answer is much smaller (rule 11). */
  private static readonly mostBodyBytes = 64 * 1024;

  /**
   * The status, the `Retry-After` header and the body of `response`. Cancels
   * the body of a status that is not 200, because the exporter does not read
   * it. Rejects for a 200 with a body of more than 64 KiB, and cancels it: a
   * server cannot make the app keep a large body in memory.
   */
  static async read(response: Response): Promise<LogAnswer> {
    const retryAfter = response.headers.get("retry-after") ?? undefined;
    if (response.status !== 200) {
      // A failed cancel changes nothing for the exporter, so the read ignores it.
      response.body?.cancel().catch(() => undefined);
      return { status: response.status, retryAfter, body: "" };
    }
    return { status: 200, retryAfter, body: await FetchAnswer.text(response.body) };
  }

  /** The text of `body`, which must have at most 64 KiB. */
  private static async text(body: ReadableStream<Uint8Array> | null): Promise<string> {
    if (body === null) return "";
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = "";
    for (;;) {
      const part = await reader.read();
      if (part.done) return text + decoder.decode();
      bytes += part.value.byteLength;
      if (bytes > FetchAnswer.mostBodyBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`The body of the answer has more than ${FetchAnswer.mostBodyBytes} bytes.`);
      }
      text += decoder.decode(part.value, { stream: true });
    }
  }
}
