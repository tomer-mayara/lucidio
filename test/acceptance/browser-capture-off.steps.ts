import assert from "node:assert/strict";
import { Then, When } from "@cucumber/cucumber";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { LucidioAppDriver } from "../fixtures/lucidio-app-driver.ts";
import { Poll } from "../fixtures/poll.ts";
import { RequestText } from "../fixtures/request-text.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { ChatSocket } from "../fixtures/test-site/chat-socket.ts";
import { PageSession } from "../fixtures/test-site/page-session.ts";
import type { ReceivedRequest } from "../fixtures/test-site/received-requests.ts";
import type { TestSite } from "../fixtures/test-site/test-site.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

/** The capture setting of a run of the app. */
type CaptureSetting = "on" | "off";

/** The state of a scenario that sends a prompt with the capture on and with the capture off. */
interface CaptureSettingWorld extends BrowserCaptureWorld {
  /** The run of the app with each capture setting. */
  runs?: Partial<Record<CaptureSetting, CaptureRun>>;
}

/**
 * The requests and the frame that the AI product receives in each run (plan,
 * item 8, the result of 5 December 2026): `GET /`, `GET /api/auth/session`,
 * the WebSocket upgrade, `GET /backend-api/me`,
 * `POST /backend-api/f/conversation`, and the `connect` frame that the page
 * sends when its WebSocket opens. The page sends `GET /backend-api/me` and
 * opens its WebSocket while it loads, and the load does not wait for them.
 * Thus a run waits for the baseline before it quits the app. The comparison
 * checks that each run has the baseline, so that two empty lists cannot pass.
 */
class Baseline {
  /** The request line of each request of the baseline, and true for the WebSocket upgrade request. */
  private static readonly requests: readonly (readonly [requestLine: string, upgrade: boolean])[] = [
    ["GET /", false],
    [`GET ${PageSession.path}`, false],
    [`GET ${ChatSocket.path}`, true],
    [`GET ${ChatBackend.accountPath}`, false],
    [`POST ${ChatBackend.conversationPath}`, false],
  ];

  /** The parts of the baseline that are not in the requests and the frames, for example `GET /backend-api/me`. */
  static missing(requests: readonly ReceivedRequest[], frames: readonly string[]): string[] {
    const missing = Baseline.requests
      .filter(([line, upgrade]) => !requests.some((request) => `${request.method} ${request.target}` === line && Baseline.isUpgrade(request) === upgrade))
      .map(([line, upgrade]) => (upgrade ? `the WebSocket upgrade ${line}` : line));
    return frames.some((frame) => Baseline.isConnect(frame)) ? missing : [...missing, "the connect frame"];
  }

  private static isUpgrade({ headers }: ReceivedRequest): boolean {
    return headers.some(([name, value]) => name.toLowerCase() === "upgrade" && value.toLowerCase() === "websocket");
  }

  /** True when the frame has the `connect` command of the page. */
  private static isConnect(frame: string): boolean {
    return (JsonObject.parseArray(frame) ?? []).some((message) => JsonObject.from(message)?.object("command")?.string("type") === "connect");
  }
}

/** What the AI product received in a run: the requests, also the WebSocket upgrade, and the frames that the page sent on its WebSocket. */
class Received {
  readonly requests: ReceivedRequest[] = [];
  readonly frames: string[] = [];

  constructor(private readonly site: TestSite) {}

  /** Adds what the site received since its last take. */
  async take(): Promise<void> {
    this.requests.push(...(await this.site.takeReceivedRequests()));
    this.frames.push(...this.site.takeFramesFromPage());
  }

  /** Takes what the site receives until the run has the whole baseline. */
  async waitForBaseline(): Promise<void> {
    try {
      await Poll.until("baseline of the run", async () => {
        await this.take();
        return this.missing().length === 0 ? true : undefined;
      });
    } catch (error) {
      throw new Error(`The AI product did not receive ${this.missing().join(", ")}.`, { cause: error });
    }
  }

  /** The parts of the baseline that the AI product did not receive. */
  missing(): string[] {
    return Baseline.missing(this.requests, this.frames);
  }

  /** The text of the requests and the frames, with placeholders, for the comparison: see `RequestText`. */
  text(): string {
    return RequestText.of(this.requests, this.frames);
  }
}

/**
 * One run of the app: a new start with a new data folder, one prompt, its
 * complete answer, and a clean quit. Each run of a scenario uses the same
 * test site, which keeps what it receives. The run keeps what the AI product
 * received, whether a debugger was attached to the page, and whether the app
 * wrote an event log.
 */
class CaptureRun {
  /** The answer of the AI product to the prompt of each run. */
  private static readonly answer = "Hello! How can I help you today?";

  private constructor(
    /** What the AI product received in the run, up to the quit. */
    readonly received: Received,
    /** True when a debugger was attached to the page after the answer, before the quit. */
    readonly debuggerAttached: boolean,
    /** True when the app made the folder of the event log, also a folder with no line. */
    readonly wroteEventLog: boolean,
  ) {}

  /** The employee sends the prompt in a new run of the app, with the capture on or off. */
  static async send(world: CaptureSettingWorld, prompt: string, setting: CaptureSetting): Promise<CaptureRun> {
    const site = world.site ?? (await world.startSite({ keepReceived: true }));
    const app = await LucidioAppDriver.start(await world.addresses(site), { capture: setting === "on" });
    // The steps of the world act on this app. If the run fails, the world closes it.
    world.app = app;
    await world.sendPrompt(prompt);
    await world.answer(CaptureRun.answer);
    // With the capture on, the run ends when the event log has the complete answer too.
    if (setting === "on") await app.eventLog.waitForLines("complete response line", [(line) => line.type === "response" && line.complete === true]);
    const received = new Received(site);
    await received.waitForBaseline();
    const debuggerAttached = await app.debuggerAttached();
    // A guard: if this check could not see the debugger of the capture, the check with the capture off would pass by mistake.
    if (setting === "on") assert.equal(debuggerAttached, true, "With the capture on, the app attached no debugger to the page");
    await app.quit();
    // After the quit, the app sends and writes nothing more. close() deletes the data folder, with the event log in it.
    const wroteEventLog = await app.eventLog.exists();
    await app.close();
    world.app = undefined;
    await received.take();
    return new CaptureRun(received, debuggerAttached, wroteEventLog);
  }

  /** The run with this setting, which a step before must make. */
  static of(world: CaptureSettingWorld, setting: CaptureSetting): CaptureRun {
    const run = world.runs?.[setting];
    assert.ok(run !== undefined, `The scenario did not send a prompt with the capture ${setting}`);
    return run;
  }

  static isSetting(setting: string): setting is CaptureSetting {
    return setting === "on" || setting === "off";
  }
}

When(
  "the employee sends the prompt {string} with the capture {word}",
  async function (this: CaptureSettingWorld, prompt: string, setting: string) {
    assert.ok(CaptureRun.isSetting(setting), `The capture is on or off, not ${setting}`);
    this.runs = { ...this.runs, [setting]: await CaptureRun.send(this, prompt, setting) };
  },
);

Then("the AI product received the same requests and WebSocket frames both times, apart from IDs and times", function (this: CaptureSettingWorld) {
  const [on, off] = [CaptureRun.of(this, "on").received, CaptureRun.of(this, "off").received];
  // First the baseline, so that two runs that received nothing do not pass.
  for (const [setting, received] of [["on", on], ["off", off]] as const) {
    const missing = received.missing();
    assert.ok(missing.length === 0, `With the capture ${setting}, the AI product did not receive ${missing.join(", ")}`);
  }
  const [actual, expected] = [on.text(), off.text()];
  if (actual === expected) return;
  // With the operator "fail", Node keeps the message as it is. Cucumber shows the difference of the two texts line by line.
  throw new assert.AssertionError({
    message:
      "With the capture on, the AI product received other requests or frames than with the capture off. In the difference, - marks a line with the capture on, and + a line with the capture off.",
    actual,
    expected,
    operator: "fail",
  });
});

// The run looked for the folder of the event log after the app quit, and before the driver deleted the data folder.
Then("the app wrote no event log with the capture off", function (this: CaptureSettingWorld) {
  assert.equal(CaptureRun.of(this, "off").wroteEventLog, false, "The app wrote an event log with the capture off");
});

// The run asked the app after the answer, and before the quit.
Then("the app attached no debugger with the capture off", function (this: CaptureSettingWorld) {
  assert.equal(CaptureRun.of(this, "off").debuggerAttached, false, "The app attached a debugger to the page with the capture off");
});
