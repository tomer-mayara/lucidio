/**
 * Writes one console error of the shell (ticket ER24). `operation` is a text
 * of the app that tells what failed. It has no text of a page or of the
 * network. `error` is the error, or a diagnostic of the shell, when there is
 * one. `product` is the ID of the AI product or of the Mac app that failed,
 * when one product failed.
 */
export type ConsoleReport = (operation: string, error?: unknown, product?: string) => void;

/** Where the console lines go. The `console` of Node is one. */
export interface ConsoleOutput {
  error(text: string): void;
}

/**
 * The console errors of the app (ticket ER24). Each error is one line: the
 * operation, then `product=` when one product failed, then the safe cause of
 * the error. The safe cause has only these values of the error, each one
 * only when it has the fixed form:
 *
 * - `name`, for example `Error` or `TypeError`;
 * - `reason`, the reason code of a diagnostic of the shell, for example
 *   `save-failed`;
 * - `code`, for example the net error `ERR_NAME_NOT_RESOLVED` of a failed
 *   load in Electron, or the system error `ENOSPC`;
 * - `errno`, the number of that net error or system error.
 *
 * The fixed form of a name, a reason or a code is letters, digits, `_`, `-`
 * and `:`, so it has no address. `errno` is a whole number. The line has no
 * message, no stack, no cause and no other value of the error: Electron and
 * the network put the full address of a page, with its path, query and
 * fragment, in them.
 *
 * The owner accepted these limits on 17 December 2026:
 *
 * - The line keeps `reason`, so that a diagnostic of the shell (`app-state`,
 *   `title-bar`, `mac-app`) still tells why it failed.
 * - The line loses some facts of the message. For example, a failed open of
 *   the event log gives its `code` and `errno`, but not its path or its
 *   system call. A failed command of the debugger gives only `name=Error`,
 *   not the text of the command error.
 * - Four console texts do not show the safe cause of an error, because no
 *   page or network gives a part of them: the message of a wrong development
 *   setting at the start (`Lucidio did not start. …`), the log of a page in a
 *   development build, the error of the app icon, which names a file of the
 *   app, and the message of the policy file, which names its path. The
 *   message of the policy file comes here as an operation, unchanged.
 *
 * The process warning of Electron for a failed load also comes here: see
 * `WarningWriter`.
 */
export class ErrorConsole {
  /** The fixed form of a name, a reason or a code. */
  private static readonly fixedForm = /^[\w:-]+$/;

  constructor(private readonly output: ConsoleOutput) {}

  /** Writes the line of one console error. */
  readonly report: ConsoleReport = (operation, error, product) => {
    this.output.error(ErrorConsole.text(operation, product, error));
  };

  /** The text of the line: the operation, the product, and the safe cause of `error`. */
  private static text(operation: string, product: string | undefined, error: unknown): string {
    const parts = [operation];
    if (product !== undefined) parts.push(`product=${product}`);
    if (typeof error === "object" && error !== null) {
      for (const name of ["name", "reason", "code"]) {
        const value: unknown = Reflect.get(error, name);
        if (typeof value === "string" && ErrorConsole.fixedForm.test(value)) parts.push(`${name}=${value}`);
      }
      const errno: unknown = Reflect.get(error, "errno");
      if (Number.isInteger(errno)) parts.push(`errno=${String(errno)}`);
    }
    return parts.join(" ");
  }
}
