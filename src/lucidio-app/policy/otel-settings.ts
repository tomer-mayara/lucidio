import { JsonFields } from "./json-fields.ts";

/**
 * The checks of `otel.logsEndpoint` (plan of the policy file and the OTEL
 * records, rule 2). Each error names the rule, never a value of the file.
 *
 * - **The form.** The JSON Schema accepts an `http` or `https` address in
 *   the `uri` format: RFC 3986, with only the characters that it permits.
 *   The app checks the same form. The address must also be one that the app
 *   can use, for example with a port up to 65535.
 * - **A host.** The `uri` format accepts an address with no host, for
 *   example `https://` or `https:///v1/logs`. The app refuses it.
 * - **No user name or password.** The `uri` format accepts
 *   `https://user:password@host/`. The app refuses it, because it puts a
 *   secret in the address. It also refuses an empty user name.
 * - **`http` only on the laptop.** Only an address on the laptop itself
 *   (`localhost`, `127.0.0.1` or `[::1]`) can be `http`, for a collector
 *   that runs on the laptop. The app compares the host that it would send
 *   to. Thus `http://[0:0:0:0:0:0:0:1]/` is on the laptop.
 */
export class OtelAddress {
  /** The hosts of the addresses on the laptop itself. */
  private static readonly laptopHosts: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
  /**
   * An `http` or `https` address in the form of RFC 3986. The group `userInfo`
   * is the user name and the password, with the "@" after them. The group
   * `host` is an IP literal in brackets, or a name.
   */
  private static readonly form = OtelAddress.makeForm();
  private static readonly notAddress = "must be an http or https address";

  /** The error of the logs endpoint, or undefined when the app can use it. */
  static error(value: unknown): string | undefined {
    const parts = typeof value === "string" ? OtelAddress.form.exec(value)?.groups : undefined;
    const host = parts?.["host"];
    if (typeof value !== "string" || host === undefined) return OtelAddress.notAddress;
    if (host === "") return "must have a host";
    if (parts?.["userInfo"] !== undefined) return "must have no user name or password";
    const url = URL.parse(value);
    if (url === null) return OtelAddress.notAddress;
    if (url.protocol === "http:" && !OtelAddress.laptopHosts.has(url.hostname)) return "must be https, except for an address on the laptop: localhost, 127.0.0.1 or [::1]";
    return undefined;
  }

  /**
   * `scheme://[userinfo@]host[:port]path[?query][#fragment]` of RFC 3986,
   * appendix A, with the scheme `http` or `https`. The browser parses the IP
   * literal of the host.
   */
  private static makeForm(): RegExp {
    // Unreserved characters, sub-delims, the extra characters, or a percent-encoded octet.
    const character = (extra: string): string => `(?:[A-Za-z0-9\\-._~!$&'()*+,;=${extra}]|%[0-9A-Fa-f]{2})`;
    const host = `\\[[0-9A-Fa-f:.]+\\]|${character("")}*`;
    const queryOrFragment = `${character(":@/?")}*`;
    return new RegExp(`^https?://(?<userInfo>${character(":")}*@)?(?<host>${host})(?::[0-9]*)?(?:/${character(":@")}*)*(?:\\?${queryOrFragment})?(?:#${queryOrFragment})?$`);
  }
}

/**
 * The checks of `otel.headers` (plan of the policy file and the OTEL
 * records, rule 2). The JSON Schema cannot check the names. Each error names
 * the rule, never a name or a value of the file: a header value can be a key.
 */
export class OtelHeaders {
  /** The headers that the app sets itself, in small letters. HTTP ignores the case of a header name. */
  private static readonly ownNames: ReadonlySet<string> = new Set(["content-type", "content-encoding", "content-length", "host", "user-agent"]);
  /** A header name: a token of RFC 9110, section 5.6.2. */
  private static readonly name = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  /**
   * A header value: only tabs, spaces and visible ASCII characters (U+0009,
   * and U+0020 to U+007E). It can be empty. `HeaderValue` in the contract.
   */
  private static readonly value = /^[\t\x20-\x7E]*$/;

  /** The errors of the headers, each one time. Empty when the app can use them. */
  static errors(value: unknown): string[] {
    const headers = JsonFields.of(value)?.entries();
    if (headers === undefined) return ["must be a JSON object"];
    const names = headers.map(([name]) => name);
    const smallNames = names.map((name) => name.toLowerCase());
    const values = headers.map(([, headerValue]) => headerValue);
    const errors: string[] = [];
    if (values.some((headerValue) => typeof headerValue !== "string")) errors.push("must have a text value for each name");
    if (smallNames.some((name) => OtelHeaders.ownNames.has(name))) {
      errors.push("has a name that the app sets itself: Content-Type, Content-Encoding, Content-Length, Host or User-Agent");
    }
    if (new Set(smallNames).size < names.length) errors.push("has two names that differ only in case");
    if (names.some((name) => !OtelHeaders.name.test(name))) errors.push("has a name that is not a valid HTTP header name");
    if (values.some((headerValue) => typeof headerValue === "string" && !OtelHeaders.value.test(headerValue))) {
      errors.push("has a value with a character that is not a tab, a space or a visible ASCII character");
    }
    return errors;
  }
}
