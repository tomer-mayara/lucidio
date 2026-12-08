import { readFileSync } from "node:fs";
import { CollectorCheck } from "../fixtures/otel-collector/collector-check.ts";
import { CollectorCheckSettings } from "../fixtures/otel-collector/collector-check-settings.ts";
import { DockerCli } from "../fixtures/otel-collector/docker-command.ts";
import { RepositoryFolder } from "../fixtures/repository-folder.ts";

// The manual check with the OpenTelemetry Collector (plan of the policy file and the OTEL records,
// item 7, decision P11). The real send buffer, sender and exporter of the app send lines to a real
// Collector in Docker. Then the check compares each record that the Collector wrote with rule 10.
//
// You need Docker that runs, for example with Colima, and the image of the Collector. The check does
// not pull the image. Pull it one time:
//
//   docker pull otel/opentelemetry-collector-contrib:0.166.0@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
//
// Then run the check after `bun run build`:
//
//   node dist/test/manual/otel-collector-check.js [--timeout <10 to 600 seconds>]
//
// The timeout is the longest time of each wait. The default is 60 seconds. The check writes one line
// for each check to stdout, and then the summary. No line has the test key. The exit code is 0 when
// each check passed, 1 when a check failed, and 2 after a wrong argument. The check removes its
// container and its temporary folder, also after a failure and after Ctrl+C. CI does not run it.

/** The settings, or undefined after a wrong argument. Then the reason and the usage go to stderr. */
function settingsOrUsage(): CollectorCheckSettings | undefined {
  try {
    return CollectorCheckSettings.read(process.argv.slice(2));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`${reason}\n${CollectorCheckSettings.usage}`);
    return undefined;
  }
}

/** The version of the app in package.json. */
function appVersion(): string {
  const manifest: { readonly version?: unknown } = JSON.parse(readFileSync(RepositoryFolder.path("package.json"), "utf8"));
  return String(manifest.version);
}

const settings = settingsOrUsage();
if (settings === undefined) {
  process.exitCode = 2;
} else {
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => stop.abort(new Error(`The check got ${signal}, and stops.`)));
  }
  const check = new CollectorCheck({ docker: new DockerCli(), console: { line: (text) => console.log(text) }, timeoutMs: settings.timeoutMs, appVersion: appVersion(), signal: stop.signal });
  process.exitCode = (await check.run()) ? 0 : 1;
}
