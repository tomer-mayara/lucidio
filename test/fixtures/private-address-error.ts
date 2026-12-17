import assert from "node:assert/strict";

/**
 * The errors of the tests of ticket ER24, "The console shows no private data
 * of an error". Each error has a fake private address of a conversation, with
 * a path, a query and a fragment, in its message, in its stack and in a nested
 * cause. No console line of the app may have a part of that address.
 */
export class PrivateAddressError {
  /** The fake private address. */
  static readonly address = "https://chatgpt.com/c/fake-thread?q=fake-secret#fake-part";
  /** The parts of the address that no console line may have: the path, the query and the fragment. */
  private static readonly parts = ["/c/fake-thread", "fake-thread", "?q=", "fake-secret", "#fake-part", "fake-part"];

  /**
   * An error of a failed load, as `webContents.loadURL()` of Electron gives
   * it: the net error and the address in its message and in `url`, and the
   * net error code and its number as separate values, in `code` and in
   * `errno`. The test adds a nested cause with the address.
   */
  static load(address: string = PrivateAddressError.address): Error {
    const error = new Error(`ERR_NAME_NOT_RESOLVED (-105) loading '${address}'`, { cause: PrivateAddressError.cause(address) });
    return Object.assign(error, { errno: -105, code: "ERR_NAME_NOT_RESOLVED", url: address });
  }

  /** An error with the address in its message, its stack and a nested cause, and with no code. */
  static plain(address: string = PrivateAddressError.address): Error {
    return new Error(`The test made the request for ${address} fail.`, { cause: PrivateAddressError.cause(address) });
  }

  /** Fails when a line has a part of the private address. */
  static assertNoPart(lines: readonly string[]): void {
    for (const line of lines) {
      for (const part of PrivateAddressError.parts) assert.equal(line.includes(part), false, `A console line has "${part}" of the private address: ${line}`);
    }
  }

  /** A cause with the address in its message, in its stack and in `url`. */
  private static cause(address: string): Error {
    return Object.assign(new Error(`The connection for ${address} closed.`), { url: address });
  }
}
