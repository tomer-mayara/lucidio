import type { Exchange, ResponseHead } from "./exchange.ts";
import { RequestGap } from "./gap-line.ts";
import { JsonObject } from "./json-object.ts";
import type { Actor, LineWriter } from "./line-writer.ts";
import type { LostCause } from "./network-event.ts";

/**
 * A request whose JSON response body the reader reads as text, at the end of
 * the response, for example the account request of an AI product. A body
 * that is not a JSON object gives nothing, unless the subclass writes a gap
 * line for it (see `notAnObject()`). A body that the tap could not get gives
 * only a not-available gap line (plan, rule 14): the end of the request then
 * reads no body. A failure, a redirect and a stop of the capture give no
 * line here. The reader makes the exchange at the request event, and each
 * line of the exchange names the user at that event (ticket ER07).
 */
export abstract class JsonResponse implements Exchange {
  /** The user at the request event. */
  protected readonly actor: Actor;
  /** The body so far. Undefined when the tap could not get it. */
  private body: string | undefined = "";

  constructor(
    /** The method, the origin and the path of the request. */
    protected readonly endpoint: string,
    protected readonly lines: LineWriter,
  ) {
    this.actor = lines.actor();
  }

  response(_time: string, _head: ResponseHead): void {}

  data(_time: string, text: string): void {
    if (this.body !== undefined) this.body += text;
  }

  finished(time: string): void {
    if (this.body === undefined) return;
    const body = JsonObject.parse(this.body);
    if (body === undefined) this.notAnObject(time);
    else this.read(body, time);
  }

  failed(): void {}

  redirected(): void {}

  responseLost(time: string, cause: LostCause): void {
    this.body = undefined;
    this.lines.write(RequestGap.lostResponse(cause).line(this.lines.stamp(time, this.actor), this.endpoint));
  }

  captureStopped(): void {}

  /** Reads the complete body, a JSON object, at `time`: the end of the response. */
  protected abstract read(body: JsonObject, time: string): void;

  /** The complete body is not a JSON object, at `time`: the end of the response. The default gives no line. */
  protected notAnObject(_time: string): void {}
}
