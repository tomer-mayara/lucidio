import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { BufferedEventLog } from "../audit-log/buffered-event-log.ts";
import type { LogTransport } from "../audit-log/log-transport.ts";
import { OtelSender } from "../audit-log/otel-sender.ts";
import { OtlpLogExporter } from "../audit-log/otlp-log-exporter.ts";
import { RecordSequence } from "../audit-log/record-sequence.ts";
import type { NetworkReader } from "../capture/network-event.ts";
import type { ProductRequests } from "../capture/product-request.ts";
import type { WebProduct } from "../capture/web-product.ts";
import { ObserveModePolicy } from "../policy/observe-mode-policy.ts";
import { Redaction } from "../traffic-record/redaction.ts";
import { TrafficRecorder } from "../traffic-record/traffic-recorder.ts";
import { type ConsoleOutput, type ConsoleReport, ErrorConsole } from "./error-console.ts";
import type { LaunchSettings } from "./launch-settings.ts";
import { ZlibMessageCompression } from "./message-compression.ts";
import { PolicyFileSource } from "./policy-file-source.ts";
import { type PageReaders, ProductSession } from "./product-session.ts";
import type { ProductView } from "./product-view.ts";
import type { TrafficFile } from "./traffic-file.ts";

/** The console of the app. The console errors go to it as lines of `ErrorConsole`. */
interface CaptureConsole extends ConsoleOutput {
  warn(message: string): void;
}

/** The settings of this start that the capture uses. */
type CaptureSettings = Pick<LaunchSettings, "capture" | "eventLogFolder" | "placeholderNames" | "policyFile" | "policyCheckMs" | "otelRetryMs">;

/** What the app gives to its capture at the start. */
interface AppParts {
  /** The version of the app. */
  readonly version: string;
  /** The data folder of the app. The event log is in it, when no development setting gives another folder. */
  readonly dataFolder: string;
  /** Makes the network of the sender. The capture calls it only after the event log opened. */
  readonly transport: () => LogTransport;
  /** Only in development: the file of the traffic recording, or undefined when the app does not record the traffic. */
  readonly trafficFile: TrafficFile | undefined;
  readonly console: CaptureConsole;
}

/** The part of the Electron app that the capture uses at quit. */
export interface AppQuit {
  on(event: "before-quit", listener: (event: { preventDefault(): void }) => void): unknown;
  quit(): void;
}

/** The capture of one page, as `AppCapture` keeps it. A `ProductSession` is one. */
export interface PageCapture {
  /**
   * Starts the capture. Call it on the empty page before the AI product
   * loads. Resolves after the first try, also when it fails. Never rejects.
   */
  start(): Promise<void>;
  /**
   * Ends the capture for good: the reader gets one stop with the cause
   * `quit`, and writes the lines that it holds. The page sends no own
   * request again. Resolves when the reader has the stop, and each own
   * request of the page that went has ended with its line (ticket ER14).
   * Never rejects. A second call gives the result of the first call.
   */
  end(): Promise<void>;
}

/**
 * What all pages share: the place of the lines, and how the capture of each
 * page opens. `Page` is the type of a page: `ProductView` in the app.
 */
export interface CaptureOutput<Page> {
  /** Opens the capture of one page of `product`, whose address in this run is `address`. Throws when it cannot open. */
  session(page: Page, product: WebProduct, address: URL): PageCapture;
  /** Closes what the pages share. `AppCapture` calls it one time, after the end of the capture of each page. */
  close(): Promise<void>;
}

/**
 * A session that `AppCapture` keeps until its end is complete. It ends one
 * time only: a second end gives the result of the first end.
 */
class KeptSession {
  /** The result of the first `end()`. Undefined until the end starts. */
  private ending: Promise<void> | undefined;

  constructor(private readonly session: PageCapture) {}

  end(): Promise<void> {
    this.ending ??= this.session.end();
    return this.ending;
  }
}

/**
 * The capture of the app (plan of more AI products, rule 6 and rule 9). It
 * has the parts that all pages share, in its `CaptureOutput`, and makes the
 * session of each page. A page can get its session at each time while the
 * app runs.
 *
 * When a window closes, it ends the sessions of the pages of that window
 * only (ticket T13). The output stays open for the other windows. At quit,
 * it ends the session of each page, also a session that a closed window
 * still ends. Then it closes the output one time. It holds the quit of the
 * app until then. The start of a new version ends the capture in the same
 * way, with `quit()`. No session ends two times.
 */
export class AppCapture<Page> {
  /** The session of each page, until its end is complete. */
  private readonly sessions = new Map<Page, KeptSession>();
  /** The result of the first `quit()`. Undefined until the quit starts. */
  private ending: Promise<void> | undefined;

  constructor(
    private readonly output: CaptureOutput<Page>,
    /** Writes a console error. */
    private readonly reportError: ConsoleReport,
  ) {}

  /**
   * Opens the capture of the app for the settings of this start: the event
   * log, or in development the traffic recording, which takes the place of
   * the readers and of the event log. Gives undefined when the capture is
   * off, only in development (plan of the browser capture, rule 17), and when
   * the event log cannot open, each time with a console message. Then each
   * page still opens, with no capture.
   *
   * Each console error of the capture, of the event log, of the sender and
   * of the policy file is a line of `ErrorConsole`: the operation, the
   * product of the page when one page failed, and a safe cause, with no
   * private data of the error (ticket ER24).
   */
  static open(settings: CaptureSettings, app: AppParts): AppCapture<ProductView> | undefined {
    if (!settings.capture) {
      app.console.warn("Lucidio does not capture, because LUCIDIO_CAPTURE is off. It writes no lines to the event log.");
      return undefined;
    }
    const reportError = new ErrorConsole(app.console).report;
    if (app.trafficFile !== undefined) return new AppCapture(new TrafficOutput(app.trafficFile, new Redaction(settings.placeholderNames), reportError), reportError);
    try {
      const folder = settings.eventLogFolder ?? join(app.dataFolder, BufferedEventLog.folderName);
      return new AppCapture(EventLogOutput.open({ folder, version: app.version, transport: app.transport, settings }, reportError), reportError);
    } catch (error) {
      reportError("Lucidio could not start the capture.", error);
      return undefined;
    }
  }

  /** True after the start of the quit of the capture. Then a page gets no new session. */
  private get isQuitting(): boolean {
    return this.ending !== undefined;
  }

  /**
   * Opens the capture of `page`, a page of `product` whose address in this
   * run is `address`. Gives undefined when the capture of the page cannot
   * open, with a console error, and after the quit started. Then the page
   * loads with no capture.
   */
  session(page: Page, product: WebProduct, address: URL): PageCapture | undefined {
    if (this.isQuitting) return undefined;
    try {
      const session = this.output.session(page, product, address);
      this.sessions.set(page, new KeptSession(session));
      return session;
    } catch (error) {
      this.reportError("Lucidio could not start the capture.", error, product.id);
      return undefined;
    }
  }

  /**
   * Ends the sessions of `pages`, the pages of a window that closes (plan of
   * more AI products, rule 9, ticket T13). The reader of each page gets the
   * stop of the quit, and writes the lines that it holds. The output stays
   * open for the other windows. Gives undefined when no page of `pages` has
   * a session that still has to end: the page has no session, or its session
   * ended, also at the quit. Then the window can close at once. Else
   * resolves when each session of these pages has ended. Never rejects. A
   * session that ends already is not ended again: its end gives the result
   * of its first end.
   */
  endPages(pages: readonly Page[]): Promise<void> | undefined {
    const ends = pages.flatMap((page) => {
      const kept = this.sessions.get(page);
      return kept === undefined ? [] : [this.endSession(page, kept)];
    });
    return ends.length === 0 ? undefined : Promise.all(ends).then(() => undefined);
  }

  /**
   * Holds the quit of the app until `quit()` has ended, and then quits the
   * app again, one time. The app quits when the employee presses Cmd+Q, and
   * after the last window closes.
   */
  holdQuit(app: AppQuit): void {
    let held = false;
    let ended = false;
    app.on("before-quit", (event) => {
      if (ended) return;
      event.preventDefault();
      if (held) return;
      held = true;
      void this.quit().then(() => {
        ended = true;
        app.quit();
      });
    });
  }

  /**
   * Ends the capture of the app: the session of each page ends, and then the
   * output closes. Resolves when the output is closed. Never rejects. A
   * second call gives the result of the first call.
   */
  quit(): Promise<void> {
    this.ending ??= this.end();
    return this.ending;
  }

  private async end(): Promise<void> {
    await Promise.all([...this.sessions].map(([page, kept]) => this.endSession(page, kept)));
    try {
      await this.output.close();
    } catch (error) {
      this.reportError("Lucidio could not close the event log or the traffic file.", error);
    }
  }

  /** Ends the session of `page`, one time only. When the end is complete, the capture no longer keeps the session. */
  private async endSession(page: Page, kept: KeptSession): Promise<void> {
    await kept.end();
    this.sessions.delete(page);
  }
}

/** What the event log of the capture needs from the app. */
interface EventLogStart {
  /** The folder of the event log, the send buffer. */
  readonly folder: string;
  /** The version of the app. */
  readonly version: string;
  /** Makes the network of the sender. `open()` calls it after the event log opened. */
  readonly transport: () => LogTransport;
  /** The settings of the policy file and of the sender. */
  readonly settings: Pick<LaunchSettings, "policyFile" | "policyCheckMs" | "otelRetryMs">;
}

/**
 * The output of the capture in the app: the parts that all pages share
 * (plan of more AI products, rule 6). The traffic goes from the tap of each
 * page to the reader of its product, then to the one `ObserveModePolicy`,
 * and then to the one event log, the send buffer. The event log writes each
 * line immediately. The sender sends the lines of the buffer to OTEL.
 *
 * Each reader takes the seq of each line from the one counter of the app,
 * and the event log takes the seq of each gap line from it (plan of the
 * policy file and the OTEL records, rule 9). Thus no two lines of a run have
 * the same seq. Each reader keeps its own user, and writes the ID of its
 * product on each line. It sends its own requests, if its product declares
 * some, with the sign-in of its page.
 */
export class EventLogOutput implements CaptureOutput<ProductView>, PageReaders {
  readonly sendOwnRequests = true;

  private constructor(
    private readonly sequence: RecordSequence,
    private readonly policy: ObserveModePolicy,
    private readonly eventLog: BufferedEventLog,
    private readonly source: PolicyFileSource,
    private readonly sender: OtelSender,
    private readonly reportError: ConsoleReport,
  ) {}

  /**
   * Opens the event log, and starts to read the policy file (plan of the
   * policy file and the OTEL records, rules 3, 4, 5 and 13) and to send the
   * lines of the send buffer to OTEL (rules 10 and 11). Each new policy goes
   * to the policy, its size limit of the send buffer goes to the event log,
   * and its OTEL settings and its text setting go to the sender, as values:
   * the audit log does not use the policy. With no policy, the event log uses
   * the limit of 100 MiB (rule 9), and the sender keeps the lines and sends
   * nothing (rule 5). The first check of the policy file is now, before the
   * capture of a page starts, so that the first prompt line already has the
   * policy. Throws when the event log or a part after it cannot start. Then
   * the parts that started stop, and the event log closes.
   */
  static open(start: EventLogStart, reportError: ConsoleReport): EventLogOutput {
    // Each start of the app is a new run of the send buffer, with a new random run ID.
    const run = { id: randomUUID(), start: new Date(), appVersion: start.version };
    // The app opens the event log once at each start. Thus the counter of seq starts at 1 at each start of the app.
    const sequence = new RecordSequence();
    const eventLog = BufferedEventLog.open(start.folder, run, sequence);
    // The parts that started, so that they stop when a part after them cannot start.
    const started: { stop(): void }[] = [];
    try {
      const policy = new ObserveModePolicy(eventLog);
      const exporter = new OtlpLogExporter(start.transport(), start.version);
      const sender = new OtelSender(eventLog, exporter, (message) => reportError(message), { longestWaitMs: start.settings.otelRetryMs });
      started.push(sender);
      const source = PolicyFileSource.start(start.settings, (message) => reportError(message));
      started.push(source);
      source.follow((next) => {
        policy.use(next);
        eventLog.useLimit(next.records.localLimitMiB * 1024 * 1024);
        sender.use(next.otel, next.records.text);
      });
      sender.start();
      return new EventLogOutput(sequence, policy, eventLog, source, sender, reportError);
    } catch (error) {
      // The app runs on with no capture: no timer of the policy file source and no sender stay on, and the event log closes.
      for (const part of started) part.stop();
      eventLog.close().catch((closeError: unknown) => reportError("Lucidio could not close the event log.", closeError));
      throw error;
    }
  }

  session(page: ProductView, product: WebProduct, address: URL): PageCapture {
    return new ProductSession(page, product, address, this, this.reportError);
  }

  reader(product: WebProduct, address: URL, requests: ProductRequests): NetworkReader {
    return product.reader(address, this.policy, this.sequence, requests, (error) => {
      this.reportError("Lucidio could not write a line after an own request of the reader.", error, product.id);
    });
  }

  /**
   * Stops the policy file source and the sender, and then closes the event
   * log (rule 11, the quit). The sender does not wait for the network.
   */
  close(): Promise<void> {
    this.source.stop();
    this.sender.stop();
    return this.eventLog.close();
  }
}

/**
 * Only in development: the output of the traffic recording (plan of the
 * browser capture, item 12, decision 2). The traffic recorder of each page
 * takes the place of its reader, and the traffic file takes the place of the
 * event log. The traffic goes from the tap of each page to its recorder, and
 * then to the traffic file. The app opens no event log, and sends no request
 * of its own. With the development setting `LUCIDIO_PLACEHOLDER_KEY`, the
 * placeholders have keyed names (plan of Phase 0 task 6, rule 10). The
 * recorders of the pages share the redaction of the file, because a
 * numbered placeholder is the same value only in one file.
 */
class TrafficOutput implements CaptureOutput<ProductView>, PageReaders {
  readonly sendOwnRequests = false;

  constructor(
    private readonly file: TrafficFile,
    private readonly redaction: Redaction,
    private readonly reportError: ConsoleReport,
  ) {}

  session(page: ProductView, product: WebProduct, address: URL): PageCapture {
    return new ProductSession(page, product, address, this, this.reportError);
  }

  reader(product: WebProduct, address: URL): NetworkReader {
    return new TrafficRecorder(address, product.signInHosts, product.recordingRules, this.file, new ZlibMessageCompression(), this.redaction);
  }

  /** Closes the traffic file. */
  close(): Promise<void> {
    return this.file.close();
  }
}
