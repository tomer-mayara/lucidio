import { DockerCli } from "../fixtures/otel-collector/docker-command.ts";
import { LiveCollector } from "../fixtures/otel-collector/live-collector.ts";
import { LiveCollectorSettings } from "../fixtures/otel-collector/live-collector-settings.ts";
import { ProgramArguments } from "../fixtures/otel-collector/program-arguments.ts";

// The live helper of item 8 (plan of the policy file and the OTEL records, item 8). The owner runs the
// real app with a real policy file and real ChatGPT, and the app sends its records to the OpenTelemetry
// Collector of this helper. The helper shows each record that the Collector gets, with no text of the
// conversations, and gives a summary at the end. The steps of item 8 tell what to do in the app.
//
// You need Docker that runs, for example with Colima, and the image of the Collector. The helper does
// not pull the image. Pull it one time:
//
//   docker pull otel/opentelemetry-collector-contrib:0.166.0@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
//
// Then start the helper after `bun run build`, and keep it running while you do the steps:
//
//   node dist/test/manual/otel-collector-live.js [--port <1024 to 65535>]
//
// The default port is 4318. The Collector listens only on 127.0.0.1, and accepts only the test key of
// the live check. To make OTEL unreachable and then reachable again, run in a second terminal:
//
//   docker pause lucidio-collector-live
//   docker unpause lucidio-collector-live
//
// To stop, press Ctrl+C one time, and wait. Then the helper shows the last records and the summary,
// removes its container, and deletes its temporary folder with the copies of the records. The exit
// code is 0 after Ctrl+C, 1 after an error, and 2 after a wrong argument. CI does not run it.

const settings = ProgramArguments.read((args) => LiveCollectorSettings.read(args), LiveCollectorSettings.usage);
if (settings === undefined) {
  process.exitCode = 2;
} else {
  // When the terminal closes, a write to it fails. Then the helper must still remove the container.
  for (const stream of [process.stdout, process.stderr]) stream.on("error", () => undefined);
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (stop.signal.aborted) console.log("The helper stops. Wait until it removed the container.");
      else stop.abort(new Error(`The helper got ${signal}, and stops.`));
    });
  }
  const output = { line: (text: string) => console.log(text), error: (text: string) => console.error(text) };
  process.exitCode = await new LiveCollector({ docker: new DockerCli(), console: output, port: settings.port, signal: stop.signal }).run();
}
