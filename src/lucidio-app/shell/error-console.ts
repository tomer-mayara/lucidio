import { constants } from "node:os";
import type { MacDiscoveryFailure, MacLaunchFailure } from "./mac-app-launch.ts";
import type { BarFailure } from "./product-bar.ts";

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
 * The reason codes that the shell itself gives in a diagnostic: `save-failed`
 * of `app-state` (`WindowPages`), the failures of the title bar
 * (`ProductBar`), and the failures of a Mac app (`MacAppLaunch` and
 * `MacAppLauncher`).
 */
type ShellReason = "save-failed" | BarFailure | MacLaunchFailure["reason"] | MacDiscoveryFailure["reason"];

/** The values of an error that can go to the console, before the check. */
interface CauseValues {
  readonly name: unknown;
  readonly reason: unknown;
  readonly code: unknown;
  readonly errno: unknown;
}

/**
 * The console errors of the app (ticket ER24). Each error is one line: the
 * operation, then `product=` when one product failed, then the safe cause of
 * the error. The safe cause has only these values of the error, each one
 * only when it is a known value:
 *
 * - `name`: the name of a built-in error of JavaScript, for example `Error`
 *   or `TypeError`, or the DOM error `AbortError` or `TimeoutError`;
 * - `reason`: a reason code that the shell itself gives in a diagnostic, for
 *   example `save-failed`;
 * - `code`: a system error code that Node knows, for example `ENOSPC`, or
 *   the code of a net error of Chromium, for example
 *   `ERR_NAME_NOT_RESOLVED`, only with its negative number in `errno`, as
 *   Electron gives a failed load;
 * - `errno`: a whole number, for example the number of that net error or
 *   system error, only when the line has the code.
 *
 * A page or the network can give a value with only letters, digits and
 * dashes, for example the ID of a conversation or a value of a query. Thus
 * the console prints no other name, reason or code, and no `errno` without
 * its code. For example, a code of
 * Node such as `ERR_STREAM_DESTROYED` has no number, so the line does not
 * show it. The line has no message, no stack, no cause and no other value of
 * the error: Electron and the network put the full address of a page, with
 * its path, query and fragment, in them. When a value of the error cannot
 * be read, for example when a getter throws, the line has no safe cause, and
 * the report does not throw. Thus a failure of the console does not stop
 * what the app does after a failure, for example the stop after a failed
 * start.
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
 * The process warning of Electron for a failed load does not come here.
 * Node writes it, with no part of the address: see `LoadWarning`.
 */
export class ErrorConsole {
  /** The names of the built-in errors of JavaScript, and of the two DOM errors that Node and Electron give. */
  private static readonly names: ReadonlySet<unknown> = new Set([
    "Error",
    "TypeError",
    "RangeError",
    "ReferenceError",
    "SyntaxError",
    "URIError",
    "EvalError",
    "AggregateError",
    "AbortError",
    "TimeoutError",
  ]);
  /** Each reason code of the shell. The type check fails when a reason of the shell is not here. */
  private static readonly reasons: Readonly<Record<ShellReason, true>> = {
    "save-failed": true,
    "renderer-gone": true,
    "load-failed": true,
    unavailable: true,
    failed: true,
    "discovery-failed": true,
  };
  /** The form of the code of a net error of Chromium. */
  private static readonly netError = /^ERR_[A-Z0-9_]+$/;

  constructor(private readonly output: ConsoleOutput) {}

  /** Writes the line of one console error. */
  readonly report: ConsoleReport = (operation, error, product) => {
    this.output.error(ErrorConsole.text(operation, product, error));
  };

  /** The text of the line: the operation, the product, and the safe cause of `error`. */
  private static text(operation: string, product: string | undefined, error: unknown): string {
    const parts = [operation];
    if (product !== undefined) parts.push(`product=${product}`);
    const values = ErrorConsole.values(error);
    if (values !== undefined) parts.push(...ErrorConsole.cause(values));
    return parts.join(" ");
  }

  /** The values of `error` that can go to the console. Undefined when it is not an object, or when a value cannot be read. */
  private static values(error: unknown): CauseValues | undefined {
    if (typeof error !== "object" || error === null) return undefined;
    try {
      return { name: Reflect.get(error, "name"), reason: Reflect.get(error, "reason"), code: Reflect.get(error, "code"), errno: Reflect.get(error, "errno") };
    } catch {
      // A getter or a proxy threw. Its error can have a part of an address, so the line does not show it.
      return undefined;
    }
  }

  /** The safe cause: each value that is a known value. */
  private static cause({ name, reason, code, errno }: CauseValues): string[] {
    const cause: string[] = [];
    if (typeof name === "string" && ErrorConsole.names.has(name)) cause.push(`name=${name}`);
    if (typeof reason === "string" && Object.hasOwn(ErrorConsole.reasons, reason)) cause.push(`reason=${reason}`);
    // A number alone can be a part of an address, so errno goes with a known code only.
    if (typeof code === "string" && ErrorConsole.isKnownCode(code, errno)) {
      cause.push(`code=${code}`);
      if (Number.isInteger(errno)) cause.push(`errno=${String(errno)}`);
    }
    return cause;
  }

  /** True for a system error code that Node knows, or for the code of a net error of Chromium with its negative number. */
  private static isKnownCode(code: string, errno: unknown): boolean {
    if (Object.hasOwn(constants.errno, code)) return true;
    return ErrorConsole.netError.test(code) && typeof errno === "number" && Number.isInteger(errno) && errno < 0;
  }
}
