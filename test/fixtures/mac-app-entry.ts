import { dirname } from "node:path";
import { MacAppLauncher } from "../../src/lucidio-app/shell/mac-app-launcher.ts";
import { AppStartup } from "../../src/lucidio-app/shell/startup.ts";
import { ControlledMacApp } from "./controlled-mac-app.ts";
import { RepositoryFolder } from "./repository-folder.ts";

// Keep the employee's installed apps out of all acceptance tests. The catalog has only the signed test app, if any.
const [, , path, bundleId, requirement] = process.argv;
const catalog = path ? [{ ...ControlledMacApp.identity(bundleId, requirement), availability: "development" as const }] : [];
AppStartup.start(catalog, (apps, report) => MacAppLauncher.discover(apps, { folders: path ? [dirname(path)] : [], report }), RepositoryFolder.path());
