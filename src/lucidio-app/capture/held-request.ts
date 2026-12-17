import type { BodyLost, NetworkEvent, RequestSent } from "./network-event.ts";

/** A held request whose request body the tap could not get: its request event, and the lost event of the body. */
interface LostRequestBody {
  readonly request: RequestSent;
  readonly lost: BodyLost;
}

/**
 * The request that a reader holds until the next event (plan, rule 14): a
 * request event with no body, of a request whose request body the reader
 * reads. When the tap could not get the body, the lost event comes right
 * after the request event. Thus, at the next event or at a stop of the
 * capture, the reader knows if the body is lost. When no lost event comes,
 * the request has a body of 0 bytes, or no body. Thus a lost body gives one
 * gap line, and not two. The reader holds one request at most.
 */
export class HeldRequest {
  private held: RequestSent | undefined;

  constructor(
    /** Starts a request whose body is not lost, at its request event or later. */
    private readonly start: (event: RequestSent) => void,
  ) {}

  /**
   * Takes a request event, after `release()`. When the event has no body,
   * as text or as bytes, but the reader reads the request body
   * (`readsBody`), the request waits for the next event. Another request
   * starts at once.
   */
  request(event: RequestSent, readsBody: boolean): void {
    if (readsBody && event.body === undefined && event.bytes === undefined) this.held = event;
    else this.start(event);
  }

  /**
   * Ends the wait of the held request, before `event`, or before a stop of
   * the capture when there is no event. Gives the held request and `event`
   * if `event` is the lost event of its request body: then the reader starts
   * it with the gap line of the lost body, with the cause of the lost event.
   * Otherwise the held request starts as usual, and this gives undefined.
   */
  release(event?: NetworkEvent): LostRequestBody | undefined {
    const { held } = this;
    this.held = undefined;
    if (held === undefined) return undefined;
    if (event?.kind === "lost" && event.body === "request" && event.requestId === held.requestId) return { request: held, lost: event };
    this.start(held);
    return undefined;
  }
}
