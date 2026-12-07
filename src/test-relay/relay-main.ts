import { RelaySettings } from "./relay/relay-settings.ts";
import { TestRelay } from "./relay/test-relay.ts";

// The test relay of Phase 0 task 6 (plan of Phase 0 task 6, "Design"). It is
// test code, not product code. It runs on a cloud host, for example with
// `node dist/src/test-relay/relay-main.js`, and stops at SIGINT or SIGTERM.

/**
 * Stops the start of the relay, for example after a wrong setting (plan,
 * rule 9): writes the error to the console, and exits with code 1. No
 * message has the link key.
 */
function stopStart(error: unknown): never {
  console.error(`The test relay did not start. ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

/** The settings of this start. A missing or wrong setting stops the start. */
function readSettings(): RelaySettings {
  try {
    return RelaySettings.read(process.env);
  } catch (error) {
    return stopStart(error);
  }
}

/**
 * Starts the relay, with the console of the process for its lines (plan,
 * rule 4). When the relay cannot listen, for example on a port in use, the
 * start stops.
 */
async function startRelay({ host, port, linkKey }: RelaySettings): Promise<TestRelay> {
  try {
    return await TestRelay.start({ host, port, linkKey, console: { line: (text) => console.log(text) } });
  } catch (error) {
    return stopStart(error);
  }
}

const relay = await startRelay(readSettings());
console.log(`The test relay listens on ${relay.address.href} for MCP requests at /mcp and for the laptop part at /link.`);

let stopping = false;

/** Closes the relay at the first signal, and then ends the process. A second signal ends the process at once. */
function stop(): void {
  if (stopping) process.exit(1);
  stopping = true;
  relay.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
