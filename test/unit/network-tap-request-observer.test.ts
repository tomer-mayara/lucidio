import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import type { CaptureStop, NetworkEvent, NetworkReader, ReadBodies } from "../../src/lucidio-app/capture/network-event.ts";
import { NetworkTap, type RequestObserver } from "../../src/lucidio-app/shell/network-tap.ts";
import { FakeNetworkPage } from "../fixtures/fake-network-page.ts";
import { Poll } from "../fixtures/poll.ts";

// Ticket ER29 and the review of PR 218. The tap gives each `Network.requestWillBeSent` of the page to the request
// observer that the shell wires, with its arrival number, when CDP gives it. It also tells the start and the end of the
// turn of the event in the queue of the tap: the reader gets all that the event gives between them. At the end, it tells
// whether the reader threw. Thus the shell keeps the sign-in of a request only after the reader got the request, and
// holds its own requests during the turn.

const ticket = "A ChatGPT lookup does not go between new sign-in headers and the account check";
const address = new URL("https://product.example.test/");
/** The reader reads no body of these requests. */
const noBodies: ReadBodies = { requestBody: false, responseBody: false };
/** The reader reads only the request body of these requests. */
const requestBody: ReadBodies = { requestBody: true, responseBody: false };

/**
 * A reader and a request observer with one log: `reader <kind> <path>` for each event that the reader got, and for the
 * request observer `arrived <arrival> <path>`, `turn <arrival> start`, and `turn <arrival> <delivery>`. The reader reads
 * the requests of `read`, by their method and path. It throws for the request event of the path `throwsFor`, after it
 * logged the event.
 */
class TapLog implements NetworkReader {
  readonly entries: string[] = [];
  /** The error that the reader throws. */
  readonly readerError = new Error("The reader failed.");
  /** The request observer of the tap. */
  readonly observer: RequestObserver = {
    requestArrived: (arrival: number, request: JsonObject): void => void this.entries.push(`arrived ${arrival} ${TapLog.path(request.string("url"))}`),
    requestTurnStarted: (arrival) => void this.entries.push(`turn ${arrival} start`),
    requestTurnEnded: (arrival, delivery) => void this.entries.push(`turn ${arrival} ${delivery}`),
  };
  /** The path of each request that the reader reads, by its request ID. */
  private readonly paths = new Map<string, string>();

  constructor(
    private readonly read: Readonly<Record<string, ReadBodies>>,
    private readonly throwsFor?: string,
  ) {}

  reads(method: string, url: string): ReadBodies | undefined {
    return this.read[`${method} ${TapLog.path(url)}`];
  }

  readsSocket(): boolean {
    return false;
  }

  receive(event: NetworkEvent): void {
    if (event.kind === "document-replaced") return;
    if (event.kind === "request") this.paths.set(event.requestId, TapLog.path(event.url));
    const path = this.paths.get(event.requestId);
    this.entries.push(`reader ${event.kind} ${path}`);
    if (event.kind === "request" && path === this.throwsFor) throw this.readerError;
  }

  captureStopped(_time: string, cause: CaptureStop): void {
    this.entries.push(`reader stop ${cause}`);
  }

  private static path(url: string | undefined): string {
    return url === undefined ? "none" : new URL(url).pathname;
  }
}

/** A tap on a fake page, with this log as its reader and its request observer. Gives the page, the tap and the errors that the tap reported. */
function tapOn(log: TapLog, timeLimit?: number) {
  const page = new FakeNetworkPage(address);
  const errors: unknown[] = [];
  const tap = new NetworkTap(page.webContents.debugger, log, (error) => errors.push(error), timeLimit, log.observer);
  return { page, tap, errors };
}

/** Lets the queue of the tap run. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) await nextTurn();
}

test(`${ticket}: the tap gives each request of the page to the request observer when CDP gives it, and the turn of its event starts before and ends after all that the reader gets of the event, also a redirect`, async () => {
  const log = new TapLog({ "GET /backend-api/me": noBodies, "GET /backend-api/account": noBodies });
  const { page, errors } = tapOn(log);

  page.request("p1", { method: "GET", path: "/backend-api/me" });
  // The reader does not read this request.
  page.request("p2", { method: "GET", path: "/backend-api/conversations" });
  page.request("p1", { method: "GET", path: "/backend-api/account", redirectStatus: 302 });
  page.respond("p1", "application/json", "{}");
  await settle();

  assert.deepEqual(log.entries, [
    "arrived 1 /backend-api/me",
    "arrived 2 /backend-api/conversations",
    "arrived 3 /backend-api/account",
    "turn 1 start",
    "reader request /backend-api/me",
    "turn 1 delivered",
    "turn 2 start",
    "turn 2 delivered",
    "turn 3 start",
    "reader response /backend-api/me",
    "reader finished /backend-api/me",
    "reader request /backend-api/account",
    "turn 3 delivered",
    "reader response /backend-api/account",
    "reader finished /backend-api/account",
  ]);
  assert.deepEqual(errors, []);
});

test(`${ticket}: the turn of a request event ends as threw when the reader throws for it, and as delivered when the browser does not give its body`, async () => {
  const log = new TapLog({ "GET /backend-api/me": noBodies, "POST /backend-api/failed": requestBody, "POST /backend-api/late": requestBody }, "/backend-api/me");
  const { page, errors } = tapOn(log, 50);

  page.request("p1", { method: "GET", path: "/backend-api/me" });
  // The browser refuses the command for the body.
  page.probe.fail("Network.getRequestPostData", 1);
  page.request("p2", { method: "POST", path: "/backend-api/failed", body: "{}", bodyByCommand: true });
  await page.probe.waitForSettled("Network.getRequestPostData", "p2");
  // The browser never ends the command for the body: the tap stops to wait at its time limit.
  page.probe.holdNext("Network.getRequestPostData", new Promise<void>(() => {}));
  page.request("p3", { method: "POST", path: "/backend-api/late", body: "{}", bodyByCommand: true });
  await Poll.until("the end of the turn of the late request", () => (log.entries.includes("turn 3 delivered") ? true : undefined));

  // The third request event comes while the tap handles the second, so only the order of each kind is certain.
  assert.deepEqual(
    log.entries.filter((entry) => entry.startsWith("arrived")),
    ["arrived 1 /backend-api/me", "arrived 2 /backend-api/failed", "arrived 3 /backend-api/late"],
  );
  assert.deepEqual(
    log.entries.filter((entry) => !entry.startsWith("arrived")),
    [
      "turn 1 start",
      "reader request /backend-api/me",
      "turn 1 threw",
      "turn 2 start",
      "reader request /backend-api/failed",
      "reader lost /backend-api/failed",
      "turn 2 delivered",
      "turn 3 start",
      "reader request /backend-api/late",
      "reader lost /backend-api/late",
      "turn 3 delivered",
    ],
  );
  assert.equal(errors[0], log.readerError);
});

test(`${ticket}: after the stop for the quit, the tap gives no request to the request observer, and the turn of an earlier request ends`, async () => {
  const log = new TapLog({ "GET /backend-api/me": noBodies });
  const { page, tap } = tapOn(log);

  page.request("p1", { method: "GET", path: "/backend-api/me" });
  await tap.stop(new Date().toISOString(), "quit");
  page.request("p2", { method: "GET", path: "/backend-api/me" });
  page.request("p3", { method: "GET", path: "/backend-api/conversations" });
  await settle();

  assert.deepEqual(log.entries, ["arrived 1 /backend-api/me", "turn 1 start", "reader request /backend-api/me", "turn 1 delivered", "reader stop quit"]);
});
