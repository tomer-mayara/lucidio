import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type AppRun, BufferedEventLog } from "../../../src/lucidio-app/audit-log/buffered-event-log.ts";
import { OtelSender } from "../../../src/lucidio-app/audit-log/otel-sender.ts";
import { type OtelDestination, OtlpLogExporter } from "../../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { RecordSequence } from "../../../src/lucidio-app/audit-log/record-sequence.ts";
import { FetchLogTransport } from "../fetch-log-transport.ts";
import { type CheckConsole, CheckReport, CheckStopped } from "./check-report.ts";
import { CollectorCheckLines, LineClock } from "./collector-check-lines.ts";
import { CollectorContainer } from "./collector-container.ts";
import { type CollectorOutput, CollectorFile } from "./collector-file.ts";
import type { DockerCommand } from "./docker-command.ts";
import { ExpectedRecords } from "./expected-records.ts";
import { RecordingLogTransport } from "./recording-log-transport.ts";
import { SendBufferFiles } from "./send-buffer-files.ts";

/** What the check needs. */
interface CollectorCheckOptions {
  readonly docker: DockerCommand;
  /** Takes the lines of the report. */
  readonly console: CheckConsole;
  /** The longest time of each wait, in ms. */
  readonly timeoutMs: number;
  /** The version of the app: the `service.version` of the records. */
  readonly appVersion: string;
  /** Stops the check. Then the check removes the container and the temporary folder. */
  readonly signal: AbortSignal;
}

/** The fields of a line. */
type LineFields = Readonly<Record<string, unknown>>;

/** What the Collector wrote: its file and its log. */
interface CollectorReading {
  readonly output: CollectorOutput;
  /** What the Collector wrote to stdout and stderr. */
  readonly collectorLog: string;
}

/**
 * The manual check with the OpenTelemetry Collector (plan of the policy file
 * and the OTEL records, item 7, decision P11). The real parts of the app send
 * lines to a real Collector in Docker, and the check compares what the
 * Collector wrote with rule 10:
 *
 * 1. It starts the Collector with a random test key, in a container that
 *    only 127.0.0.1 can reach.
 * 2. It writes the lines of `CollectorCheckLines` to a real
 *    `BufferedEventLog` in a temporary folder, and reads them.
 * 3. A real `OtelSender` and `OtlpLogExporter` send them through
 *    `FetchLogTransport`, with the key in `Authorization`, until the send
 *    buffer is empty.
 * 4. The sender sends 3 more lines with a wrong key. The Collector must
 *    refuse them with 401. Then the sender must stop, as rule 11 tells, and
 *    keep the lines.
 * 5. With the right key again, the sender sends the 3 lines.
 * 6. It stops the Collector, which then writes all records to its file, and
 *    compares each record with its line.
 * 7. It removes the container and the temporary folder, also after a
 *    failure, and when the signal stops the check.
 *
 * The test key and the wrong key exist only in memory, and in the
 * environment of the container. The report writes `[test key]` in their
 * place.
 */
export class CollectorCheck {
  /** The time between two sends of the open file, in ms: short, so that the check is fast. */
  private static readonly sendIntervalMs = 100;
  /** The longest wait of the sender before it tries again, in ms. */
  private static readonly longestWaitMs = 2000;
  /** The time that the check waits for a request after the 401, in ms. */
  private static readonly quietMs = 2000;
  /** The time between two looks at the send buffer, in ms. */
  private static readonly lookIntervalMs = 50;
  /** The time limit of one try of the first answer of the Collector, in ms. */
  private static readonly tryLimitMs = 2000;
  /** The run starts this time before the check, so that each line has a time in the past. */
  private static readonly runAgeMs = 10 * 60_000;
  private static readonly mebibyte = 1024 * 1024;

  private readonly key = randomBytes(32).toString("base64url");
  private readonly wrongKey = randomBytes(32).toString("base64url");
  private readonly report: CheckReport;
  private readonly transport = new RecordingLogTransport(new FetchLogTransport());
  /** The console errors of the sender. */
  private readonly errors: string[] = [];
  private container: CollectorContainer | undefined;
  private log: BufferedEventLog | undefined;
  private sender: OtelSender | undefined;

  constructor(private readonly options: CollectorCheckOptions) {
    this.report = new CheckReport(options.console, [this.key, this.wrongKey]);
  }

  /** Does the check, and writes the report. Resolves with true when each check passed. */
  async run(): Promise<boolean> {
    const folder = mkdtempSync(join(tmpdir(), "lucidio-collector-check-"));
    try {
      await this.check(folder);
    } catch (error) {
      if (!(error instanceof CheckStopped)) this.report.stop("error", error);
    } finally {
      await this.cleanUp(folder);
    }
    return this.report.summary();
  }

  private async check(folder: string): Promise<void> {
    const container = await this.startCollector(folder);
    const destination = (key: string): OtelDestination => ({ logsEndpoint: container.logsEndpoint, headers: { Authorization: `Bearer ${key}` } });
    const start = new Date(Date.now() - CollectorCheck.runAgeMs);
    const run: AppRun = { id: randomUUID(), start, appVersion: this.options.appVersion };
    const buffer = join(folder, BufferedEventLog.folderName);
    const sequence = new RecordSequence();
    const clock = new LineClock(new Date(start.getTime() + 1000));
    const log = BufferedEventLog.open(buffer, run, sequence, () => clock.next());
    this.log = log;
    const lines = new CollectorCheckLines(log, sequence, clock);

    lines.writeFirstPart();
    const firstLines = this.compareBuffer(buffer);
    const sender = new OtelSender(log, new OtlpLogExporter(this.transport, run.appVersion), (message) => this.errors.push(message), {
      sendIntervalMs: CollectorCheck.sendIntervalMs,
      longestWaitMs: CollectorCheck.longestWaitMs,
    });
    this.sender = sender;
    sender.use(destination(this.key));
    sender.start();
    await this.sendAll(buffer, firstLines);

    sender.use(destination(this.wrongKey));
    lines.writeSecondPart();
    const keptLines = SendBufferFiles.lines(buffer);
    await this.refuse(buffer, keptLines);
    sender.use(destination(this.key));
    await this.resume(buffer, keptLines);
    sender.stop();
    await log.close();

    const { output, collectorLog } = await this.readCollector(container, folder);
    this.compareRecords(output, [...firstLines, ...keptLines], run);
    this.compareNoKey(folder, collectorLog);
  }

  /** Starts the Collector, and waits until it answers. */
  private async startCollector(folder: string): Promise<CollectorContainer> {
    const { docker, timeoutMs, signal } = this.options;
    const started = CollectorContainer.start({ docker, folder: join(folder, "container"), key: this.key, timeoutMs, signal, answers: (address) => CollectorCheck.answers(address) });
    await this.report.step("start", async () => `the Collector of the image ${CollectorContainer.image} answers at ${(await started).logsEndpoint}.`);
    this.container = await started;
    return this.container;
  }

  /** Compares the line files of the first part with the plan of the check, and gives their lines. */
  private compareBuffer(buffer: string): string[] {
    const files = SendBufferFiles.read(buffer);
    const lines = files.flatMap((file) => file.lines);
    const fields = lines.map((line) => CollectorCheck.fields(line));
    const problems = [
      ...(files.length < 2 ? [`the send buffer has ${files.length} line files, not 2 or more`] : []),
      ...files.filter((file) => file.bytes > CollectorCheck.mebibyte).map((file) => `the line file ${file.name} has ${file.bytes} bytes`),
    ];
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const types = new Set(fields.map((line) => line["type"])).size;
    const unknown = fields.filter((line) => line["user"] === "unknown").length;
    const gaps = fields.filter((line) => line["reason"] === "log-full" || line["reason"] === "refused-by-otel").length;
    this.report.compare(
      "buffer",
      `the send buffer has ${lines.length} lines in ${files.length} line files of 1 MiB or less, ${CollectorCheck.kib(bytes)} KiB in all, with ${types} line types, ${unknown} lines of the user unknown, and ${gaps} gap lines log-full and refused-by-otel of the log.`,
      problems,
    );
    return lines;
  }

  /** Waits until the sender sent each line file of the first part, and compares the answers. */
  private async sendAll(buffer: string, lines: readonly string[]): Promise<void> {
    const files = SendBufferFiles.read(buffer).length;
    await this.report.step("send", async () => {
      await this.waitForEmptyBuffer(buffer);
      return `the sender sent the ${lines.length} lines of the ${files} line files, and the send buffer is empty.`;
    });
    const { answers, failures } = this.transport;
    const problems = [
      ...(answers.length === files ? [] : [`the sender sent ${answers.length} requests for ${files} line files`]),
      ...answers.flatMap((answer, index) => (answer.status === 200 ? [] : [`request ${index + 1} got ${answer.status}`])),
      ...answers.flatMap((answer, index) => (answer.requestBytes < CollectorCheck.mebibyte ? [] : [`request ${index + 1} has ${answer.requestBytes} bytes`])),
      ...(failures === 0 ? [] : [`${failures} requests got no answer`]),
      ...this.errors.map((error) => `the sender wrote the console error: ${error}`),
    ];
    const largest = Math.max(0, ...answers.map((answer) => answer.requestBytes));
    this.report.compare(
      "answers",
      `the Collector answered 200 with the body ${answers[0]?.body ?? "absent"} to each of the ${answers.length} requests, of ${CollectorCheck.kib(largest)} KiB or less in gzip, and the sender wrote no console error.`,
      problems,
    );
  }

  /** Waits for the answer to the request with the wrong key, and then for a quiet time. Compares what the sender did. */
  private async refuse(buffer: string, keptLines: readonly string[]): Promise<void> {
    const before = this.transport.answers.length;
    const failuresBefore = this.transport.failures;
    const errorsBefore = this.errors.length;
    await this.report.step("wrong-key", async () => {
      await this.waitUntil(
        () => this.transport.answers.length > before,
        () => `The Collector did not answer the request with the wrong key in ${this.options.timeoutMs / 1000} s.`,
      );
      const answer = this.transport.answers[before];
      if (answer?.status !== 401) throw new Error(`The Collector answered ${answer?.status ?? "nothing"}, not 401, to the request with the wrong key.`);
      await this.pause(CollectorCheck.quietMs);
      return `the Collector refused the request of the ${keptLines.length} lines with the wrong key with 401 and the body ${answer.body}.`;
    });
    const errors = this.errors.slice(errorsBefore);
    const requests = this.transport.answers.length - before - 1 + this.transport.failures - failuresBefore;
    this.report.compare(
      "stop",
      `after the 401, the sender wrote one console error, and sent no request in ${CollectorCheck.quietMs / 1000} s. The error: ${errors[0] ?? "none"}`,
      [
        ...(errors.length === 1 ? [] : [`the sender wrote ${errors.length} console errors`]),
        ...(errors[0]?.includes("because OTEL answered 401.") === true ? [] : ["the console error does not tell that OTEL answered 401"]),
        ...(requests === 0 ? [] : [`the sender sent ${requests} more requests`]),
      ],
    );
    const kept = SendBufferFiles.lines(buffer);
    this.report.compare(
      "keep",
      `the send buffer kept the ${keptLines.length} lines of the refused request.`,
      kept.length === keptLines.length && kept.every((line, index) => line === keptLines[index]) ? [] : [`the send buffer has ${kept.length} lines, not the ${keptLines.length} lines of the request`],
    );
  }

  /** Waits until the sender sent the kept lines with the right key. */
  private async resume(buffer: string, keptLines: readonly string[]): Promise<void> {
    const before = this.transport.answers.length;
    await this.report.step("resume", async () => {
      await this.waitForEmptyBuffer(buffer);
      const statuses = this.transport.answers.slice(before).map((answer) => answer.status);
      if (statuses.some((status) => status !== 200)) throw new Error(`The Collector answered ${statuses.join(", ")} to the kept lines.`);
      const requests = statuses.length === 1 ? "1 request" : `${statuses.length} requests`;
      return `with the right key again, the sender sent the ${keptLines.length} kept lines in ${requests}, the Collector answered 200, and the send buffer is empty.`;
    });
  }

  /** Stops the Collector, so that it writes its file, and reads the file and the log of the Collector. */
  private async readCollector(container: CollectorContainer, folder: string): Promise<CollectorReading> {
    const reading = CollectorCheck.read(container, join(folder, "records.jsonl"));
    await this.report.step("file", async () => {
      const { output } = await reading;
      const accepted = this.transport.answers.filter((answer) => answer.status === 200).length;
      return `the Collector wrote ${output.records.length} records in ${output.exports} exports, for the ${accepted} requests that it accepted.`;
    });
    const result = await reading;
    this.report.compare("otlp", `each export is OTLP JSON as the test receiver reads it. The fields of the records: ${result.output.recordFields.join(", ")}.`, result.output.problems);
    return result;
  }

  /** Stops the Collector, copies its file to `path`, and reads the file and the log of the Collector. */
  private static async read(container: CollectorContainer, path: string): Promise<CollectorReading> {
    await container.stop();
    await container.copyOutput(path);
    return { output: CollectorFile.read(readFileSync(path, "utf8")), collectorLog: await container.logs() };
  }

  /** Compares each record with its line, by rule 10. */
  private compareRecords(output: CollectorOutput, lines: readonly string[], run: AppRun): void {
    const { records } = output;
    const expected = new ExpectedRecords(lines, run);
    const fields = lines.map((line) => CollectorCheck.fields(line));
    const warn = fields.filter((line) => line["type"] === "error" || line["type"] === "gap").length;
    const unknown = fields.filter((line) => line["user"] === "unknown").length;
    this.report.compare("order", `the Collector has one record for each of the ${fields.length} lines, with the line as the body, in the order of the send buffer.`, expected.bodies(records));
    this.report.compare("time", "each timeUnixNano is the time of its line in ns, as a decimal string.", expected.times(records));
    this.report.compare("severity", `13 WARN for the ${warn} error and gap lines, and 9 INFO for the other ${fields.length - warn} lines.`, expected.severities(records));
    this.report.compare(
      "attributes",
      `each record has lucidio.type, lucidio.product, and user.email except the ${unknown} records of the user unknown, and no other attribute.`,
      expected.attributes(records),
    );
    this.report.compare(
      "resource",
      `each record has the resource service.name lucidio-app, service.version ${run.appVersion} and service.instance.id ${run.id}, and no other attribute.`,
      expected.resources(records),
    );
    this.report.compare("scope", `each record has the scope lucidio-app ${run.appVersion}.`, expected.scopes(records));
  }

  /** Looks for the keys in each file of the check, in the console errors of the sender, and in the log of the Collector. */
  private compareNoKey(folder: string, collectorLog: string): void {
    const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    const places = [
      ...files.filter((file) => this.hasKey(readFileSync(join(file.parentPath, file.name), "utf8"))).map((file) => `the file ${relative(folder, join(file.parentPath, file.name))}`),
      ...(this.errors.some((error) => this.hasKey(error)) ? ["a console error of the sender"] : []),
      ...(this.hasKey(collectorLog) ? ["the log of the Collector"] : []),
    ];
    this.report.compare(
      "no-key",
      `no test key is in the ${files.length} files of the check, in the console errors of the sender, or in the log of the Collector.`,
      places.map((place) => `${place} has a test key`),
    );
  }

  /** Stops the sender, closes the send buffer, removes the container and the temporary folder, and looks for containers of the check that Docker still has. */
  private async cleanUp(folder: string): Promise<void> {
    this.sender?.stop();
    const problems: string[] = [];
    await this.log?.close().catch((error: unknown) => problems.push(`the send buffer did not close: ${CollectorCheck.message(error)}`));
    await this.container?.remove().catch((error: unknown) => problems.push(CollectorCheck.message(error)));
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch (error) {
      problems.push(`the temporary folder was not deleted: ${CollectorCheck.message(error)}`);
    }
    if (existsSync(folder)) problems.push("the temporary folder is still on the disk");
    try {
      const leftovers = await CollectorContainer.leftovers(this.options.docker);
      problems.push(...leftovers.map((name) => `Docker still has ${name}. Remove it with: docker rm --force ${name}`));
    } catch (error) {
      problems.push(CollectorCheck.message(error));
    }
    const container = this.container === undefined ? "the check has no container" : `the container ${this.container.name} is gone`;
    this.report.compare("cleanup", `${container}, Docker has no other container of the check, and the temporary folder is deleted.`, problems);
  }

  /** Waits until the send buffer has no line file. */
  private async waitForEmptyBuffer(buffer: string): Promise<void> {
    await this.waitUntil(
      () => SendBufferFiles.read(buffer).length === 0,
      () => {
        const statuses = this.transport.answers.map((answer) => answer.status).join(", ") || "none";
        return `The send buffer still has ${SendBufferFiles.read(buffer).length} line files after ${this.options.timeoutMs / 1000} s. The answers of the Collector: ${statuses}. The console errors of the sender: ${this.errors.join(" ") || "none"}`;
      },
    );
  }

  /** Waits until `done` gives true. After the time limit, rejects with the text of `failure`. When the signal stops the check, rejects with its reason. */
  private async waitUntil(done: () => boolean, failure: () => string): Promise<void> {
    const end = Date.now() + this.options.timeoutMs;
    while (!done()) {
      this.options.signal.throwIfAborted();
      if (Date.now() >= end) throw new Error(failure());
      await delay(CollectorCheck.lookIntervalMs);
    }
  }

  /** Waits `ms` ms. When the signal stops the check, rejects with its reason. */
  private async pause(ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      this.options.signal.throwIfAborted();
      await delay(CollectorCheck.lookIntervalMs);
    }
  }

  private hasKey(text: string): boolean {
    return text.includes(this.key) || text.includes(this.wrongKey);
  }

  /** True when a server answers at the address, with any status. The Collector needs a key in each request, so it answers 401. */
  private static async answers(address: string): Promise<boolean> {
    try {
      const response = await fetch(address, { signal: AbortSignal.timeout(CollectorCheck.tryLimitMs) });
      await response.arrayBuffer();
      return true;
    } catch {
      return false;
    }
  }

  private static fields(line: string): LineFields {
    return JSON.parse(line);
  }

  /** Bytes in KiB, with no decimal. */
  private static kib(bytes: number): number {
    return Math.ceil(bytes / 1024);
  }

  private static message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
