/** The kind of a placeholder. Each kind numbers its values from 1. */
type PlaceholderKind = "secret" | "jwt" | "email" | "uuid" | "id" | "hex";

/**
 * The port that names the placeholders of a redaction (plan of Phase 0 task
 * 6, rule 10). `kind` is the kind of the placeholder, for example `uuid`.
 * `value` is the value in the one form that the rules give each of its
 * forms, for example a UUID in small letters. `number` is the number of the
 * value in its kind, from 1. A name has no quote, no backslash and no white
 * space, and no rule of the redaction finds a value in it. For example
 * `<uuid-1>`, or `<uuid-k3f9a2c1d4e5b>` from `KeyedPlaceholderNames` in
 * `src/shared/`, which fits this port by its shape.
 */
export interface PlaceholderNames {
  name(kind: string, value: string, number: number): string;
}

/** The names of item 12, decision 4: the kind and the number of the value, for example `<uuid-1>`. */
export class NumberedPlaceholderNames implements PlaceholderNames {
  name(kind: string, _value: string, number: number): string {
    return `<${kind}-${number}>`;
  }
}

/**
 * The port that gets each query and each fragment that rule 2 of a
 * redaction removes, as the rule finds it in the text, for example
 * `?code=abc#top`, or `#state=abc` (ticket ER02). `offset` is the index of
 * the first character of the part in the text that the redaction gets, so
 * the port knows which characters the rule removes (review of ER02). The
 * rule gives no placeholder with the value, so the port `PlaceholderNames`
 * does not get it.
 */
export interface RemovedParts {
  removed(part: string, offset: number): void;
}

/**
 * The changes of length that rule 1 makes in a text: it replaces each value
 * of a key that names a secret with a placeholder. From them, an index in
 * the text after rule 1 gives the index of the same character in the text
 * before rule 1.
 */
class LengthChanges {
  /** For each value that rule 1 replaces, in the order of the text: the index of its end after rule 1, and the change of length of the text up to that end. */
  private readonly steps: { readonly end: number; readonly change: number }[] = [];
  /** The count of the steps before the last index that `before()` got. */
  private passed = 0;

  /** Rule 1 replaced a value that ends at `end` of the text before rule 1. The text after rule 1 has `added` more characters there. */
  replaced(end: number, added: number): void {
    const change = this.changeAfter(this.steps.length) + added;
    this.steps.push({ end: end + change, change });
  }

  /**
   * The index in the text before rule 1 of the character at this index of
   * the text after rule 1, which is not in a placeholder of rule 1. Give the
   * indexes in their order.
   */
  before(index: number): number {
    while (this.passed < this.steps.length && this.steps[this.passed].end <= index) this.passed += 1;
    return index - this.changeAfter(this.passed);
  }

  /** The change of length of the text after this count of steps. */
  private changeAfter(count: number): number {
    return count === 0 ? 0 : this.steps[count - 1].change;
  }
}

/**
 * Replaces the tokens and the IDs in a text of the traffic with placeholders
 * (plan, item 12, decision 4). The same value gets the same placeholder for
 * the life of the redaction, so that a person can follow an ID from one
 * request to the next. Each kind of placeholder numbers its values from 1:
 * `<secret-1>`, `<jwt-1>`, `<email-1>`, `<uuid-1>`, `<id-1>` and `<hex-1>`.
 * The redaction keeps the values only in memory.
 *
 * The port `PlaceholderNames` gives these names. With keyed names (plan of
 * Phase 0 task 6, rule 10), the same value gets the same placeholder also in
 * another redaction with the same key, for example `<uuid-k3f9a2c1d4e5b>`.
 *
 * The rules apply in this order. A placeholder matches no later rule.
 *
 * 1. The string value of a JSON key that contains `token`, `secret`,
 *    `password`, `authorization`, `cookie`, `credential`, `signature`, or
 *    `api`, `access` or `private` with `key`, also with `_` or `-` between
 *    them, as in `x-api-key`. In capital letters or not: `<secret-1>`. An
 *    empty string stays. This rule is the first, so that it reads each key as
 *    the original text shows it, also a key that names a secret only in its
 *    query or its fragment, as in `{"https://example.test/cb?token=x":"…"}`
 *    (review of ER02). Its placeholder fills all of a JSON string value, and
 *    an address ends at a quote, so this placeholder ends no address.
 * 2. All of the query and the fragment of an http, https, ws or wss address:
 *    `?<query>`, and no fragment. A `?` or a `#` can also be escaped, as
 *    `\u003f`, `\u003F` or `\u0023`, at each depth of JSON in a JSON
 *    string. This rule comes before each rule that gives a placeholder in a
 *    text (ticket ER02): a placeholder starts with `<`, which ends an address.
 *    Thus a placeholder of an earlier rule, in the path or in the query, or in
 *    the place of the scheme, would end the address before its query or its
 *    fragment.
 * 3. A JSON web token: `eyJ`, and two dots or more: `<jwt-1>`.
 * 4. The value after `Bearer `, when it has 8 characters or more:
 *    `<secret-1>`. A short word, as in "Bearer tokens", stays.
 * 5. An email address, also with `%40` in the place of `@`: `<email-1>`.
 * 6. A UUID: `<uuid-1>`.
 * 7. The random part of an ID with a prefix: letters, `_` or `-`, and then
 *    16 or more letters and digits. The prefix stays: `file_<id-1>`.
 * 8. 16 or more hex digits: `<hex-1>`. The digits of a JSON number stay, so
 *    that the JSON still parses.
 * 9. Another string of 32 or more of `[A-Za-z0-9+/_-]`, with a letter and a
 *    digit: `<secret-1>`. A string with no capital letter and with `/`, `_`
 *    or `-` is a path or a name, for example
 *    `/backend-api/connectors/v2/check_auth`, a path of ChatGPT. Then each
 *    part between these signs is checked alone. In a web address, each part
 *    of the host and of the path is checked alone.
 *
 * Each rule also finds its value in the JSON form of a text, at each depth
 * of JSON in a JSON string: `\"token\":\"…\"`, `https:\/\/host\/path?sig=…`.
 * A value never starts in an escape such as `\n` or `\u00e9`, and a
 * placeholder has no quote and no backslash. Thus a redacted JSON text still
 * parses.
 *
 * After an escaped backslash, as in `C:\\bob@example.com`, the rules cannot
 * know if `\b` is an escape. They read `b`, `f`, `n`, `r` or `t`, or `u` and
 * four hex digits, as the end of an escape, and check the value from the
 * next character. For example, this address becomes `C:\\b<email-1>`, and a
 * UUID that starts with `f` stays. See `start()`.
 *
 * The time of the redaction grows only with the length of the text, also for
 * a value of some MiB: see `run()` and `atLeast()`.
 *
 * The rules cannot find a name, a phone number or a postal address in a text.
 */
export class Redaction {
  /** An escape in an address in JSON form: `\/`, or `\u0026` in the place of `&`. */
  private static readonly addressEscape = String.raw`\\+(?:\/|u[0-9A-Fa-f]{4})`;

  /** An escape of `?` or `#` in JSON form, which ends the path of an address: `\u003f`, `\u003F` or `\u0023`, with one backslash or more. */
  private static readonly escapedQueryOrFragment = String.raw`\\+u00(?:3[Ff]|23)`;

  /** An escape in the path of an address: an escape in an address, but not of `?` or `#`. */
  private static readonly pathEscape = String.raw`\\+(?:\/|u(?!00(?:3[Ff]|23))[0-9A-Fa-f]{4})`;

  /** An http, https, ws or wss address up to the end of its path, also in JSON form: `https:\/\/host\/path`. */
  private static readonly address =
    String.raw`(?:[Hh][Tt][Tt][Pp][Ss]?|[Ww][Ss][Ss]?):(?:\\*\/){2}` + Redaction.run(String.raw`[^\s"'<>\x60\\?#]`, Redaction.pathEscape);

  /**
   * Rule 1: a JSON key that names a secret, and its string value. Group 1 is
   * the backslashes before each quote of the key, at its depth of JSON in
   * JSON strings. The value ends at the first quote with the same
   * backslashes. An escaped quote or backslash in the value has more. The
   * first lookahead finds a key before the second looks for a word in it, so
   * that a long string with many of these words takes a short time.
   */
  private static readonly secretKey = new RegExp(
    String.raw`(?<!\\)(\\*)"(?=[^"\\]*\1"\s*:\s*\1")(?=[^"\\]*?(?:token|secret|password|authorization|cookie|credential|signature|(?:api|access|private)[_-]?key))` +
      String.raw`([^"\\]*)\1"(\s*:\s*)\1"(` +
      Redaction.run(String.raw`[^"\\]`, String.raw`(?:(?=(\\+))\5[^"\\]|(?=((?:\1\\\1\\)*\1\\\1"))\6)`) +
      String.raw`(?:\1\\\1\\)*)\1"`,
    "gi",
  );

  /** Rule 2: an address up to its path, and its query or its fragment, which is not empty. */
  private static readonly query = new RegExp(
    String.raw`(${Redaction.address})((?:[?#]|${Redaction.escapedQueryOrFragment})(?=[^\s"'<>\x60\\]|${Redaction.addressEscape})${Redaction.run(String.raw`[^\s"'<>\x60\\]`, Redaction.addressEscape)})`,
    "g",
  );

  /** The start of a query, and not of a fragment: `?`, or its escape. */
  private static readonly queryStart = new RegExp(String.raw`^(?:\?|\\+u003[Ff])`);

  /** Rule 3: a JSON web token: `eyJ`, and two dots or more. */
  private static readonly jwt = new RegExp(String.raw`${Redaction.start(String.raw`\w-`)}eyJ[\w-]*\.[\w-]*\.[\w.-]*`, "g");

  /**
   * Rule 4: `Bearer`, and the value after it, of 8 characters or more. A
   * slash in it can be escaped. The pattern has no `i` flag, because the
   * flag would also apply to `start()`: then a value would not start after
   * an escaped backslash, as in `C:\\Bearer …`.
   */
  private static readonly bearer = new RegExp(
    String.raw`${Redaction.start("A-Za-z0-9")}([Bb][Ee][Aa][Rr][Ee][Rr]\s+)((?=(?:[\w.~+/-]|\\+\/){8})${Redaction.run(String.raw`[\w.~+/-]`, String.raw`\\+\/`)}=*)`,
    "g",
  );

  /** Rule 5: an email address. */
  private static readonly email = new RegExp(
    String.raw`${Redaction.start(String.raw`\w.%+-`)}[\w.%+-]+(?:@|%40)(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?![A-Za-z0-9-])`,
    "g",
  );

  /** Rule 6: a UUID. */
  private static readonly uuid = new RegExp(String.raw`${Redaction.start("A-Za-z0-9")}[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}(?![A-Za-z0-9])`, "g");

  /** Rule 7: the prefix of an ID, and its random part. */
  private static readonly prefixedId = new RegExp(String.raw`${Redaction.start("A-Za-z0-9")}([A-Za-z]+[_-])(${Redaction.atLeast("[A-Za-z0-9]", 16)})`, "g");

  /** Rule 8: 16 or more hex digits, but not the digits of a number with an exponent, such as `1.7976931348623157e+308`. */
  private static readonly hex = new RegExp(
    String.raw`${Redaction.start("A-Za-z0-9")}(?!\d+[eE][+-]?\d+(?![A-Za-z0-9]))${Redaction.atLeast("[0-9A-Fa-f]", 16)}(?![A-Za-z0-9])`,
    "g",
  );

  /** Rule 9: an address up to its path, as group 1, or else a long string. A slash in it can be escaped. */
  private static readonly longString = new RegExp(
    String.raw`(${Redaction.address})|${Redaction.start(String.raw`\w+/-`)}(?=(?:[\w+/-]|\\+\/){32})${Redaction.run(String.raw`[\w+/-]`, String.raw`\\+\/`)}`,
    "g",
  );

  /** In an address: a long run of letters, digits, `+`, `_` and `-`. */
  private static readonly addressPart = new RegExp(Redaction.start(String.raw`\w+-`) + Redaction.atLeast(String.raw`[\w+-]`, 32), "g");

  /** In a path or a name: a long part between `/`, `_` and `-`. */
  private static readonly namePart = new RegExp(Redaction.atLeast("[A-Za-z0-9+]", 32), "g");

  /** Before a JSON number: the start of the text, or `:`, `,` or `[`, and then white space, also escaped (`\n`), and a minus sign. */
  private static readonly beforeNumber = /(?<=(?:^|[:,[])\s*(?:\\+[nrt]\s*)*-?)/y;

  /** After a JSON number: white space, also escaped (`\n`), and then `,`, `}`, `]` or the end of the text. */
  private static readonly afterNumber = /\s*(?:\\+[nrt]\s*)*(?:[,}\]]|$)/y;

  /** For each kind, the number of each value that has a placeholder. */
  private readonly numbers: Readonly<Record<PlaceholderKind, Map<string, number>>> = {
    secret: new Map(),
    jwt: new Map(),
    email: new Map(),
    uuid: new Map(),
    id: new Map(),
    hex: new Map(),
  };

  /**
   * `names` names each placeholder. The default gives the numbered names of
   * item 12, for example `<uuid-1>`. `removedParts`, when there is one, gets
   * each query and each fragment that rule 2 removes.
   */
  constructor(
    private readonly names: PlaceholderNames = new NumberedPlaceholderNames(),
    private readonly removedParts?: RemovedParts,
  ) {}

  /** The text with each token and each ID replaced with its placeholder. */
  text(value: string): string {
    const changes = new LengthChanges();
    return value
      .replaceAll(Redaction.secretKey, (match, quote: string, key: string, colon: string, secret: string, _escape: string, _quote: string, offset: number) => {
        if (secret === "") return match;
        const replaced = `${quote}"${key}${quote}"${colon}${quote}"${this.placeholder("secret", Redaction.unescaped(secret))}${quote}"`;
        changes.replaced(offset + match.length, replaced.length - match.length);
        return replaced;
      })
      .replaceAll(Redaction.query, (_match, address: string, rest: string, offset: number) => {
        this.removedParts?.removed(rest, changes.before(offset + address.length));
        return Redaction.queryStart.test(rest) ? `${address}?<query>` : address;
      })
      .replaceAll(Redaction.jwt, (token) => this.placeholder("jwt", token))
      .replaceAll(Redaction.bearer, (_match, bearer: string, token: string) => bearer + this.placeholder("secret", Redaction.unescaped(token)))
      .replaceAll(Redaction.email, (email) => this.placeholder("email", email.toLowerCase().replace("%40", "@")))
      .replaceAll(Redaction.uuid, (uuid) => this.placeholder("uuid", uuid.toLowerCase()))
      .replaceAll(Redaction.prefixedId, (_match, prefix: string, random: string) => prefix + this.placeholder("id", random))
      .replaceAll(Redaction.hex, (digits, offset: number, text: string) =>
        Redaction.isJsonNumber(digits, offset, text) ? digits : this.placeholder("hex", digits.toLowerCase()),
      )
      .replaceAll(Redaction.longString, (match, address: string | undefined) =>
        address === undefined ? this.longString(match) : match.replaceAll(Redaction.addressPart, (part) => this.longString(part)),
      );
  }

  /**
   * Rule 9 for one string of 32 or more of `[A-Za-z0-9+/_-]`: its
   * placeholder when it has a letter and a digit. A path or a name, with no
   * capital letter and with `/`, `_` or `-`, keeps its parts, and only a
   * long part with a letter and a digit becomes a placeholder.
   */
  private longString(text: string): string {
    const value = Redaction.unescaped(text);
    if (value.length < 32 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) return text;
    if (!/[A-Z]/.test(value) && /[/_-]/.test(value)) return text.replaceAll(Redaction.namePart, (part) => this.longString(part));
    return this.placeholder("secret", value);
  }

  /** The placeholder of the value, from the port: the same for the same value, and the next number for a new value. */
  private placeholder(kind: PlaceholderKind, value: string): string {
    const values = this.numbers[kind];
    const number = values.get(value) ?? values.size + 1;
    values.set(value, number);
    return this.names.name(kind, value, number);
  }

  /**
   * The start of a value whose characters are `chars`. The character before
   * is not one of `chars` and not a backslash, unless it ends an escape of
   * JSON: the `n` of `\n`, or the last digit of `\u00e9`. After a backslash,
   * a value can start when it does not start an escape of JSON, as after the
   * escaped backslash in `C:\\0123…` or `C:\\user@…`. A `u` starts an escape
   * only with four hex digits after it. A value that starts with `b`, `f`,
   * `n`, `r` or `t`, or with `u` and four hex digits, does not start after a
   * backslash: in JSON in a JSON string, `\\n` can be the escape of a line
   * feed. Then a value can start at the next character.
   *
   * Use no `i` flag with this pattern: it would apply to the escape letters.
   */
  private static start(chars: string): string {
    return String.raw`(?:(?<!\\|[${chars}](?<!\\[bfnrt]|\\u[0-9A-Fa-f]{4}))|(?<=\\)(?![bfnrt"\\/]|u[0-9A-Fa-f]{4}))`;
  }

  /**
   * Zero or more characters of the class `chars` and escapes, as
   * `chars*(?:escape chars*)*`. The engine of regular expressions reads a
   * run of `chars` in one step, and keeps state only for each escape. With
   * one alternative for each character, `(?:chars|escape)*`, a value of some
   * MiB fills the stack of the engine: V8 throws a RangeError, and the engine
   * of Bun finds no match, so the value would stay. In Bun, a value with
   * about 200,000 escapes or more still stays, for example a secret of
   * 400 KiB of `a\"`. V8, which the app uses, does not have this limit at
   * these sizes.
   */
  private static run(chars: string, escape: string): string {
    return `${chars}*(?:${escape}${chars}*)*`;
  }

  /**
   * `count` or more characters of the class `chars`, as `chars{count}chars*`.
   * On a run of some MiB, V8 throws a RangeError for `chars{count,}`, but not
   * for this form.
   */
  private static atLeast(chars: string, count: number): string {
    return `${chars}{${count}}${chars}*`;
  }

  /** The value with no backslash, so that its JSON forms at each depth, for example `a\/b` and `a\\\/b`, get one placeholder. */
  private static unescaped(value: string): string {
    return value.replaceAll("\\", "");
  }

  /**
   * True when these digits are a part of a JSON number, so that a
   * placeholder would break the JSON: the fraction of a number, the whole
   * part before a fraction, or a whole number between `:`, `,` or `[` and
   * `,`, `}` or `]`. Rule 8 finds no number with an exponent.
   */
  private static isJsonNumber(digits: string, offset: number, text: string): boolean {
    if (!/^\d+$/.test(digits)) return false;
    const end = offset + digits.length;
    if (/\d\.$/.test(text.slice(Math.max(0, offset - 2), offset)) || /^\.\d/.test(text.slice(end, end + 2))) return true;
    return Redaction.matchesAt(Redaction.beforeNumber, text, offset) && Redaction.matchesAt(Redaction.afterNumber, text, end);
  }

  /** True when the sticky pattern matches the text at the index. */
  private static matchesAt(pattern: RegExp, text: string, index: number): boolean {
    pattern.lastIndex = index;
    return pattern.test(text);
  }
}
