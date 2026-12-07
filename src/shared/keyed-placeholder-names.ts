import { createHmac, createSecretKey, type KeyObject } from "node:crypto";

/**
 * Names the placeholders of a redaction with a run key (plan of Phase 0 task
 * 6, rule 10, decision D6). A name is `<`, the kind, `-k`, the first 12 hex
 * digits of the HMAC-SHA-256 of the value with the key, and `>`, for example
 * `<uuid-k3f9a2c1d4e5b>`. The number of the value does not change the name.
 * Thus the same value and the same key give the same name in each process.
 * For example, the traffic file of the app and the call record of the laptop
 * part give one ID the same name. A person who does not have the key cannot
 * find the value from its name.
 *
 * The person makes the key at the start of the run, for example with
 * `openssl rand -hex 32`, and sets it in `LUCIDIO_PLACEHOLDER_KEY`. The key
 * is only in memory, and is lost at the end of the run. The class keeps it as
 * a key object of `node:crypto`, in a private field of JavaScript. Thus the
 * JSON text and the console form of the names do not show it, and no message
 * of an error has it.
 *
 * The class fits the port of the placeholder names of the redaction of the
 * app by its shape. Thus this file imports no folder of the project.
 */
export class KeyedPlaceholderNames {
  /** The name of the setting. */
  static readonly variable = "LUCIDIO_PLACEHOLDER_KEY";
  /** A key: 64 hex digits, in capital letters or not. */
  private static readonly keyText = /^[0-9A-Fa-f]{64}$/;
  /** The number of hex digits of the HMAC in a name. */
  private static readonly digits = 12;

  readonly #key: KeyObject;

  private constructor(key: KeyObject) {
    this.#key = key;
  }

  /**
   * The names for the value of the setting, or undefined when the value is
   * missing or empty. Throws when the value is not 64 hex digits.
   */
  static fromSetting(value: string | undefined): KeyedPlaceholderNames | undefined {
    if (value === undefined || value === "") return undefined;
    if (!KeyedPlaceholderNames.keyText.test(value)) {
      throw new Error(`${KeyedPlaceholderNames.variable} must have 64 hex digits. Make the key with openssl rand -hex 32.`);
    }
    return new KeyedPlaceholderNames(createSecretKey(Buffer.from(value, "hex")));
  }

  /** The name of the placeholder of the value. A name has no quote, no backslash and no white space. */
  name(kind: string, value: string): string {
    const digest = createHmac("sha256", this.#key).update(value, "utf8").digest("hex");
    return `<${kind}-k${digest.slice(0, KeyedPlaceholderNames.digits)}>`;
  }
}
