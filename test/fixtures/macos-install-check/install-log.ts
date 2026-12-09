import type { CheckConsole } from "../otel-collector/check-report.ts";
import type { InstallCheckFiles } from "./install-check-files.ts";
import { InstallCheckPaths } from "./install-check-paths.ts";
import { InstallCheckRecord } from "./install-check-record.ts";

/** What `InstallLog` uses. */
export interface InstallLogParts {
  readonly files: InstallCheckFiles;
  readonly paths: InstallCheckPaths;
  readonly console: CheckConsole;
}

/**
 * The command `install-log` of the install check (work item 5 of the macOS
 * plan). The installer writes what it does in /var/log/install.log, which
 * each account can read. The first command puts a mark at the end of the log
 * in the record. Each next command shows the lines after the mark, and puts
 * the mark at the end again. Thus the steps run it before and after each
 * install. The console of the helper removes the name of the Mac.
 */
export class InstallLog {
  /** The most lines that one command shows. */
  private static readonly mostLines = 300;

  constructor(private readonly parts: InstallLogParts) {}

  /** Shows the new lines, and gives the exit code. */
  show(): number {
    const { files, console } = this.parts;
    const record = new InstallCheckRecord(files, this.parts.paths.record);
    const data = record.read();
    const facts = files.facts(InstallCheckPaths.installLog);
    if (facts === undefined) {
      console.line(`There is no install log at ${InstallCheckPaths.installLog}.`);
      return 1;
    }
    if (data.installLogOffset === undefined) {
      record.write({ ...data, installLogOffset: facts.size });
      console.line("The mark is now at the end of the install log. Run install-log again after the install.");
      return 0;
    }
    let offset = data.installLogOffset;
    if (facts.size < offset) {
      console.line("The install log is smaller than at the mark: macOS started a new log. The helper reads it from the start.");
      offset = 0;
    }
    const { text, end } = files.readFrom(InstallCheckPaths.installLog, offset);
    const lines = text.split("\n").filter((line) => line.trim() !== "");
    console.line(`The install log has ${lines.length} new lines since the mark:`);
    for (const line of lines.slice(0, InstallLog.mostLines)) console.line(`  ${line}`);
    if (lines.length > InstallLog.mostLines) console.line(`  ... and ${lines.length - InstallLog.mostLines} more lines. They are in ${InstallCheckPaths.installLog}.`);
    record.write({ ...data, installLogOffset: end });
    return 0;
  }
}
