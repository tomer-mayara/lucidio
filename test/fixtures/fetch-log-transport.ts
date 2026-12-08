import { FetchAnswer, type LogAnswer, type LogRequest, type LogTransport } from "../../src/lucidio-app/audit-log/log-transport.ts";

/**
 * A `LogTransport` for tests in Node and Bun: the `fetch` of the runtime,
 * to the test receiver. As `ElectronLogTransport`, it sends no cookie and
 * does not follow a redirect: it gives the redirect as an answer, and the
 * exporter tries again later (rule 11).
 */
export class FetchLogTransport implements LogTransport {
  /** False when the transport says that the laptop is offline. */
  online = true;

  async send(request: LogRequest): Promise<LogAnswer> {
    const response = await fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      credentials: "omit",
      redirect: "manual",
      signal: request.signal,
    });
    return FetchAnswer.read(response);
  }

  isOnline(): boolean {
    return this.online;
  }
}
