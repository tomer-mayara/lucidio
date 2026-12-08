import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { CheckConsole } from "./check-report.ts";
import { CollectorContainer } from "./collector-container.ts";
import { type CollectorOutput, CollectorFileTail } from "./collector-file.ts";
import type { DockerCommand } from "./docker-command.ts";
import { LiveRecord } from "./live-record.ts";
import { LiveSummary } from "./live-summary.ts";
import { LocalPort } from "./local-port.ts";

/** Takes the lines of the live helper. The program gives its stdout and its stderr, and a test keeps the lines. */
export interface LiveConsole extends CheckConsole {
  /** Writes an error. Then the exit code of the helper is 1. */
  error(text: string): void;
}

/** What the live helper needs. */
interface LiveCollectorOptions {
  readonly docker: DockerCommand;
  readonly console: LiveConsole;
  /** The port of 127.0.0.1 where the Collector listens. */
  readonly port: number;
  /** Stops the helper, for example after Ctrl+C. Then the helper gives the summary, and removes the container and the temporary folder. */
  readonly signal: AbortSignal;
  /** The time between two reads of the file of the Collector, in ms. The default is 2 s. */
  readonly readIntervalMs?: number;
  /** The longest wait for the first answer of the Collector, in ms. The default is 60 s. */
  readonly startTimeoutMs?: number;
  /** The folder for the temporary folder of the run. The default is the temporary folder of the system. */
  readonly temporaryParent?: string;
}

/**
 * The live helper of item 8 (plan of the policy file and the OTEL records,
 * item 8). The owner runs the real app with a real policy file and real
 * ChatGPT. The app sends its records to the Collector of the helper:
 *
 * 1. The helper removes the container and the temporary folders of an
 *    earlier run that did not end, and says so.
 * 2. It starts the Collector of item 7 in the container
 *    `lucidio-collector-live`, on the port of 127.0.0.1 of the owner. The
 *    Collector accepts only the test key of the live check. The key goes
 *    only to the environment of the container.
 * 3. About each 2 seconds, it copies the file of the Collector to the
 *    temporary folder of the run, and writes one line for each new record,
 *    with `LiveRecord`. Thus it never writes a text of the conversations.
 *    When the owner pauses the container, it writes one line. When the
 *    container runs again, it writes one line, and reads again.
 * 4. When the signal stops it, it stops the Collector, which then writes
 *    each record that it holds, shows the last records, and writes the
 *    summary of `LiveSummary`.
 * 5. It removes the container and deletes the temporary folder. Thus no
 *    copy of the records stays after the end.
 *
 * The helper does not count the requests that the Collector refused with
 * 401: the log of the Collector does not give them, and the metrics of the
 * Collector count the requests of each program on the laptop.
 */
export class LiveCollector {
  /** The name of the container. The commands that pause the Collector use it. */
  static readonly containerName = "lucidio-collector-live";
  /** The test key of the live check. It is a fixed placeholder, not a secret: the steps of item 8 and the policy file of the owner have it. */
  static readonly key = "test-key-live-check";
  private static readonly folderPrefix = "lucidio-collector-live-";
  private static readonly readIntervalMs = 2000;
  private static readonly startTimeoutMs = 60_000;
  /** The longest wait until Docker frees the port of a removed container, in ms. */
  private static readonly portWaitMs = 2000;
  private static readonly portTryIntervalMs = 100;

  private readonly summary = new LiveSummary();
  private readonly tail = new CollectorFileTail();
  private container: CollectorContainer | undefined;
  /** The time of the last start of the container. When it changes, the Collector has a new file. */
  private startedAt: string | undefined;
  /** False after a read that failed, until a read is successful again. */
  private readable = true;
  private failed = false;

  constructor(private readonly options: LiveCollectorOptions) {}

  /** Runs the helper until the signal stops it. Resolves with the exit code: 0, or 1 after an error. */
  async run(): Promise<number> {
    this.line("Lucidio: the live Collector of item 8 (plan of the policy file and the OTEL records).");
    this.line(`The image of the Collector: ${CollectorContainer.image}`);
    let folder: string | undefined;
    try {
      this.deleteEarlierFolders();
      const removed = await this.removeEarlierContainer();
      if (await this.portInUse(removed)) {
        const { port } = this.options;
        this.error(`The port ${port} of 127.0.0.1 is in use by another program. Stop that program, or start the helper with another port: --port <1024 to 65535>. Then use that port in the address of the policy file.`);
        return 1;
      }
      folder = mkdtempSync(join(this.temporaryParent, LiveCollector.folderPrefix));
      const copy = join(folder, "records.jsonl");
      const container = await this.start(folder);
      await this.watch(container, copy);
      await this.finish(container, copy);
    } catch (error) {
      // After the signal, a docker command can stop with it. That is not an error of the helper.
      if (!this.options.signal.aborted) this.error(LiveCollector.message(error));
    } finally {
      if (folder !== undefined) await this.cleanUp(folder);
    }
    return this.failed ? 1 : 0;
  }

  private get temporaryParent(): string {
    return this.options.temporaryParent ?? tmpdir();
  }

  /** Deletes the temporary folders of an earlier run that did not end: they can have copies of records. */
  private deleteEarlierFolders(): void {
    const earlier = readdirSync(this.temporaryParent).filter((name) => name.startsWith(LiveCollector.folderPrefix));
    for (const name of earlier) rmSync(join(this.temporaryParent, name), { recursive: true, force: true });
    if (earlier.length > 0) this.line(`Deleted ${earlier.length === 1 ? "1 temporary folder" : `${earlier.length} temporary folders`} of an earlier run of the helper.`);
  }

  /** Removes the container of an earlier run that did not end. Resolves with true when Docker had it. */
  private async removeEarlierContainer(): Promise<boolean> {
    const removed = await CollectorContainer.removeEarlier(this.options.docker, LiveCollector.containerName);
    if (removed) this.line(`Removed the container ${LiveCollector.containerName} of an earlier run.`);
    return removed;
  }

  /** True when another program uses the port. After the removal of a container, Docker frees its port a short time later, so then the helper waits for the port. */
  private async portInUse(afterRemoval: boolean): Promise<boolean> {
    const end = Date.now() + (afterRemoval ? LiveCollector.portWaitMs : 0);
    while (await LocalPort.inUse(this.options.port)) {
      if (Date.now() >= end) return true;
      await delay(LiveCollector.portTryIntervalMs);
    }
    return false;
  }

  /** Starts the Collector, waits until it answers, and writes what the owner must know. */
  private async start(folder: string): Promise<CollectorContainer> {
    const { docker, port, signal, startTimeoutMs = LiveCollector.startTimeoutMs } = this.options;
    const name = LiveCollector.containerName;
    const container = await CollectorContainer.start({ docker, folder: join(folder, "container"), key: LiveCollector.key, timeoutMs: startTimeoutMs, signal, name, hostPort: port });
    this.container = container;
    const address = container.logsEndpoint;
    this.line(`The Collector listens at ${address}, only on 127.0.0.1, in the container ${name}.`);
    this.line("Use these fields in the policy file:");
    this.line(`  "otel": { "logsEndpoint": "${address}", "headers": { "Authorization": "<the value in the steps of item 8>" } }`);
    this.line(`The helper shows each record that the Collector gets, about each ${LiveCollector.seconds} seconds, with no text of the conversations.`);
    this.line(`To make OTEL unreachable: docker pause ${name}. To make it reachable again: docker unpause ${name}.`);
    this.line("To stop: press Ctrl+C. Then the helper shows the summary, and removes the container and its temporary folder.");
    return container;
  }

  /** Reads the new records about each 2 seconds, until the signal stops the helper. */
  private async watch(container: CollectorContainer, copy: string): Promise<void> {
    const { signal, readIntervalMs = LiveCollector.readIntervalMs } = this.options;
    while (!signal.aborted) {
      await this.read(container, copy);
      await delay(readIntervalMs, undefined, { signal }).catch(() => undefined);
    }
  }

  /** Shows the new records. When the helper cannot read the Collector, it writes one line, and one more line when it can read it again. */
  private async read(container: CollectorContainer, copy: string): Promise<void> {
    let output: CollectorOutput;
    try {
      output = await this.readNew(container, copy);
    } catch (error) {
      if (this.readable && !this.options.signal.aborted) {
        this.line(`The helper cannot read the Collector: ${LiveCollector.message(error)} It tries again about each ${LiveCollector.seconds} seconds.`);
      }
      this.readable = false;
      return;
    }
    if (!this.readable) this.line("The helper can read the Collector again.");
    this.readable = true;
    this.show(output);
  }

  /**
   * Copies the file of the Collector, and reads its new exports. Rejects when
   * the container does not run: `docker cp` copies the file of a paused
   * container, but the file does not change while the container is paused.
   */
  private async readNew(container: CollectorContainer, copy: string): Promise<CollectorOutput> {
    const { state, startedAt } = await container.status();
    if (state !== "running") throw new Error(`the container is ${state}.`);
    if (this.startedAt !== undefined && startedAt !== this.startedAt) {
      this.tail.restart();
      this.line("The container started again. Then the Collector writes a new file, and the helper reads it from its start.");
    }
    this.startedAt = startedAt;
    await container.copyOutput(copy);
    return this.tail.readNew(copy);
  }

  /** Writes one line for each new record, and adds it to the summary. The line has no text of the conversations. */
  private show(output: CollectorOutput): void {
    for (const problem of output.problems) this.line(`A problem of the file of the Collector: ${problem}.`);
    for (const record of output.records) {
      const live = LiveRecord.of(record);
      this.summary.add(live);
      this.line(live.line());
    }
  }

  /** Stops the Collector, so that it writes each record that it holds, shows the last records, and writes the summary. */
  private async finish(container: CollectorContainer, copy: string): Promise<void> {
    this.line("The helper stops the Collector, and reads the last records.");
    try {
      await container.stop();
      await container.copyOutput(copy);
      this.show(this.tail.readNew(copy));
    } catch (error) {
      this.error(`The helper could not read the last records: ${LiveCollector.message(error)}`);
    }
    for (const line of this.summary.lines()) this.line(line);
  }

  /** Removes the container and deletes the temporary folder, and checks that they are gone. */
  private async cleanUp(folder: string): Promise<void> {
    const name = LiveCollector.containerName;
    const problems: string[] = [];
    // When the removal fails, the check below finds the container.
    await this.container?.remove().catch(() => undefined);
    try {
      if (await CollectorContainer.exists(this.options.docker, name)) problems.push(`Docker still has the container ${name}. Remove it with: docker rm --force ${name}`);
    } catch (error) {
      problems.push(LiveCollector.message(error));
    }
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // The check below finds the folder.
    }
    if (existsSync(folder)) problems.push(`The temporary folder ${folder} is still on the disk. Delete it with: rm -r ${folder}`);
    for (const problem of problems) this.error(problem);
    if (problems.length === 0) this.line(`The container ${name} is removed, and the temporary folder is deleted.`);
  }

  private line(text: string): void {
    this.options.console.line(text);
  }

  private error(text: string): void {
    this.failed = true;
    this.options.console.error(text);
  }

  /** The time between two reads that the owner sees, in seconds. */
  private static get seconds(): number {
    return LiveCollector.readIntervalMs / 1000;
  }

  private static message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
