import { Redaction } from "../lucidio-app/traffic-record/redaction.ts";
import { BodyRedaction } from "./call-record/body-redaction.ts";
import { CallRecorder } from "./call-record/call-recorder.ts";
import { CallRecordFile } from "./laptop/call-record-file.ts";
import { LaptopPart, SystemClock } from "./laptop/laptop-part.ts";
import { LaptopSettings } from "./laptop/laptop-settings.ts";
import { RelayLink } from "./laptop/relay-link.ts";
import { TestRecords } from "./tool-server/test-records.ts";
import { TestToolServer } from "./tool-server/test-tool-server.ts";

// The laptop part of Phase 0 task 6 (plan of Phase 0 task 6, "Design"). It is
// test code, not product code. It runs on the laptop, for example with
// `node dist/src/test-relay/laptop-main.js`. It links to the relay, answers
// each call with the test tools, and writes the call record. It stops at
// SIGINT or SIGTERM, and when the link closes.

/** The longest wait for the end of the close handshake of the link after a signal, in ms. */
const closeTimeout = 2000;

/**
 * Stops the start of the laptop part, for example after a wrong setting
 * (plan, rule 9): writes the error to the console, and exits with code 1. No
 * message has the link key.
 */
function stopStart(error: unknown): never {
  console.error(`The laptop part did not start. ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

/** The settings of this start. A missing or wrong setting stops the start. */
function readSettings(): LaptopSettings {
  try {
    return LaptopSettings.read(process.env);
  } catch (error) {
    return stopStart(error);
  }
}

/** Makes the call record of this start (plan, rule 7). A file that the laptop part cannot make stops the start. */
function openCallRecord(folder: string): CallRecordFile {
  try {
    return CallRecordFile.create(folder, new Date());
  } catch (error) {
    return stopStart(error);
  }
}

const settings = readSettings();
const callRecord = openCallRecord(settings.callRecordFolder);
console.log(`The laptop part writes the call record to ${callRecord.path}. After you write the result, delete the file.`);
// One redaction for the life of the laptop part: one value gets the same placeholder in each line of the call record (plan, rule 8).
// With LUCIDIO_PLACEHOLDER_KEY, both get the keyed names, as the traffic file of the app does (rule 10).
const { placeholderNames } = settings;
const bodies = new BodyRedaction(new Redaction(placeholderNames), placeholderNames);
const laptopPart = new LaptopPart(new TestToolServer(new TestRecords()), new CallRecorder(callRecord, bodies), new SystemClock());
let stopping = false;

/** Writes the end of the link to the call record, closes the file, and ends the process. */
function end(refused: boolean): never {
  laptopPart.closed(refused);
  callRecord.close();
  if (refused) console.error("The relay refused the link. Check that TEST_RELAY_LINK_KEY is the same in the relay and in the laptop part.");
  else if (!stopping) console.error("The link to the relay closed.");
  process.exit(stopping && !refused ? 0 : 1);
}

const link = RelayLink.open(settings.linkUrl, settings.linkKey, {
  linked: () => {
    laptopPart.linked();
    console.log(`The laptop part is linked to the relay at ${settings.linkUrl.host}.`);
  },
  request: (request, reply) => laptopPart.request(request, reply),
  timing: (timing) => laptopPart.timing(timing),
  closed: (refused) => end(refused),
});

/** Closes the link at the first signal. A second signal ends the process at once. */
function stop(): void {
  if (stopping) process.exit(1);
  stopping = true;
  link.close();
  // When the relay does not answer the close, the laptop part ends after the timeout.
  setTimeout(() => end(false), closeTimeout).unref();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
