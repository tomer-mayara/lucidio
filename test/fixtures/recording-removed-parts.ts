import type { RemovedParts } from "../../src/lucidio-app/traffic-record/redaction.ts";

/** What a redaction gave to the port of the removed parts for one query or one fragment. */
export interface RemovedPart {
  readonly part: string;
  readonly offset: number;
}

/**
 * A mock adapter of the port of the removed parts (ticket ER02). It keeps
 * each query and each fragment that the redaction removes, with its offset
 * in the text that the redaction got, in their order.
 */
export class RecordingRemovedParts implements RemovedParts {
  /** Each query and each fragment that the redaction removed, in their order. */
  readonly parts: RemovedPart[] = [];

  removed(part: string, offset: number): void {
    this.parts.push({ part, offset });
  }
}
