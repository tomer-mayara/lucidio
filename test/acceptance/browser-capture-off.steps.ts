import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import { LucidioAppDriver } from "../fixtures/lucidio-app-driver.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The capture setting of a run of the app. */
type CaptureSetting = "on" | "off";

/** The state of a scenario that sends a prompt with the capture on and with the capture off. */
interface CaptureSettingWorld extends BrowserCaptureWorld {
  /** The run of the app with each capture setting. */
  runs?: Partial<Record<CaptureSetting, CaptureRun>>;
}

/**
 * One run of the app: a new start with a new data folder, one prompt, its
 * complete answer, and a clean quit. Each run of a scenario uses the same
 * test site. The run keeps the requests that the AI product received, and
 * whether the app wrote an event log.
 */
class CaptureRun {
  /** The answer of the AI product to the prompt of each run. */
  private static readonly answer = "Hello! How can I help you today?";

  private constructor(
    /** The requests that the AI product received in the run, in their order. */
    readonly requests: readonly ReceivedRequest[],
    /** True when the app made the file of the event log, also an empty file. */
    readonly wroteEventLog: boolean,
  ) {}

  /** The employee sends the prompt in a new run of the app, with the capture on or off. */
  static async send(world: CaptureSettingWorld, prompt: string, setting: CaptureSetting): Promise<CaptureRun> {
    const site = world.site ?? (await world.startSite());
    const app = await LucidioAppDriver.start(site.url, { capture: setting === "on" });
    // The steps of the world act on this app. If the run fails, the world closes it.
    world.app = app;
    await world.sendPrompt(prompt);
    await world.answer(CaptureRun.answer);
    // With the capture on, the run ends when the event log has the complete answer too.
    if (setting === "on") await app.eventLog.waitForLines("complete response line", [(line) => line.type === "response" && line.complete === true]);
    await app.quit();
    // After the quit, the app writes nothing more. close() deletes the data folder, with the event log in it.
    const wroteEventLog = await app.eventLog.exists();
    await app.close();
    return new CaptureRun(await site.takeReceivedRequests(), wroteEventLog);
  }

  static isSetting(setting: string): setting is CaptureSetting {
    return setting === "on" || setting === "off";
  }
}

/**
 * The requests of a run as text, for the comparison: one block for each
 * request, with the request line, each header on its own line, and the body.
 * A body of compact JSON has each value on its own line, so that a
 * difference shows on its own line. This changes no value.
 *
 * The blocks are sorted by their request line. The order of two requests with
 * the same request line stays. The browser opens the WebSocket of the page
 * while the page sends `GET /api/auth/session` on another connection, and the
 * site got these two requests in either order.
 *
 * The text has a placeholder for each value that the page or the browser
 * makes again in each run. On 5 December 2026, two runs had these
 * differences and no other: two runs with the capture on, and also a run
 * with the capture on and a run with the capture off.
 *
 * - `<uuid N>`: a UUID that the page makes, for example the `oai-device-id`
 *   header and the ID of the prompt message. N counts the different UUIDs in
 *   their order in the text, so the same UUID in two places gives the same
 *   placeholder.
 * - `<websocket key>`: the value of the `Sec-WebSocket-Key` header. The
 *   browser makes a random key for each WebSocket (RFC 6455, section 4.1).
 * - `<seconds since 1970>`: a time that the page sends as a number of
 *   seconds, for example the `create_time` of the prompt message.
 * - `<length of the body>`: the value of the `Content-Length` header, when it
 *   is the length of the body. The length changes with the number of digits
 *   of the time in the body, for example 1796509713.92 and 1796509713.213.
 *   Another value stays, so that a wrong length shows.
 */
class RequestText {
  private static readonly uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
  /** Seconds since 1970 have 10 digits until the year 2286. The page adds the milliseconds as a fraction. */
  private static readonly seconds = /\b\d{10}(?:\.\d+)?\b/g;

  static of(requests: readonly ReceivedRequest[]): string {
    const sorted = requests.toSorted((first, second) => RequestText.compare(RequestText.requestLine(first), RequestText.requestLine(second)));
    const text = sorted.map((request) => RequestText.block(request)).join("\n\n");
    return RequestText.numberUuids(text.replace(RequestText.seconds, "<seconds since 1970>"));
  }

  private static requestLine({ method, target }: ReceivedRequest): string {
    return `${method} ${target}`;
  }

  /** The order of two texts by their characters, the same in each locale. */
  private static compare(first: string, second: string): number {
    if (first === second) return 0;
    return first < second ? -1 : 1;
  }

  /** The request line and the headers, and then an empty line and the body when the request has a body. */
  private static block(request: ReceivedRequest): string {
    const { headers, body } = request;
    const lines = [RequestText.requestLine(request), ...headers.map(([name, value]) => `${name}: ${RequestText.headerValue(name, value, body)}`)];
    return (body === "" ? lines : [...lines, "", RequestText.bodyText(body)]).join("\n");
  }

  private static headerValue(name: string, value: string, body: string): string {
    switch (name.toLowerCase()) {
      case "sec-websocket-key":
        return "<websocket key>";
      case "content-length":
        return value === String(Buffer.byteLength(body, "utf8")) ? "<length of the body>" : value;
      default:
        return value;
    }
  }

  /** A body of compact JSON with each value on its own line. Another body, for example JSON with other spaces, stays as it is. */
  private static bodyText(body: string): string {
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      return body;
    }
    return JSON.stringify(json) === body ? JSON.stringify(json, null, 2) : body;
  }

  private static numberUuids(text: string): string {
    const numbers = new Map<string, number>();
    return text.replace(RequestText.uuid, (uuid) => {
      const number = numbers.get(uuid) ?? numbers.size + 1;
      numbers.set(uuid, number);
      return `<uuid ${number}>`;
    });
  }
}

When(
  "the employee sends the prompt {string} with the capture {word}",
  async function (this: CaptureSettingWorld, prompt: string, setting: string) {
    assert.ok(CaptureRun.isSetting(setting), `The capture is on or off, not ${setting}`);
    this.runs = { ...this.runs, [setting]: await CaptureRun.send(this, prompt, setting) };
  },
);

Then("the AI product received the same requests both times, apart from IDs and times", function (this: CaptureSettingWorld) {
  const { on, off } = this.runs ?? {};
  assert.ok(on !== undefined && off !== undefined, "The scenario did not send the prompt with the capture on and with the capture off");
  const [actual, expected] = [RequestText.of(on.requests), RequestText.of(off.requests)];
  if (actual === expected) return;
  // With the operator "fail", Node keeps the message as it is. Cucumber shows the difference of the two texts line by line.
  throw new assert.AssertionError({
    message: "With the capture on, the AI product received other requests than with the capture off. In the difference, - marks a line with the capture on, and + a line with the capture off.",
    actual,
    expected,
    operator: "fail",
  });
});

// The run looked for the file of the event log after the app quit, and before the driver deleted the data folder.
Then("the app wrote no event log with the capture off", function (this: CaptureSettingWorld) {
  const run = this.runs?.off;
  assert.ok(run !== undefined, "The scenario did not send a prompt with the capture off");
  assert.equal(run.wroteEventLog, false, "The app wrote an event log with the capture off");
});
