/** The part of a process that gives the process warnings. The `process` of Node is one. */
export interface WarningSource {
  emitWarning(warning: string | Error, ...details: unknown[]): void;
}

/**
 * The process warning of Electron for a failed load, with no part of the
 * address of the page (ticket ER24).
 *
 * For each load of a page that fails with a net error other than
 * `ERR_ABORTED`, Electron 45 calls `process.emitWarning("Failed to load URL:
 * <address> with error: <net error>", "electron", "")`. The address is the
 * full address of the page, with its path, query and fragment. Electron
 * reads `process.emitWarning` at each call.
 *
 * `hideAddress()` changes only that call: it gives the warning "Electron
 * could not load a page." of the same type in its place. Node then gives that
 * warning to the listeners of `warning`, as each other warning. Thus:
 *
 * - the default writer of Node writes it, and with `--no-warnings` or
 *   `NODE_NO_WARNINGS=1` nothing writes it;
 * - each other listener gets it with no part of the address;
 * - a listener of one warning, and a listener that was removed, act as the
 *   emitter of Node says.
 *
 * Each other warning, for example a deprecation, goes to Node unchanged.
 *
 * The warning does not tell the net error. The message of Electron has the
 * code of the net error but not its number, and `ErrorConsole` shows the code
 * of a net error only with its number. The console line of the failed load of
 * the AI product has both: see `WindowPages`.
 */
export class LoadWarning {
  /** The type of the warnings of Electron. */
  private static readonly type = "electron";
  /** The start of the message of a load warning of Electron. */
  private static readonly loadFailure = "Failed to load URL: ";
  /** The message of the warning in place of the load warning. */
  private static readonly message = "Electron could not load a page.";

  /** Changes the load warning of Electron in the warnings of `source`. */
  static hideAddress(source: WarningSource): void {
    const emit = source.emitWarning.bind(source);
    source.emitWarning = (warning, ...details) => {
      if (LoadWarning.isLoadWarning(warning, details)) emit(LoadWarning.message, LoadWarning.type);
      else emit(warning, ...details);
    };
  }

  /** True for the call of Electron for a failed load: a message that starts as the load warning, of the type of Electron. */
  private static isLoadWarning(warning: string | Error, [type]: readonly unknown[]): boolean {
    return type === LoadWarning.type && typeof warning === "string" && warning.startsWith(LoadWarning.loadFailure);
  }
}
