/** Checks the protocol of an address: http or https for a page, and ws or wss for a WebSocket. */
export class WebAddress {
  /** The address as a URL, when it is an http or https address. Else undefined. */
  static parse(address: string | undefined): URL | undefined {
    return WebAddress.withProtocol(address, "http:", "https:");
  }

  /**
   * The host of the address, for a console message, or a phrase when it is
   * not an http or https address. A message has the host only: the path and
   * the query of an address can have a one-time code or a token.
   */
  static hostForMessage(address: string): string {
    return WebAddress.parse(address)?.host ?? "an address that is not http or https";
  }

  /** The address as a URL, when it is a ws or wss address of a WebSocket. Else undefined. */
  static parseSocket(address: string | undefined): URL | undefined {
    return WebAddress.withProtocol(address, "ws:", "wss:");
  }

  private static withProtocol(address: string | undefined, ...protocols: readonly string[]): URL | undefined {
    const url = address !== undefined && URL.canParse(address) ? new URL(address) : undefined;
    return url !== undefined && protocols.includes(url.protocol) ? url : undefined;
  }
}
