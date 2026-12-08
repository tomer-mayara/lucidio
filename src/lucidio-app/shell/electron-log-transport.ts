import { type Net, net, type Session, session } from "electron";
import { FetchAnswer, type LogAnswer, type LogRequest, type LogTransport } from "../audit-log/log-transport.ts";

/**
 * The network of the sender in the app: `ses.fetch()` of a session of its
 * own (plan of the policy file and the OTEL records, rule 11, O12).
 *
 * - **Its own session, only in memory.** The partition has no `persist:`,
 *   so the session writes nothing to the disk, and it has no cookie of the
 *   AI product.
 * - **No cookie.** With `credentials: "omit"`, a request sends no cookie,
 *   and the session keeps no cookie of an answer.
 * - **No redirect.** A redirect could send the lines and the headers of the
 *   policy to another host. With `redirect: "error"`, the send rejects for
 *   each redirect. Electron 45 also rejects each redirect with
 *   `redirect: "manual"`: it gives no response with the status 3xx. The
 *   check of 8 December 2026 saw this for 301, 302, 303, 307 and 308, and
 *   the target of the redirect got no request.
 * - **The proxy.** The network stack of Chromium reads the proxy settings
 *   of the system (O12).
 * - **Offline.** `net.isOnline()` tells when the laptop is offline (O12).
 *
 * It writes nothing to the console. Thus no header value goes to a message.
 */
export class ElectronLogTransport implements LogTransport {
  /** The partition of the session of the sender. With no `persist:`, the session is only in memory. */
  static readonly partition = "lucidio-otel";

  constructor(
    private readonly session: Pick<Session, "fetch">,
    private readonly network: Pick<Net, "isOnline">,
  ) {}

  /** The transport of the app. Make it after the app is ready, because it makes a session. */
  static create(): ElectronLogTransport {
    return new ElectronLogTransport(session.fromPartition(ElectronLogTransport.partition), net);
  }

  async send(request: LogRequest): Promise<LogAnswer> {
    const response = await this.session.fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      credentials: "omit",
      redirect: "error",
      signal: request.signal,
    });
    return FetchAnswer.read(response);
  }

  isOnline(): boolean {
    return this.network.isOnline();
  }
}
