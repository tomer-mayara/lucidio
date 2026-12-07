import type { PlaceholderNames } from "../../src/lucidio-app/traffic-record/redaction.ts";

/** What a redaction gave to the port of the placeholder names for one placeholder. */
export interface NamedPlaceholder {
  readonly kind: string;
  readonly value: string;
  readonly number: number;
}

/**
 * A mock adapter of the port of the placeholder names (plan of Phase 0 task
 * 6, rule 10). It keeps what the redaction gives for each placeholder, in
 * their order, and names each placeholder `<kind-port-number>`. Such a name
 * matches no rule of the redaction.
 */
export class RecordingPlaceholderNames implements PlaceholderNames {
  /** What the redaction gave for each placeholder, in their order. */
  readonly named: NamedPlaceholder[] = [];

  name(kind: string, value: string, number: number): string {
    this.named.push({ kind, value, number });
    return `<${kind}-port-${number}>`;
  }
}
