import { join } from "node:path";
import { app } from "electron";
import { DefaultBrowser } from "./default-browser.ts";
import { LaunchSettings } from "./launch-settings.ts";
import { VendorWindow } from "./vendor-window.ts";

// The main process of the Lucidio app. It starts the app and connects the parts.

/**
 * The hosts that the sign-in to ChatGPT uses. The person who signs in to
 * chatgpt.com in the app completes this list. "Continue with Google" goes to
 * accounts.google.com, and after 2-Step Verification to accounts.youtube.com
 * (seen on 1 December 2026).
 */
const chatGptSignInHosts = ["auth.openai.com", "accounts.google.com", "accounts.youtube.com"];

// The product name gives the name of the data folder.
app.setName("Lucidio");
const settings = LaunchSettings.read(app.isPackaged, process.env);
app.setPath("userData", settings.dataFolder ?? join(app.getPath("appData"), app.getName()));
app.on("window-all-closed", () => app.quit());

// Do not use a top-level await here. Electron emits "ready" only after this module has run.
app
  .whenReady()
  .then(() => {
    const vendorWindow = new VendorWindow({
      product: settings.productUrl,
      signInHosts: chatGptSignInHosts,
      // The partition is on disk, in the data folder of the app, and separate from
      // the employee's usual browser. The sign-in state stays after a restart.
      partition: "persist:chatgpt",
      externalLinks: new DefaultBrowser(),
      log: settings.development ? (message) => console.error(message) : undefined,
    });
    return vendorWindow.load();
  })
  .catch((error: unknown) => {
    console.error("Lucidio could not open the AI product.", error);
  });
