import { supportedMacApps } from "./mac-app-catalog.ts";
import { MacAppLauncher } from "./mac-app-launcher.ts";
import { AppStartup } from "./startup.ts";

AppStartup.start(() => MacAppLauncher.discover(supportedMacApps));
