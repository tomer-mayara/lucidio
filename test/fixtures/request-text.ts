import type { ReceivedRequest } from "./test-site/received-requests.ts";

/**
 * The requests and the WebSocket frames that the AI product received in a
 * run, as text for the comparison of two runs (plan, item 8).
 *
 * The text has one block for each request, sorted by its request line, and
 * then one block for each frame that the page sent, in their order. The block
 * of a request has the request line, each header on its own line, and then
 * an empty line and the body when the request has a body. The block of a
 * frame has the line "WebSocket frame from the page" and the text of the
 * frame. Compact JSON, in a body or in a frame, has each value on its own
 * line, so that a difference shows on its own line. This changes no value.
 * Other text, also JSON with other spaces, stays as it is.
 *
 * The sort keeps the order of two requests with the same request line. The
 * browser opens the WebSocket of the page while the page sends
 * `GET /api/auth/session` on another connection, and the site got these two
 * requests in either order.
 *
 * The text has a placeholder for each value that the page or the browser
 * makes again in each run. On 5 December 2026, two runs had these
 * differences and no other: two runs with the capture on, and also a run
 * with the capture on and a run with the capture off. Each placeholder
 * replaces only a value of one form in one place, so that another difference
 * still shows.
 *
 * - `<uuid N>`: a UUID that the page makes, for example the `oai-device-id`
 *   header and the ID of the prompt message. N counts the different UUIDs in
 *   their order in the text, so the same UUID in two places gives the same
 *   placeholder, and two UUIDs give two numbers.
 * - `<websocket key>`: the value of the `Sec-WebSocket-Key` header, when it
 *   has the form of RFC 6455: 16 random bytes in base64. The browser makes a
 *   new key for each WebSocket (RFC 6455, section 4.1). Another value stays.
 * - `<seconds since 1970>`: the number in a `create_time` field of compact
 *   JSON, when it is a time in seconds since 1970, for example the
 *   `create_time` of the prompt message. Another number stays, also a number
 *   of 10 digits in another field, in a header or in other text.
 * - `<length of the body>`: the value of the `Content-Length` header, when it
 *   is the number of bytes of the body. The length changes with the number of
 *   digits of the time in the body, for example 1796509713.92 and
 *   1796509713.213. Another value stays, so that a wrong length shows.
 */
export class RequestText {
  private static readonly uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
  /** A key of RFC 6455, section 4.1: 16 bytes in base64, which are 22 characters and `==`. */
  private static readonly websocketKey = /^[A-Za-z0-9+/]{22}==$/;
  /** Seconds since 1970 have 10 digits until the year 2286. The page adds the milliseconds as a fraction. */
  private static readonly seconds = /^\d{10}(?:\.\d+)?$/;
  /** The first line of the block of a frame. */
  private static readonly frameLine = "WebSocket frame from the page";

  /** The text of the requests and of the frames that the page sent, in their order. */
  static of(requests: readonly ReceivedRequest[], frames: readonly string[]): string {
    const sorted = requests.toSorted((first, second) => RequestText.compare(RequestText.requestLine(first), RequestText.requestLine(second)));
    const blocks = [
      ...sorted.map((request) => RequestText.requestBlock(request)),
      ...frames.map((frame) => `${RequestText.frameLine}\n${RequestText.jsonText(frame)}`),
    ];
    return RequestText.numberUuids(blocks.join("\n\n"));
  }

  private static requestLine({ method, target }: ReceivedRequest): string {
    return `${method} ${target}`;
  }

  /** The order of two texts by their characters, the same in each locale. */
  private static compare(first: string, second: string): number {
    if (first === second) return 0;
    return first < second ? -1 : 1;
  }

  /** The request line and the headers, and then an empty line and the body when the request has a body. */
  private static requestBlock(request: ReceivedRequest): string {
    const { headers, body } = request;
    const lines = [RequestText.requestLine(request), ...headers.map(([name, value]) => `${name}: ${RequestText.headerValue(name, value, body)}`)];
    return (body.length === 0 ? lines : [...lines, "", RequestText.jsonText(body.toString("utf8"))]).join("\n");
  }

  private static headerValue(name: string, value: string, body: Buffer): string {
    switch (name.toLowerCase()) {
      case "sec-websocket-key":
        return RequestText.websocketKey.test(value) ? "<websocket key>" : value;
      case "content-length":
        return value === String(body.length) ? "<length of the body>" : value;
      default:
        return value;
    }
  }

  /** Compact JSON with each value on its own line, and a placeholder for each time in a `create_time` field. Other text stays as it is. */
  private static jsonText(text: string): string {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return text;
    }
    if (JSON.stringify(json) !== text) return text;
    return JSON.stringify(json, (key: string, value: unknown) => (key === "create_time" && RequestText.isSeconds(value) ? "<seconds since 1970>" : value), 2);
  }

  private static isSeconds(value: unknown): boolean {
    return typeof value === "number" && RequestText.seconds.test(String(value));
  }

  private static numberUuids(text: string): string {
    const numbers = new Map<string, number>();
    return text.replace(RequestText.uuid, (uuid) => {
      const number = numbers.get(uuid) ?? numbers.size + 1;
      numbers.set(uuid, number);
      return `<uuid ${number}>`;
    });
  }
}
