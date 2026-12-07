import { DryRun } from "../fixtures/test-relay/dry-run.ts";
import { DryRunSettings } from "../fixtures/test-relay/dry-run-settings.ts";
import { TestClient } from "../fixtures/test-relay/test-client.ts";

// The dry run of item 6 of Phase 0 task 6 (plan of Phase 0 task 6, "Item 6:
// the relay on Render"). A person runs it on the laptop after
// `bun run build`, for example:
//
//   node dist/test/manual/test-relay-dry-run.js https://lucidio-test-relay.onrender.com/ --expect linked
//
// The test client sends the requests of `DryRun` to the relay, with only fake
// values: no token and no secret. The program writes one line for each
// request to stdout, and then the summary. The exit code is 0 when each
// request got its expected status, 1 when not, and 2 after a wrong argument.
// The program sets the exit code and does not stop the process, so that
// stdout gets each line also through a pipe.

/** The settings in the arguments. After a wrong argument, writes the reason and the usage to stderr, and gives undefined. */
function readSettings(): DryRunSettings | undefined {
  try {
    return DryRunSettings.read(process.argv.slice(2));
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${DryRunSettings.usage}`);
    return undefined;
  }
}

const settings = readSettings();
if (settings === undefined) {
  process.exitCode = 2;
} else {
  const passed = await new DryRun(new TestClient(settings.relay), { line: (text) => console.log(text) }, settings).run();
  process.exitCode = passed ? 0 : 1;
}
