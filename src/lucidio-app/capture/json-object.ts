/**
 * A JSON object from outside the app. Each method checks the type of a field
 * before it gives the field, and gives undefined for a field that is absent
 * or that has another type.
 */
export class JsonObject {
  private constructor(private readonly value: object) {}

  /** The value as a JSON object, or undefined when it is not an object. */
  static from(value: unknown): JsonObject | undefined {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? new JsonObject(value) : undefined;
  }

  /** The JSON text as an object, or undefined when it is not JSON or not an object. */
  static parse(text: string): JsonObject | undefined {
    return JsonObject.from(JsonObject.value(text));
  }

  /** The JSON text as an array, or undefined when it is not JSON or not an array. */
  static parseArray(text: string): readonly unknown[] | undefined {
    const value = JsonObject.value(text);
    return Array.isArray(value) ? value : undefined;
  }

  /** The value of the JSON text, or undefined when it is not JSON. */
  private static value(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  has(name: string): boolean {
    return Object.hasOwn(this.value, name);
  }

  field(name: string): unknown {
    return this.has(name) ? Reflect.get(this.value, name) : undefined;
  }

  string(name: string): string | undefined {
    const value = this.field(name);
    return typeof value === "string" ? value : undefined;
  }

  /** The field when it is a string with one character or more. */
  text(name: string): string | undefined {
    const value = this.string(name);
    return value === "" ? undefined : value;
  }

  number(name: string): number | undefined {
    const value = this.field(name);
    return typeof value === "number" ? value : undefined;
  }

  object(name: string): JsonObject | undefined {
    return JsonObject.from(this.field(name));
  }

  array(name: string): readonly unknown[] | undefined {
    const value = this.field(name);
    return Array.isArray(value) ? value : undefined;
  }
}
