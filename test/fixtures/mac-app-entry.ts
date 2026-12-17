import { dirname } from "node:path";
import { MacAppLauncher } from "../../src/lucidio-app/shell/mac-app-launcher.ts";
import { AppStartup } from "../../src/lucidio-app/shell/startup.ts";
import { ControlledMacApp } from "./controlled-mac-app.ts";
import { RepositoryFolder } from "./repository-folder.ts";

// Keep the employee's installed apps out of all acceptance tests.
const [, , path, bundleId, requirement] = process.argv;
AppStartup.start((report) => {
  if (!path) return MacAppLauncher.discover([], { report });
  const identity = ControlledMacApp.identity(bundleId, requirement);
  return MacAppLauncher.discover([identity], { folders: [dirname(path)], report });
}, RepositoryFolder.path());
