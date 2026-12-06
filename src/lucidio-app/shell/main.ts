import { join } from "node:path";
import { app } from "electron";
import { LocalFileEventLog } from "../audit-log/event-log-local-file.ts";
import { ChatGptReader } from "../capture/chatgpt/chatgpt-reader.ts";
import { AppIcon } from "./app-icon.ts";
import { CaptureSession } from "./capture-session.ts";
import { DefaultBrowser } from "./default-browser.ts";
import { LaunchSettings } from "./launch-settings.ts";
import { NetworkTap } from "./network-tap.ts";
import { SignedInRequests } from "./signed-in-requests.ts";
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
 * The settings of this start. A wrong development setting stops the start of
 * the app (plan, rule 17): the app writes the error to the console, and exits
 * with code 1. Before "ready", `app.exit()` ends the process at once. Thus no
 * code after it runs, and Electron shows no error dialog.
 */
function readSettings(): LaunchSettings {
  try {
    return LaunchSettings.read(app.isPackaged, process.env);
  } catch (error) {
    console.error(`Lucidio did not start. ${error instanceof Error ? error.message : String(error)}`);
    app.exit(1);
    // The process ends in app.exit(). This line only tells the type check that the function gives no settings.
    throw error;
  }
}

// The product name gives the name of the data folder.
app.setName("Lucidio");
const settings = readSettings();
app.setPath("userData", settings.dataFolder ?? join(app.getPath("appData"), app.getName()));
if (settings.backgroundWindow) app.dock?.hide();
app.on("window-all-closed", () => app.quit());

/**
 * The only address that the app requests itself, with the page's sign-in:
 * the final response of a subagent (plan, rules 1 and 18).
 */
const ownRequestPaths = ["/backend-api/flora/subagent/thread/turns"];

/**
 * Opens the capture of the page: the event log, the reader, the tap, and the
 * session that keeps the capture on (plan, rule 14). The traffic goes from
 * the tap to the reader, and then to the event log. The event log writes
 * each line immediately. It stays open until the app quits. Returns
 * undefined when the capture cannot open. Then the page still opens.
 *
 * The reader asks for the final response of a subagent through
 * `SignedInRequests`, which listens to the same debugger. It must listen
 * before the tap attaches, so that it sees the first requests.
 */
function openCapture(vendorWindow: VendorWindow): CaptureSession | undefined {
  try {
    const eventLog = LocalFileEventLog.open(settings.eventLogFile ?? join(app.getPath("userData"), LocalFileEventLog.fileName));
    const { webContents } = vendorWindow;
    const requests = new SignedInRequests(webContents.debugger, webContents.session, { product: settings.productUrl, paths: ownRequestPaths });
    const reader = new ChatGptReader(settings.productUrl, eventLog, requests, (error) => {
      console.error("Lucidio could not write a line of a subagent.", error);
    });
    const tap = new NetworkTap(webContents.debugger, reader, (error) => {
      console.error("Lucidio could not read the network traffic.", error);
    });
    return new CaptureSession(vendorWindow, tap, eventLog, (message, error) => {
      if (error === undefined) console.error(message);
      else console.error(message, error);
    });
  } catch (error) {
    console.error("Lucidio could not start the capture.", error);
    return undefined;
  }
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
      const capture = openCapture(vendorWindow);
      // The capture stops, and the event log closes, before the app quits.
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
