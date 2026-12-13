import type { Exchange } from "./exchange.ts";
import { RequestGap } from "./gap-line.ts";
import { JsonObject } from "./json-object.ts";
import type { LineWriter } from "./line-writer.ts";

/**
 * A request whose JSON response body the reader reads as text, at the end of
 * the response, for example the account request of an AI product. A body
 * that is not a JSON object gives nothing. A body that the tap could not get
 * gives a not-available gap line (plan, rule 14). Then no data comes, so the
 * end of the request reads no body. A failure, a redirect and a stop of the
 * capture give no line here.
 */
export abstract class JsonResponse implements Exchange {
  private body = "";

  constructor(
    /** The method, the origin and the path of the request. */
    private readonly endpoint: string,
    protected readonly lines: LineWriter,
  ) {}

  response(): void {}

  data(_time: string, text: string): void {
    this.body += text;
  }

  finished(): void {
    const body = JsonObject.parse(this.body);
    if (body !== undefined) this.read(body);
  }

  failed(): void {}

  redirected(): void {}

  responseLost(time: string): void {
    this.lines.write(RequestGap.lostResponse.line(this.lines.stamp(time), this.endpoint));
  }

  captureStopped(): void {}

  /** Reads the complete body, a JSON object. */
  protected abstract read(body: JsonObject): void;
}
