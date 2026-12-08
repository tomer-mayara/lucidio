/**
 * A JSON object of a policy document. It gives only the fields of the
 * object itself, never a field of its prototype.
 */
export class JsonFields {
  private constructor(private readonly value: object) {}

  /** The value as a JSON object, or undefined when it is not an object. A list is not an object. */
  static of(value: unknown): JsonFields | undefined {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? new JsonFields(value) : undefined;
  }

  /** The name and the value of each field, in the order of the document. */
  entries(): [name: string, value: unknown][] {
    return Object.entries(this.value);
  }

  /** The value of the field, or undefined when the object does not have it. */
  field(name: string): unknown {
    return Object.hasOwn(this.value, name) ? Reflect.get(this.value, name) : undefined;
  }
}
