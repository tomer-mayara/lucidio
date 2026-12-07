import { resolve } from "node:path";
import { KeyedPlaceholderNames } from "../../shared/keyed-placeholder-names.ts";
import { LinkKey } from "../link/link-key.ts";
import { LinkMessages } from "../link/link-messages.ts";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The settings that the laptop part reads when it starts (plan of Phase 0
 * task 6, rule 9):
 *
 * - `TEST_RELAY_URL`: the address of the relay, with `ws` or `wss`, for
 *   example `wss://relay.example.com`. The laptop part links to the path
 *   `/link` of this address. The address has no user, no password, no query
 *   and no fragment, because the link key is never in the address (rule 2).
 *   `ws` sends the link key with no encryption. Thus it is only for a relay
 *   on the same computer: `localhost`, `127.0.0.1` or `[::1]`.
 * - `TEST_RELAY_LINK_KEY`: the link key, with 32 characters or more. See
 *   `LinkKey`.
 * - `LUCIDIO_CALL_RECORD`: the folder of the call records (rule 7). A
 *   relative path starts at the working folder.
 * - `LUCIDIO_PLACEHOLDER_KEY`: optional. The run key of 64 hex digits. The
 *   placeholders of the call record get keyed names, as in the traffic file
 *   of the app (rule 10). Without it, the placeholders have numbers.
 *
 * A missing value of a necessary setting, or a wrong value, stops the start.
 * An empty variable is missing. No message has a key.
 */
export class LaptopSettings {
  private constructor(
    /** The address of the link on the relay. */
    readonly linkUrl: URL,
    readonly linkKey: LinkKey,
    /** An absolute path. */
    readonly callRecordFolder: string,
    /** The keyed names of the placeholders, or undefined for numbered placeholders (rule 10). */
    readonly placeholderNames: KeyedPlaceholderNames | undefined,
  ) {}

  /** The settings in the environment. Throws when a value is missing or wrong. */
  static read(environment: Environment): LaptopSettings {
    return new LaptopSettings(
      LaptopSettings.linkUrlFrom(environment.TEST_RELAY_URL),
      LinkKey.from(environment[LinkKey.variable]),
      LaptopSettings.folderFrom(environment.LUCIDIO_CALL_RECORD),
      KeyedPlaceholderNames.fromSetting(environment[KeyedPlaceholderNames.variable]),
    );
  }

  private static linkUrlFrom(value: string | undefined): URL {
    const relay = URL.parse(value ?? "");
    if (relay === null || (relay.protocol !== "ws:" && relay.protocol !== "wss:")) {
      throw new Error("TEST_RELAY_URL must be the ws or wss address of the relay, for example wss://relay.example.com.");
    }
    if (relay.username !== "" || relay.password !== "" || relay.search !== "" || relay.hash !== "") {
      throw new Error("TEST_RELAY_URL must have no user, no password, no query and no fragment. The link key goes only in the first message of the link.");
    }
    if (relay.protocol === "ws:" && !LaptopSettings.isThisComputer(relay.hostname)) {
      throw new Error("TEST_RELAY_URL must use wss for a relay on another computer, because the link key goes on the link.");
    }
    return new URL(LinkMessages.path, relay);
  }

  /** True for a host name of this computer: `localhost`, an IPv4 address that starts with 127, or `[::1]`. */
  private static isThisComputer(hostname: string): boolean {
    return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
  }

  private static folderFrom(value: string | undefined): string {
    if (value === undefined || value === "") throw new Error("LUCIDIO_CALL_RECORD is missing. Set the folder of the call records, outside the repository.");
    return resolve(value);
  }
}
