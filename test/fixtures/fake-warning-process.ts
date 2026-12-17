import { EventEmitter } from "node:events";
import type { WarningSource } from "../../src/lucidio-app/shell/load-warning.ts";

/**
 * The warnings of a process, as Node gives them (ticket ER24):
 * `emitWarning()` makes an `Error` whose name is the type of the warning, and
 * the emitter gives it to each listener of `warning`. With the warnings on,
 * the default writer of Node is a listener that writes each warning to the
 * console. With `--no-warnings` or `NODE_NO_WARNINGS=1`, Node adds no default
 * writer. Node gives the event after the call, and this class during the
 * call.
 */
export class FakeWarningProcess extends EventEmitter<{ warning: [Error] }> implements WarningSource {
  /** Each line of the console of the process. */
  readonly console: string[] = [];

  constructor({ warnings }: { readonly warnings: boolean }) {
    super();
    if (warnings) this.on("warning", (warning) => this.console.push(`(node:1) ${warning.name}: ${warning.message}`));
  }

  emitWarning(warning: string | Error, ...details: unknown[]): void {
    const [type, code] = details;
    const value = typeof warning === "string" ? Object.assign(new Error(warning), { name: typeof type === "string" ? type : "Warning" }) : warning;
    if (typeof code === "string") Object.assign(value, { code });
    this.emit("warning", value);
  }
}
