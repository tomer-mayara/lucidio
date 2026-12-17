import type { ConsoleReport } from "./error-console.ts";

/** A listener of the process warnings. */
type WarningListener = (warning: Error) => void;

/** The warning events of the process. The `process` of Node is one. */
export interface WarningEvents {
  listeners(event: "warning"): WarningListener[];
  removeListener(event: "warning", listener: WarningListener): unknown;
  on(event: "warning", listener: WarningListener): unknown;
}

/**
 * Writes the process warnings of the main process in place of the default
 * writer of Node (ticket ER24).
 *
 * For each load of a page that fails with a net error other than
 * `ERR_ABORTED`, Electron 45 calls `process.emitWarning("Failed to load URL:
 * <address> with error: <net error>", "electron")`. Node then gives a
 * `warning` event with a warning whose name is `electron`, and its default
 * listener writes "(node:<pid>) electron: Failed to load URL: …" to the
 * console, with the full address of the page. This class writes that warning
 * as one line of `ErrorConsole` with the net error, and no part of the
 * address. It gives each other warning, such as a deprecation, to the default
 * listener of Node, so that it writes it as before.
 */
export class WarningWriter {
  /** The operation of the console line. */
  private static readonly operation = "Electron could not load a page.";
  /** The start of the message of a load warning of Electron. */
  private static readonly loadFailure = "Failed to load URL: ";
  /** The net error at the end of the message of a load warning of Electron. */
  private static readonly netError = / with error: (\S+)$/;

  private constructor(
    private readonly defaults: readonly WarningListener[],
    private readonly report: ConsoleReport,
  ) {}

  /**
   * Takes the place of the default writer of the warnings of `events`. When
   * the process writes no warnings, for example with `--no-warnings`, it has
   * no default writer, and this changes nothing.
   */
  static replaceDefault(events: WarningEvents, report: ConsoleReport): void {
    const defaults = events.listeners("warning");
    if (defaults.length === 0) return;
    for (const listener of defaults) events.removeListener("warning", listener);
    const writer = new WarningWriter(defaults, report);
    events.on("warning", (warning) => {
      writer.write(warning);
    });
  }

  private write(warning: Error): void {
    if (warning.name !== "electron" || !warning.message.startsWith(WarningWriter.loadFailure)) {
      for (const listener of this.defaults) listener(warning);
      return;
    }
    // ErrorConsole writes the net error only when it has the fixed form.
    this.report(WarningWriter.operation, { code: WarningWriter.netError.exec(warning.message)?.[1] });
  }
}
