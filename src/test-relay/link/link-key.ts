/**
 * The link key of the test relay (plan of Phase 0 task 6, rules 2 and 9). The
 * owner sets it by hand, in `TEST_RELAY_LINK_KEY`, in the cloud host and in
 * the terminal of the laptop part. It is never in a file of the repository.
 * A key has 32 characters or more.
 *
 * The class keeps the key in a private field of JavaScript. Thus the JSON
 * text and the console form of an object with a key do not show it, and no
 * message of an error has it.
 */
export class LinkKey {
  /** The name of the setting. */
  static readonly variable = "TEST_RELAY_LINK_KEY";
  private static readonly minimumLength = 32;

  readonly #text: string;

  private constructor(text: string) {
    this.#text = text;
  }

  /** The key in the value of the setting. Throws when the value is missing, empty or shorter than 32 characters. */
  static from(value: string | undefined): LinkKey {
    if (value === undefined || value === "") throw new Error(`${LinkKey.variable} is missing. Set the link key, with ${LinkKey.minimumLength} characters or more.`);
    if (value.length < LinkKey.minimumLength) throw new Error(`${LinkKey.variable} must have ${LinkKey.minimumLength} characters or more.`);
    return new LinkKey(value);
  }

  /** The key, for the first message of the laptop part and for the check of the relay. Do not write it to a file or a console. */
  text(): string {
    return this.#text;
  }
}
