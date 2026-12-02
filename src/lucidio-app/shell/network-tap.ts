import { setTimeout as delay } from "node:timers/promises";
import type { Debugger } from "electron";
import { JsonObject } from "../capture/json-object.ts";
import type { NetworkEvent, NetworkReader } from "../capture/network-event.ts";

/** A request that the reader reads, while the tap follows it. */
class TappedRequest {
  private readonly decoder = new TextDecoder();

  /**
   * `wallTime` and `timestamp` are the two clocks of the browser, in seconds,
   * at `Network.requestWillBeSent`: the wall time, and the monotonic time that
   * each later event of the request gives.
   */
  constructor(
    private readonly wallTime: number,
    private readonly timestamp: number,
  ) {}

  /** The time when the request was sent, in UTC, with milliseconds. */
  get sent(): string {
    return this.time(this.timestamp);
  }

  /** The wall time of a monotonic timestamp of the request, in UTC, with milliseconds. */
  time(timestamp: number | undefined): string {
    const seconds = timestamp === undefined ? Date.now() / 1000 : this.wallTime + (timestamp - this.timestamp);
    return new Date(Math.trunc(seconds * 1000)).toISOString();
  }

  /** The text of the next bytes of the body. A character can start in one piece and end in the next. */
  text(bytes: Uint8Array): string {
    return this.decoder.decode(bytes, { stream: true });
  }

  /** The text of the bytes that the decoder holds at the end of the body. */
  rest(): string {
    return this.decoder.decode();
  }
}

/**
 * Reads the network traffic of a page through its debugger, and gives it to
 * a reader as network events. It wraps `webContents.debugger` and the CDP
 * `Network` domain:
 *
 * - It enables only the `Network` domain, and adds no script to the page.
 * - It gets bodies, and gives events, only for the requests that the reader
 *   reads. It keeps no header.
 * - It reads each response as it streams: it calls
 *   `Network.streamResourceContent` when the response starts, and uses the
 *   data that came before the call, and then the data of each later
 *   `Network.dataReceived`. Thus it has all of an answer also when the page
 *   aborts the request after the answer. If the response is already
 *   complete, it uses `Network.getResponseBody`.
 * - It gives each event the browser's time of the event, in UTC. Data that
 *   came before the stream gets the time of the response.
 *
 * The tap handles the events one at a time, in their order, after the
 * browser has sent them, so it never delays a request of the page. It
 * reports each failure to `reportError`.
 */
export class NetworkTap {
  /** The longest wait for `Network.enable`, in ms. */
  static readonly enableTimeLimit = 5000;

  private readonly requests = new Map<string, TappedRequest>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly session: Debugger,
    private readonly reader: NetworkReader,
    private readonly reportError: (error: unknown) => void,
    private readonly enableTimeLimit = NetworkTap.enableTimeLimit,
  ) {}

  /**
   * Attaches to the page, and enables the `Network` domain. Resolves when the
   * domain is on. Then load the AI product, so that the tap sees its first
   * requests.
   *
   * The page must have a document first, for example `about:blank`. Without
   * one, Chromium keeps the command until a page starts to load, and the
   * first requests of that page can come before the domain is on.
   *
   * If the command fails, or does not end in `enableTimeLimit` ms, it reports
   * the error and resolves, so that the AI product still loads.
   */
  async attach(): Promise<void> {
    this.session.attach();
    this.session.on("message", (_event, method: string, params: unknown) => this.enqueue(method, params));
    const late = Symbol("late");
    const enabled = this.session.sendCommand("Network.enable").catch((error: unknown) => this.reportError(error));
    const result = await Promise.race([enabled, delay(this.enableTimeLimit, late, { ref: false })]);
    if (result === late) this.reportError(new Error(`Network.enable did not end in ${this.enableTimeLimit} ms.`));
  }

  private enqueue(method: string, params: unknown): void {
    this.queue = this.queue
      .then(() => this.handle(method, JsonObject.from(params)))
      .catch((error: unknown) => this.reportError(error));
  }

  private async handle(method: string, params: JsonObject | undefined): Promise<void> {
    const requestId = params?.string("requestId");
    if (params === undefined || requestId === undefined) return;
    if (method === "Network.requestWillBeSent") return this.requestWillBeSent(requestId, params);
    const request = this.requests.get(requestId);
    if (request === undefined) return;
    const time = request.time(params.number("timestamp"));
    switch (method) {
      case "Network.responseReceived":
        return this.responseReceived(requestId, request, time, params);
      case "Network.dataReceived":
        return this.giveData(requestId, request, time, NetworkTap.bytes(params.string("data"), true));
      case "Network.loadingFinished":
        return this.end(requestId, request, { kind: "finished", requestId, time });
      case "Network.loadingFailed":
        return this.end(requestId, request, { kind: "failed", requestId, time, errorText: params.string("errorText") ?? "" });
    }
  }

  private async requestWillBeSent(requestId: string, params: JsonObject): Promise<void> {
    const request = params.object("request");
    const method = request?.string("method");
    const url = NetworkTap.addressOf(request?.string("url"));
    const wallTime = params.number("wallTime");
    const timestamp = params.number("timestamp");
    this.requests.delete(requestId);
    if (request === undefined || method === undefined || url === undefined) return;
    if (wallTime === undefined || timestamp === undefined || !this.reader.reads(method, url)) return;
    const tapped = new TappedRequest(wallTime, timestamp);
    this.requests.set(requestId, tapped);
    const body = request.string("postData") ?? (request.field("hasPostData") === true ? await this.requestBody(requestId) : undefined);
    this.reader.receive({ kind: "request", requestId, time: tapped.sent, method, url, ...(body === undefined ? {} : { body }) });
  }

  private async responseReceived(requestId: string, request: TappedRequest, time: string, params: JsonObject): Promise<void> {
    const response = params.object("response");
    const status = response?.number("status");
    if (response === undefined || status === undefined) return;
    this.reader.receive({ kind: "response", requestId, time, status, contentType: response.string("mimeType") ?? "" });
    this.giveData(requestId, request, time, await this.bodySoFar(requestId));
  }

  /**
   * Asks the browser to stream the response body, and gives the data that
   * came before. When the response is already complete, gives all of the body.
   */
  private async bodySoFar(requestId: string): Promise<Uint8Array | undefined> {
    try {
      const result = JsonObject.from(await this.session.sendCommand("Network.streamResourceContent", { requestId }));
      return NetworkTap.bytes(result?.string("bufferedData"), true);
    } catch {
      // Chromium does not stream a response that is already complete, for
      // example a small JSON response. Then it has all of the body.
      return this.completeBody(requestId);
    }
  }

  private async completeBody(requestId: string): Promise<Uint8Array | undefined> {
    try {
      const result = JsonObject.from(await this.session.sendCommand("Network.getResponseBody", { requestId }));
      return NetworkTap.bytes(result?.string("body"), result?.field("base64Encoded") === true);
    } catch (error) {
      this.reportError(error);
      return undefined;
    }
  }

  /** The body of a request that the event does not include, for example a Blob. */
  private async requestBody(requestId: string): Promise<string | undefined> {
    try {
      const result = JsonObject.from(await this.session.sendCommand("Network.getRequestPostData", { requestId }));
      const bytes = NetworkTap.bytes(result?.string("postData"), result?.field("base64Encoded") === true);
      return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
    } catch (error) {
      this.reportError(error);
      return undefined;
    }
  }

  private giveData(requestId: string, request: TappedRequest, time: string, bytes: Uint8Array | undefined): void {
    const data = bytes === undefined ? "" : request.text(bytes);
    if (data !== "") this.reader.receive({ kind: "data", requestId, time, data });
  }

  private end(requestId: string, request: TappedRequest, end: NetworkEvent): void {
    this.requests.delete(requestId);
    const data = request.rest();
    if (data !== "") this.reader.receive({ kind: "data", requestId, time: end.time, data });
    this.reader.receive(end);
  }

  /** The origin and the path of an http or https address, with no query. */
  private static addressOf(address: string | undefined): string | undefined {
    const url = address !== undefined && URL.canParse(address) ? new URL(address) : undefined;
    if (url?.protocol !== "https:" && url?.protocol !== "http:") return undefined;
    return `${url.origin}${url.pathname}`;
  }

  /** The bytes of CDP data: base64, or text in UTF-8. */
  private static bytes(data: string | undefined, base64: boolean): Uint8Array | undefined {
    if (data === undefined) return undefined;
    return base64 ? Buffer.from(data, "base64") : Buffer.from(data, "utf8");
  }
}
