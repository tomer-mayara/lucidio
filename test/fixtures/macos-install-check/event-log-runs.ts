import { join } from "node:path";
import type { InstallCheckFiles } from "./install-check-files.ts";
import type { InstallCheckPaths } from "./install-check-paths.ts";
import { InstallCheckRecord } from "./install-check-record.ts";

/**
 * The runs in the event log of a data folder, for the install check (work
 * item 5 of the macOS plan). The event log is the send buffer: a run file
 * `<start>_<run ID>.run.json` for each start of the app, with the run ID, the
 * start and the version, and its line files `<start>_<run ID>_<number>.jsonl`
 * (`BufferedEventLog`). This class reads only the run files. It never reads
 * a line file, because the lines have the conversations: it only counts
 * them and adds their sizes.
 */
export class EventLogRuns {
  private static readonly runFile = /^(.+)\.run\.json$/;

  constructor(private readonly files: InstallCheckFiles) {}

  /**
   * The lines of the runs in the data folder of the check. The helper reads
   * them only while the record tells that the data folder of the employee is
   * aside: then the data folder is the folder of the check.
   */
  linesOfTheCheck(paths: InstallCheckPaths): string[] {
    let aside: boolean;
    try {
      aside = new InstallCheckRecord(this.files, paths.record).read().dataFolder !== undefined;
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)];
    }
    if (!aside) return ["The helper reads the runs of the event log only while the data folder of the employee is aside."];
    return this.files.facts(paths.dataFolder) === undefined ? ["No data folder."] : this.lines(paths.dataFolder);
  }

  /** A line for each run of the event log in the data folder, in the order of the starts. */
  lines(dataFolder: string): string[] {
    const folder = join(dataFolder, "event-log");
    if (this.files.facts(folder)?.kind !== "folder") return ["No event log."];
    const names = this.files.names(folder);
    const runs = names.flatMap((name) => {
      const prefix = EventLogRuns.runFile.exec(name)?.[1];
      return prefix === undefined ? [] : [this.runLine(folder, name, names.filter((other) => other.startsWith(`${prefix}_`) && other.endsWith(".jsonl")))];
    });
    return runs.length === 0 ? ["No run in the event log."] : runs;
  }

  private runLine(folder: string, runFileName: string, lineFiles: readonly string[]): string {
    const bytes = lineFiles.reduce((sum, name) => sum + (this.files.facts(join(folder, name))?.size ?? 0), 0);
    const files = `${lineFiles.length} line file${lineFiles.length === 1 ? "" : "s"}, ${bytes} bytes`;
    let run: unknown;
    try {
      run = JSON.parse(this.files.readText(join(folder, runFileName)));
    } catch {
      run = undefined;
    }
    const { runId, start, appVersion } = (typeof run === "object" && run !== null ? run : {}) as Record<string, unknown>;
    if (typeof runId !== "string" || typeof start !== "string" || typeof appVersion !== "string") return `Run file ${runFileName}: not a run file. ${files}.`;
    return `Run ${start}, version ${appVersion}, ID ${runId.slice(0, 8)}: ${files}.`;
  }
}
