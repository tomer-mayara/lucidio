import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { type AppRun, BufferedEventLog } from "../../src/lucidio-app/audit-log/buffered-event-log.ts";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";

/**
 * A crash of the app between two writes to the event log. A child process
 * runs this file with the runtime of the test: Node runs it from `dist/`,
 * and Bun from `test/`. The child opens a `BufferedEventLog`, writes the
 * lines, and kills itself with SIGKILL before its next write. Thus the log
 * gets no `close()`, and the process gets no clean exit.
 */
export class EventLogCrash {
  // Only the child process runs this file as its main module.
  static {
    if (import.meta.main) EventLogCrash.crash(process.argv.slice(2));
  }

  /** The line with this seq, from 1, that the child writes. */
  static line(seq: number): CaptureRecord {
    return {
      formatVersion: 2,
      time: "2026-12-07T09:31:00.000Z",
      seq,
      product: "chatgpt-webapp",
      source: "browser",
      user: "alex@example.com",
      type: "prompt",
      threadId: "11111111-1111-4111-8111-111111111111",
      text: `Line ${seq}`,
    };
  }

  /**
   * Runs the child. It writes the lines with seq 1 to `lines` to a new log
   * of `run` in `folder`, and then crashes. Rejects when the child does not
   * end with SIGKILL, with its error output in the message.
   */
  static async run(folder: string, run: AppRun, lines: number): Promise<void> {
    const args = [folder, run.id, run.start.toISOString(), run.appVersion, String(lines)];
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let errors = "";
    child.stderr.on("data", (chunk: Buffer) => {
      errors += chunk.toString("utf8");
    });
    const [code, signal]: unknown[] = await once(child, "close");
    if (signal !== "SIGKILL") throw new Error(`The child ended with the code ${String(code)} and the signal ${String(signal)}, not with SIGKILL: ${errors}`);
  }

  /** In the child: writes the lines, and crashes before the next write. The arguments come from `run()`. */
  private static crash([folder = "", id = "", start = "", appVersion = "", lines = ""]: readonly string[]): void {
    const log = BufferedEventLog.open(folder, { id, start: new Date(start), appVersion }, new RecordSequence());
    const count = Number(lines);
    for (let seq = 1; seq <= count; seq += 1) log.write(EventLogCrash.line(seq));
    // The signal ends the process before kill() returns. Thus the next write never comes.
    process.kill(process.pid, "SIGKILL");
    log.write(EventLogCrash.line(count + 1));
  }
}
