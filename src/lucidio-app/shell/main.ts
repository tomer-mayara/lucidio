import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { app } from "electron";
import { BufferedEventLog } from "../audit-log/buffered-event-log.ts";
import type { EventLog } from "../audit-log/event-log.ts";
import { OtelSender } from "../audit-log/otel-sender.ts";
import { OtlpLogExporter } from "../audit-log/otlp-log-exporter.ts";
import { RecordSequence } from "../audit-log/record-sequence.ts";
import { ChatGptReader } from "../capture/chatgpt/chatgpt-reader.ts";
import type { NetworkReader } from "../capture/network-event.ts";
import { ObserveModePolicy } from "../policy/observe-mode-policy.ts";
import { Redaction } from "../traffic-record/redaction.ts";
import { TrafficRecorder } from "../traffic-record/traffic-recorder.ts";
import { AppIcon } from "./app-icon.ts";
import { CaptureSession } from "./capture-session.ts";
import { DefaultBrowser } from "./default-browser.ts";
import { ElectronLogTransport } from "./electron-log-transport.ts";
import { LaunchSettings } from "./launch-settings.ts";
import { NetworkTap } from "./network-tap.ts";
import { PolicyFileSource } from "./policy-file-source.ts";
import { SignedInRequests } from "./signed-in-requests.ts";
import { TrafficFile } from "./traffic-file.ts";
import { VendorWindow } from "./vendor-window.ts";

// The main process of the Lucidio app. It starts the app and connects the parts.

/**
 * The hosts that the sign-in to ChatGPT uses. The person who signs in to
 * chatgpt.com in the app completes this list. "Continue with Google" goes to
 * accounts.google.com, and after 2-Step Verification to accounts.youtube.com
 * (seen on 1 December 2026).
 */
const chatGptSignInHosts = ["auth.openai.com", "accounts.google.com", "accounts.youtube.com"];

/**
 * Stops the start of the app, for example after a wrong development setting
 * (plan, rule 17): the app writes the error to the console, and exits with
 * code 1. Before "ready", `app.exit()` ends the process at once. Thus no code
 * after it runs, and Electron shows no error dialog.
 */
function stopStart(error: unknown): never {
  console.error(`Lucidio did not start. ${error instanceof Error ? error.message : String(error)}`);
  app.exit(1);
  // The process ends in app.exit(). This line only tells the type check that the function gives no value.
  throw error;
}

/** The settings of this start. A wrong development setting stops the start of the app. */
function readSettings(): LaunchSettings {
  try {
    return LaunchSettings.read(app.isPackaged, process.env);
  } catch (error) {
    return stopStart(error);
  }
}

/**
 * Makes a new file for the traffic recording of this start, in the folder of
 * the development setting (plan, item 12, decisions 1 and 7). It tells the
 * path of the file, and what to do with the file, on the console. A file that
 * the app cannot make, for example with no permission, stops the start of the
 * app, as a wrong setting does.
 */
function openTrafficFile(folder: string): TrafficFile {
  try {
    const file = TrafficFile.open(folder, new Date());
    console.warn(`Lucidio records the traffic to ${file.path}. Write the test samples, and then delete the file.`);
    return file;
  } catch (error) {
    return stopStart(error);
  }
}

// The product name gives the name of the data folder.
app.setName("Lucidio");
const settings = readSettings();
app.setPath("userData", settings.dataFolder ?? join(app.getPath("appData"), app.getName()));
// Only one app at a time uses a data folder, thus the send buffer in it (plan of the policy file and the
// OTEL records, "Risks"). The lock of Electron is on the data folder. A lock that a crash left does not
// stop the next start. A second app with the same data folder stops before it captures or sends.
if (!app.requestSingleInstanceLock()) stopStart(new Error("Another Lucidio app uses the same data folder."));
if (settings.backgroundWindow) app.dock?.hide();
app.on("window-all-closed", () => app.quit());

/** Only in development: the file of the traffic recording, or undefined when the app does not record the traffic. */
const trafficFile = settings.trafficRecordFolder === undefined ? undefined : openTrafficFile(settings.trafficRecordFolder);

/**
 * The only address that the app requests itself, with the page's sign-in:
 * the final response of a subagent (plan, rules 1 and 18).
 */
const ownRequestPaths = ["/backend-api/flora/subagent/thread/turns"];

/**
 * Opens the capture of the page: the event log, the reader, the policy, the
 * sender, the tap, and the session that keeps the capture on (plan, rule
 * 14). The traffic goes from the tap to the reader, then to
 * `ObserveModePolicy`, and then to the event log, the send buffer. The event
 * log writes each line immediately. It stays open until the app quits. The
 * sender sends the lines of the buffer to OTEL. Returns undefined when the
 * capture cannot open. Then the page still opens.
 *
 * The app opens the capture once at each start. Thus the counter of seq
 * starts at 1 at each start of the app. The reader takes the seq of each
 * line from it, and the event log takes the seq of each gap line from it
 * (plan of the policy file and the OTEL records, rule 9).
 *
 * The reader asks for the final response of a subagent through
 * `SignedInRequests`, which listens to the same debugger. It must listen
 * before the tap attaches, so that it sees the first requests.
 */
function openCapture(vendorWindow: VendorWindow): CaptureSession | undefined {
  try {
    // Each start of the app is a new run of the send buffer, with a new random run ID.
    const run = { id: randomUUID(), start: new Date(), appVersion: app.getVersion() };
    const sequence = new RecordSequence();
    const eventLog = BufferedEventLog.open(settings.eventLogFolder ?? join(app.getPath("userData"), BufferedEventLog.folderName), run, sequence);
    const { webContents } = vendorWindow;
    const requests = new SignedInRequests(webContents.debugger, webContents.session, { product: settings.productUrl, paths: ownRequestPaths });
    const policy = new ObserveModePolicy(eventLog);
    const reader = new ChatGptReader(settings.productUrl, policy, sequence, requests, (error) => {
      console.error("Lucidio could not write a line of a subagent.", error);
    });
    return captureSession(vendorWindow, reader, followPolicyFile(policy, eventLog));
  } catch (error) {
    console.error("Lucidio could not start the capture.", error);
    return undefined;
  }
}

/**
 * Starts to read the policy file (plan of the policy file and the OTEL
 * records, rules 3, 4, 5 and 13), and to send the lines of the send buffer
 * to OTEL (rules 10 and 11). Each new policy goes to `policy`, its size
 * limit of the send buffer goes to the event log, and its OTEL settings and
 * its text setting go to the sender, as values: the audit log does not use
 * the policy. With no policy, the event log uses the limit of 100 MiB (rule
 * 9), and the sender keeps the lines and sends nothing (rule 5). The first
 * check is now, before the capture starts, so that the first prompt line
 * already has the policy.
 *
 * Returns the output of the capture session: at quit, it stops the policy
 * file source and the sender, and then closes the event log (rule 11, the
 * quit). The sender does not wait for the network.
 */
function followPolicyFile(policy: ObserveModePolicy, eventLog: BufferedEventLog): Pick<EventLog, "close"> {
  const exporter = new OtlpLogExporter(ElectronLogTransport.create(), app.getVersion());
  const sender = new OtelSender(eventLog, exporter, (message) => console.error(message), { longestWaitMs: settings.otelRetryMs });
  const source = PolicyFileSource.start(settings, (message) => console.error(message));
  source.follow((next) => {
    policy.use(next);
    eventLog.useLimit(next.records.localLimitMiB * 1024 * 1024);
    sender.use(next.otel, next.records.text);
  });
  sender.start();
  return {
    close: () => {
      source.stop();
      sender.stop();
      return eventLog.close();
    },
  };
}

/**
 * Only in development: opens the traffic recording of the page (plan, item
 * 12, decision 2). The traffic recorder takes the place of the reader and the
 * event log of the capture. The traffic goes from the tap to the recorder,
 * and then to the traffic file. The app opens no event log, and sends no
 * request of its own. The session closes the file at quit. With the
 * development setting `LUCIDIO_PLACEHOLDER_KEY`, the placeholders have keyed
 * names (plan of Phase 0 task 6, rule 10).
 */
function recordTraffic(vendorWindow: VendorWindow, file: TrafficFile): CaptureSession {
  const recorder = new TrafficRecorder(settings.productUrl, chatGptSignInHosts, file, new Redaction(settings.placeholderNames));
  return captureSession(vendorWindow, recorder, file);
}

/**
 * The tap of the page, which gives the traffic to `reader`, and the session
 * that keeps the tap on (plan, rule 14). The session closes `output`, the
 * file of the reader, at quit.
 */
function captureSession(vendorWindow: VendorWindow, reader: NetworkReader, output: Pick<EventLog, "close">): CaptureSession {
  const tap = new NetworkTap(vendorWindow.webContents.debugger, reader, (error) => {
    console.error("Lucidio could not read the network traffic.", error);
  });
  return new CaptureSession(vendorWindow, tap, output, (message, error) => {
    if (error === undefined) console.error(message);
    else console.error(message, error);
  });
}

// Do not use a top-level await here. Electron emits "ready" only after this module has run.
app
  .whenReady()
  .then(async () => {
    const appIcon = AppIcon.fromFolder(app.getAppPath(), (message) => console.error(message));
    if (!settings.backgroundWindow) appIcon.applyDockIcon(app.dock, app.isPackaged);
    const vendorWindow = new VendorWindow({
      product: settings.productUrl,
      signInHosts: chatGptSignInHosts,
      // The partition is on disk, in the data folder of the app, and separate from
      // the employee's usual browser. The sign-in state stays after a restart.
      partition: "persist:chatgpt",
      externalLinks: new DefaultBrowser(),
      icon: appIcon.windowIcon(),
      presentation: settings.backgroundWindow ? "background" : "normal",
      log: settings.development ? (message) => console.error(message) : undefined,
    });
    if (settings.capture) {
      // The traffic recorder needs the capture. In development, it takes the place of the reader and the event log.
      const capture = trafficFile === undefined ? openCapture(vendorWindow) : recordTraffic(vendorWindow, trafficFile);
      // The capture stops, and the event log or the traffic file closes, before the app quits.
      capture?.holdQuit(app);
      // The capture starts on a blank page, before the AI product loads, so that the tap sees the first requests.
      await vendorWindow.load(capture === undefined ? undefined : () => capture.start());
    } else {
      // Only in development (plan, rule 17). The page loads in the same way, with the empty page first.
      console.warn("Lucidio does not capture, because LUCIDIO_CAPTURE is off. It writes no lines to the event log.");
      await vendorWindow.load();
    }
  })
  .catch((error: unknown) => {
    console.error("Lucidio could not open the AI product.", error);
  });
