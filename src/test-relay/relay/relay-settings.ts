import { isIP } from "node:net";
import { LinkKey } from "../link/link-key.ts";

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The settings that the test relay reads when it starts (plan of Phase 0 task
 * 6, rule 9):
 *
 * - `PORT`: the TCP port, from 0 to 65535. 0 gives a free port. A cloud host
 *   usually sets this variable.
 * - `HOST`: the IP address that the relay listens on. The default is
 *   127.0.0.1: then only programs on the same computer can call the relay. A
 *   cloud host usually needs 0.0.0.0.
 * - `TEST_RELAY_LINK_KEY`: the link key, with 32 characters or more. See
 *   `LinkKey`.
 *
 * A missing or wrong value stops the start. An empty variable is missing,
 * and `HOST` then gets its default.
 */
export class RelaySettings {
  private static readonly defaultHost = "127.0.0.1";
  private static readonly maxPort = 65_535;

  private constructor(
    readonly port: number,
    readonly host: string,
    readonly linkKey: LinkKey,
  ) {}

  /** The settings in the environment. Throws when a value is missing or wrong. */
  static read(environment: Environment): RelaySettings {
    return new RelaySettings(
      RelaySettings.portFrom(environment.PORT),
      RelaySettings.hostFrom(environment.HOST),
      LinkKey.from(environment[LinkKey.variable]),
    );
  }

  private static portFrom(value: string | undefined): number {
    const port = Number(value);
    if (!/^\d{1,5}$/.test(value ?? "") || port > RelaySettings.maxPort) throw new Error(`PORT must be a whole number from 0 to ${RelaySettings.maxPort}. 0 gives a free port.`);
    return port;
  }

  private static hostFrom(value: string | undefined): string {
    if (value === undefined || value === "") return RelaySettings.defaultHost;
    if (isIP(value) === 0 && value !== "localhost") throw new Error("HOST must be an IP address or localhost, for example 127.0.0.1 or 0.0.0.0.");
    return value;
  }
}
