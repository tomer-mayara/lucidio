import type { CaptureStop, FrameReceived, NetworkEvent, NetworkReader, ReadBodies, RequestSent } from "../capture/network-event.ts";
import { Redaction } from "./redaction.ts";
import type { CaptureStoppedLine, FailedLine, FrameLine, LostLine, RequestLine, ResponseLine, TrafficSink } from "./traffic-line.ts";

/** The response event of a request: its status and the media type of its body. */
type ResponseStarted = Extract<NetworkEvent, { kind: "response" }>;

/** The event that the tap could not get a body. */
type BodyLost = Extract<NetworkEvent, { kind: "lost" }>;

/** The kind of host of an address (plan, item 12, decision 3). */
type HostKind = "product" | "sign-in" | "other";

/** A text of a line after the redaction and the cut, with `truncated: true` when the cut removed a part. */
interface CutText {
  readonly text: string;
  readonly truncated?: true;
}

/**
 * Makes the texts of the lines: the bodies and the frames. First it replaces
 * the tokens and the IDs in the whole text, and then it cuts the text at
 * 1 MiB (plan, item 12, decision 3). Thus no part of a value stays at the
 * cut, as it could if the cut came first.
 */
class LineTexts {
  /** The most UTF-8 bytes of a text in a line: 1 MiB. */
  private static readonly maxBytes = 1_048_576;
  private static readonly encoder = new TextEncoder();

  constructor(private readonly redaction: Redaction) {}

  /** The size of the text in UTF-8 bytes. */
  static bytes(text: string): number {
    return LineTexts.encoder.encode(text).byteLength;
  }

  /** The `body` field of a line for this text, and `truncated: true` when the cut removed a part. */
  body(text: string): { readonly truncated?: true; readonly body: string } {
    const { text: body, ...cut } = this.cut(text);
    return { ...cut, body };
  }

  /** The `data` field of a frame line for this text, and `truncated: true` when the cut removed a part. */
  data(text: string): { readonly truncated?: true; readonly data: string } {
    const { text: data, ...cut } = this.cut(text);
    return { ...cut, data };
  }

  /** The text with each token and each ID replaced, and then cut at 1 MiB, before the first character that does not fit. */
  private cut(text: string): CutText {
    const redacted = this.redaction.text(text);
    // A UTF-16 code unit is 3 UTF-8 bytes or fewer, thus a short text fits.
    if (redacted.length * 3 <= LineTexts.maxBytes) return { text: redacted };
    // encodeInto() writes only whole characters, and `read` counts the UTF-16 code units of these characters.
    const { read } = LineTexts.encoder.encodeInto(redacted, new Uint8Array(LineTexts.maxBytes));
    return read === redacted.length ? { text: redacted } : { text: redacted.slice(0, read), truncated: true };
  }
}

/** A request that started and did not end. It holds the response and its data until the end of the request. */
class OpenRequest {
  private response: ResponseStarted | undefined;
  /** The size of the response body so far, in UTF-8 bytes. Undefined when the line has no size. */
  private bytes: number | undefined;
  /** The pieces of the response body so far. Undefined when the line has no body. */
  private pieces: string[] | undefined;

  constructor(
    private readonly id: string,
    private readonly readsResponseBody: boolean,
  ) {}

  /**
   * True for a media type whose body a line keeps: `application/json`, a
   * type that ends in `+json`, `text/event-stream` or `text/plain`.
   */
  private static keeps(contentType: string): boolean {
    const type = contentType.toLowerCase();
    return type === "application/json" || type.endsWith("+json") || type === "text/event-stream" || type === "text/plain";
  }

  /**
   * The status came. The line has the size of the body when the recorder
   * reads the body and the status is not an HTTP error, from 400 to 599. It
   * also has the body when the line keeps its media type. For another media
   * type, the recorder counts the bytes and does not keep the data.
   */
  respond(event: ResponseStarted): void {
    this.response = event;
    const sized = this.readsResponseBody && (event.status < 400 || event.status > 599);
    this.bytes = sized ? 0 : undefined;
    this.pieces = sized && OpenRequest.keeps(event.contentType) ? [] : undefined;
  }

  append(data: string): void {
    if (this.bytes !== undefined) this.bytes += LineTexts.bytes(data);
    this.pieces?.push(data);
  }

  /** The tap could not get the response body: the line has no size and no body. */
  loseResponseBody(): void {
    this.bytes = undefined;
    this.pieces = undefined;
  }

  /** The response line at the end of the request, with the data so far. Undefined when the status did not come. */
  responseLine(endTime: string, errorText: string | undefined, texts: LineTexts): ResponseLine | undefined {
    if (this.response === undefined) return undefined;
    const { time, status, contentType } = this.response;
    const line: ResponseLine = { kind: "response", time, endTime, id: this.id, status, contentType, ...(errorText === undefined ? {} : { errorText }) };
    if (this.bytes === undefined) return line;
    if (this.pieces === undefined) return { ...line, bytes: this.bytes };
    return { ...line, bytes: this.bytes, ...texts.body(this.pieces.join("")) };
  }
}

/**
 * Records the traffic of the AI product for Phase 0 tasks of the product
 * brief (plan, item 12). It takes the events of the network tap in the place
 * of the reader of the capture, and writes one line for each request, each
 * end of a request, each lost body and each frame, in the order of the
 * events (decision 5). Each text in a line has its tokens and its IDs
 * replaced (decision 4), so no raw value goes to the sink. One redaction
 * serves all lines, so a value gets the same placeholder in each line. The
 * AI product declares its sign-in hosts and its paths with no body (plan of
 * more AI products, rule 2).
 *
 * The recorder reads (decision 3):
 *
 * - the host of the AI product, with its port, and each of its subdomains:
 *   each request and its response, with the bodies, and each frame that the
 *   page receives on a WebSocket. It reads no body of a path with no body,
 *   for example a path whose response has the sign-in token of the page, and
 *   no response body of a static file, whose address ends in a type such as
 *   `.js` or `.png`;
 * - another host, also the host name of the AI product on another port, for
 *   example the storage host of the uploads: each request and its response,
 *   with no body;
 * - a sign-in host: nothing, because the body of a sign-in request can have
 *   a password. Also when the host is a subdomain of the AI product.
 *
 * The recorder writes no line for an event of a request that it does not
 * know, for example a request to a sign-in host after a redirect.
 */
export class TrafficRecorder implements NetworkReader {
  /** A path that ends in the type of a static file. */
  private static readonly staticFile = /\.(?:js|mjs|css|map|woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico|mp3|mp4|webm|wasm)$/i;

  private static readonly bothBodies: ReadBodies = { requestBody: true, responseBody: true };
  private static readonly requestBodyOnly: ReadBodies = { requestBody: true, responseBody: false };
  private static readonly noBody: ReadBodies = { requestBody: false, responseBody: false };

  private readonly signInHosts: ReadonlySet<string>;
  private readonly pathsWithNoBody: ReadonlySet<string>;
  private readonly texts: LineTexts;
  /** The requests that started and did not end, by request ID, in the order in which they started. */
  private readonly open = new Map<string, OpenRequest>();

  /**
   * `product` is the address of the AI product, for example its start page.
   * `signInHosts` are the host names of its sign-in pages. The recorder reads
   * no body of a request to a path of `pathsWithNoBody`, on the host of the
   * AI product. It writes the lines to `sink`. `redaction` replaces the
   * tokens and the IDs.
   */
  constructor(
    private readonly product: URL,
    signInHosts: readonly string[],
    pathsWithNoBody: readonly string[],
    private readonly sink: TrafficSink,
    private readonly redaction = new Redaction(),
  ) {
    this.signInHosts = new Set(signInHosts.map((host) => host.toLowerCase()));
    this.pathsWithNoBody = new Set(pathsWithNoBody);
    this.texts = new LineTexts(redaction);
  }

  /**
   * The bodies that the recorder reads of a request to this address, or
   * undefined for a sign-in host. The method does not change them. An
   * address that does not parse is on another host.
   */
  reads(_method: string, url: string): ReadBodies | undefined {
    const address = URL.canParse(url) ? new URL(url) : undefined;
    if (address === undefined) return TrafficRecorder.noBody;
    switch (this.hostOf(address)) {
      case "sign-in":
        return undefined;
      case "other":
        return TrafficRecorder.noBody;
      case "product":
        if (this.pathsWithNoBody.has(address.pathname)) return TrafficRecorder.noBody;
        return TrafficRecorder.staticFile.test(address.pathname) ? TrafficRecorder.requestBodyOnly : TrafficRecorder.bothBodies;
    }
  }

  /** True for a WebSocket to the host of the AI product or to one of its subdomains. */
  readsSocket(url: string): boolean {
    return URL.canParse(url) && this.hostOf(new URL(url)) === "product";
  }

  receive(event: NetworkEvent): void {
    switch (event.kind) {
      case "request":
        return this.start(event);
      case "response":
        return this.open.get(event.requestId)?.respond(event);
      case "data":
        return this.open.get(event.requestId)?.append(event.data);
      case "lost":
        return this.lose(event);
      case "finished":
        return this.end(event.requestId, event.time, undefined);
      case "failed":
        return this.end(event.requestId, event.time, event.errorText);
      case "frame":
        return this.frame(event);
    }
  }

  /**
   * Writes the response line of each open request whose status came, with
   * the data so far and the error text `capture stopped`, and forgets the
   * open requests. Then writes one `capture-stopped` line, for each cause,
   * also for `quit`.
   */
  captureStopped(time: string, cause: CaptureStop): void {
    const open = [...this.open.values()];
    this.open.clear();
    for (const request of open) {
      const line = request.responseLine(time, "capture stopped", this.texts);
      if (line !== undefined) this.sink.write(line);
    }
    const stopped: CaptureStoppedLine = { kind: "capture-stopped", time, cause };
    this.sink.write(stopped);
  }

  /** A sign-in host, the host of the AI product with its port or one of its subdomains, or another host. */
  private hostOf(address: URL): HostKind {
    if (this.signInHosts.has(address.hostname)) return "sign-in";
    if (address.host === this.product.host || address.hostname.endsWith(`.${this.product.hostname}`)) return "product";
    return "other";
  }

  /**
   * Writes the request line at once. A request with the ID of an open
   * request, as after a redirect, is a new request: it takes the place of
   * the old one. The recorder makes the line before it opens the request.
   * Thus an error of the redaction leaves no part of the request.
   */
  private start(event: RequestSent): void {
    this.open.delete(event.requestId);
    const bodies = this.reads(event.method, event.url);
    if (bodies === undefined) return;
    const body = bodies.requestBody && event.body !== undefined ? this.texts.body(event.body) : {};
    const line: RequestLine = { kind: "request", time: event.time, id: event.requestId, method: event.method, url: this.redaction.text(event.url), ...body };
    this.open.set(event.requestId, new OpenRequest(event.requestId, bodies.responseBody));
    this.sink.write(line);
  }

  private lose(event: BodyLost): void {
    const request = this.open.get(event.requestId);
    if (request === undefined) return;
    if (event.body === "response") request.loseResponseBody();
    const line: LostLine = { kind: "lost", time: event.time, id: event.requestId, body: event.body };
    this.sink.write(line);
  }

  /** Writes the response line, or a `failed` line when the request failed before its status. */
  private end(requestId: string, time: string, errorText: string | undefined): void {
    const request = this.open.get(requestId);
    if (request === undefined) return;
    this.open.delete(requestId);
    const response = request.responseLine(time, errorText, this.texts);
    if (response !== undefined) return this.sink.write(response);
    if (errorText === undefined) return;
    const failed: FailedLine = { kind: "failed", time, id: requestId, errorText };
    this.sink.write(failed);
  }

  private frame(event: FrameReceived): void {
    const line: FrameLine = { kind: "frame", time: event.time, id: event.requestId, ...this.texts.data(event.data) };
    this.sink.write(line);
  }
}
