import type { NetworkReader } from "../../src/lucidio-app/capture/network-event.ts";

/**
 * Gives network events to a reader, as the network tap does, for requests to
 * one origin. Its clock goes forward 10 ms for each event. Each method
 * returns the time of its event.
 */
export class NetworkEventFeed {
  private now: number;

  constructor(
    private readonly reader: NetworkReader,
    private readonly origin: string,
    start = "2026-12-01T14:05:12.000Z",
  ) {
    this.now = Date.parse(start);
  }

  request(requestId: string, method: string, path: string, body?: string): string {
    const time = this.tick();
    const url = `${this.origin}${path}`;
    this.reader.receive({ kind: "request", requestId, time, method, url, ...(body === undefined ? {} : { body }) });
    return time;
  }

  response(requestId: string, status = 200, contentType = "text/event-stream"): string {
    const time = this.tick();
    this.reader.receive({ kind: "response", requestId, time, status, contentType });
    return time;
  }

  data(requestId: string, data: string): string {
    const time = this.tick();
    this.reader.receive({ kind: "data", requestId, time, data });
    return time;
  }

  finished(requestId: string): string {
    const time = this.tick();
    this.reader.receive({ kind: "finished", requestId, time });
    return time;
  }

  failed(requestId: string, errorText = "net::ERR_ABORTED"): string {
    const time = this.tick();
    this.reader.receive({ kind: "failed", requestId, time, errorText });
    return time;
  }

  private tick(): string {
    this.now += 10;
    return new Date(this.now).toISOString();
  }
}
