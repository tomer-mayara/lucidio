import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { inspect } from "node:util";

/**
 * Placeholder keys for the tests, and the checks that no message, JSON text
 * or console form shows a key (plan of Phase 0 task 6, rule 10). Each key is
 * new and random. No test writes a key to a file or to a message.
 */
export class TestPlaceholderKey {
  /** A part of a key in a message: 16 hex digits or more. A message of the settings has no such run. */
  private static readonly keyPart = /[0-9A-Fa-f]{16}/;

  /** A new key: 64 hex digits, as `openssl rand -hex 32` makes it. */
  static make(): string {
    return randomBytes(32).toString("hex");
  }

  /** Wrong values of the setting, made from `key`: a digit too few or too many, a letter that is not hex, white space, and `0x` first. */
  static wrongValues(key: string): string[] {
    const short = key.slice(1);
    return [short, `${key}0`, `${short}g`, ` ${short}`, `${short}\n`, `0x${key.slice(2)}`];
  }

  /**
   * Fails when `read` does not stop the start with an error that names the
   * setting `LUCIDIO_PLACEHOLDER_KEY` and `also`, or when the message has a
   * part of a key. `what` names the case for the message.
   */
  static assertStops(read: () => unknown, what: string, also = "LUCIDIO_PLACEHOLDER_KEY"): void {
    assert.throws(
      read,
      (error: unknown) =>
        error instanceof Error && error.message.includes("LUCIDIO_PLACEHOLDER_KEY") && error.message.includes(also) && !TestPlaceholderKey.keyPart.test(error.message),
      `${what} did not stop the start, or the message has a part of the key`,
    );
  }

  /**
   * Fails when the JSON text or the console form of `value`, also with its
   * hidden properties, has `key`, in capital letters or not. The message
   * names the value, and does not show the key.
   */
  static assertHidden(value: unknown, key: string, what: string): void {
    const forms = { "JSON text": JSON.stringify(value) ?? "", "console form": inspect(value, { depth: 10, showHidden: true }) };
    for (const [form, shown] of Object.entries(forms)) {
      assert.ok(!shown.toLowerCase().includes(key.toLowerCase()), `The ${form} of ${what} has the placeholder key`);
    }
  }
}
