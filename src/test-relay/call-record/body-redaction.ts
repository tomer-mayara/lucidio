import { NumberedPlaceholderNames, type PlaceholderNames, type Redaction } from "../../lucidio-app/traffic-record/redaction.ts";

/** A JSON object or a JSON array in a parsed body. The rules change its values in place. */
type JsonContainer = Record<string, unknown> | unknown[];

/** A container that the class must examine, and true when the container is a location or a part of one. */
interface Visit {
  readonly container: JsonContainer;
  readonly inLocation: boolean;
}

/**
 * Applies the data rules of the call record to each body (plan of Phase 0
 * task 6, rule 8). The call recorder gives it each request body and each
 * reply body. It holds one `Redaction` for the life of the laptop part. Thus
 * one value gets the same placeholder in each line of one call record. It
 * keeps the values only in memory.
 *
 * The rules apply in this order:
 *
 * 1. When the body is JSON: each member `openai/userLocation`, at each depth,
 *    keeps the names of its fields, and each value becomes `<removed>`. A
 *    field that is an object also keeps the names of its fields, at each
 *    depth. Each other value, also an array or null, becomes `<removed>`. A
 *    location that is not an object becomes `<removed>`.
 * 2. When the body is JSON: each string value of a member `openai/subject`,
 *    `openai/session` or `openai/organization` (fact F9), at each depth,
 *    gets a placeholder. When `Redaction` changes the value, the value gets
 *    the result of `Redaction`. Thus a UUID gets the same `<uuid-N>` as in
 *    each other place, and 16 or more digits get the same `<hex-N>`. When
 *    `Redaction` does not change the value, the value gets `<meta-id-N>`.
 *    The same value gets the same number, and a new value gets the next
 *    number, from 1. An empty string stays. The port of the placeholder
 *    names gives the name of `<meta-id-N>`, as it gives the names of
 *    `Redaction`. With keyed names (rule 10), it is `<meta-id-k…>`.
 * 3. Only when rule 1 or 2 changed a value, `JSON.stringify` writes the body
 *    again. Then the white space goes, and an escape such as `\u00e9` becomes
 *    its character. The keys that are integers come first. A key that occurs
 *    two times keeps only its last value. A number keeps only the precision
 *    of a JavaScript number. When no rule changed a value, the text stays as
 *    it came.
 * 4. `Redaction` replaces the tokens and the IDs in the whole body. A body
 *    that is not JSON gets only this rule.
 *
 * Rules 1 and 2 do not find a location or an ID in a body that is not JSON,
 * or in JSON text in a string of the body. `Redaction` cannot find a city
 * name.
 *
 * The class keeps the containers that it must examine in a list, and does not
 * call itself. Thus a deep body does not fill the stack of the engine.
 */
export class BodyRedaction {
  /** The member of rule 1. */
  private static readonly location = "openai/userLocation";
  /** The members of rule 2. */
  private static readonly metaIds: ReadonlySet<string> = new Set(["openai/subject", "openai/session", "openai/organization"]);
  /** The value of each field of a location after rule 1. */
  private static readonly removed = "<removed>";

  /** The kind of the placeholder of rule 2 when `Redaction` does not change the value. */
  private static readonly metaIdKind = "meta-id";

  /** The number of each ID that has a placeholder `<meta-id-N>`. */
  private readonly numbers = new Map<string, number>();

  /**
   * `names` names the placeholders `<meta-id-N>`. Give it the port of the
   * names of `redaction`, so that both use the same names. The default gives
   * the numbered names, for example `<meta-id-1>`.
   */
  constructor(
    private readonly redaction: Redaction,
    private readonly names: PlaceholderNames = new NumberedPlaceholderNames(),
  ) {}

  /** The body after the data rules. */
  body(text: string): string {
    const json = BodyRedaction.parse(text);
    const changed = json !== undefined && this.replaceIn(json);
    return this.redaction.text(changed ? JSON.stringify(json) : text);
  }

  /** Rules 1 and 2 on the JSON, in place. True when a rule changed a value. */
  private replaceIn(json: JsonContainer): boolean {
    let changed = false;
    const visits: Visit[] = [{ container: json, inLocation: false }];
    for (let visit = visits.pop(); visit !== undefined; visit = visits.pop()) {
      const { container, inLocation } = visit;
      if (Array.isArray(container)) {
        // Rule 1 replaces an array in a location as a whole. Thus this array is not in a location.
        for (const item of container) if (BodyRedaction.isContainer(item)) visits.push({ container: item, inLocation: false });
        continue;
      }
      for (const [name, value] of Object.entries(container)) {
        const partOfLocation = inLocation || name === BodyRedaction.location;
        const replaced = partOfLocation ? BodyRedaction.removedValue(value) : this.metaIdValue(name, value);
        if (replaced === undefined) {
          if (BodyRedaction.isContainer(value)) visits.push({ container: value, inLocation: partOfLocation });
        } else if (replaced !== value) {
          container[name] = replaced;
          changed = true;
        }
      }
    }
    return changed;
  }

  /** Rule 1 for a value in a location: `<removed>`, or undefined for an object, whose fields the class examines next. */
  private static removedValue(value: unknown): string | undefined {
    return BodyRedaction.isContainer(value) && !Array.isArray(value) ? undefined : BodyRedaction.removed;
  }

  /**
   * Rule 2 for the value of a member: its placeholder, or undefined when the
   * rule does not apply. `Redaction` gets the value as a JSON string, with its
   * quotes, as it gets the value in a body. Alone, 16 or more digits look
   * like a JSON number, and `Redaction` keeps a number. In quotes, they get
   * `<hex-N>`, as in each other string of the body.
   */
  private metaIdValue(name: string, value: unknown): string | undefined {
    if (!BodyRedaction.metaIds.has(name) || typeof value !== "string" || value === "") return undefined;
    const encoded = JSON.stringify(value);
    const redacted = this.redaction.text(encoded);
    if (redacted !== encoded) {
      // A redacted JSON text still parses, and a placeholder has no quote (see `Redaction`).
      const parsed: unknown = JSON.parse(redacted);
      if (typeof parsed === "string") return parsed;
    }
    const number = this.numbers.get(value) ?? this.numbers.size + 1;
    this.numbers.set(value, number);
    return this.names.name(BodyRedaction.metaIdKind, value, number);
  }

  /** The JSON object or the JSON array in the text. Undefined when the text is not JSON, or is a JSON value with no members. */
  private static parse(text: string): JsonContainer | undefined {
    try {
      const json: unknown = JSON.parse(text);
      return BodyRedaction.isContainer(json) ? json : undefined;
    } catch {
      return undefined;
    }
  }

  /** True for a JSON object or a JSON array. */
  private static isContainer(value: unknown): value is JsonContainer {
    return typeof value === "object" && value !== null;
  }
}
