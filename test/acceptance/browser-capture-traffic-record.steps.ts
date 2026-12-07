import assert from "node:assert/strict";
import { Given, Then } from "@cucumber/cucumber";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { ChatPage } from "../fixtures/test-site/chat-page.ts";
import { PageSession } from "../fixtures/test-site/page-session.ts";
import { TrafficRecordFile, type RecordedLine } from "../fixtures/traffic-record-file.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";
import type { UploadWorld } from "./browser-capture-uploads.steps.ts";

/** The state of a scenario that records the traffic: the request line of the prompt, which a step found. */
interface TrafficRecordWorld extends UploadWorld {
  promptRequest?: RecordedLine;
}

/**
 * The traffic file of a scenario: the one file that the app wrote in the
 * folder of the recordings (plan, item 12). The steps read it after the
 * employee quit the app.
 */
class TrafficRecording {
  /** A UUID, in capital letters or not. */
  static readonly uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  private constructor(private readonly file: TrafficRecordFile) {}

  /** The traffic file of the scenario. */
  static async of(world: BrowserCaptureWorld): Promise<TrafficRecording> {
    assert.ok(world.trafficFolder !== undefined, "No step asked the app to record the traffic");
    return new TrafficRecording(await TrafficRecordFile.read(world.trafficFolder));
  }

  /** The text of the file. */
  get text(): string {
    return this.file.text;
  }

  /** The request lines with this method, to an address that passes the test. */
  requests(method: string, address: (url: string) => boolean): RecordedLine[] {
    return this.file.lines.filter((line) => line.kind === "request" && line.method === method && typeof line.url === "string" && address(line.url));
  }

  /** The one request line with this method, to an address that passes the test. Fails when the file has none, or more than one. */
  oneRequest(method: string, address: (url: string) => boolean, name: string): RecordedLine {
    const requests = this.requests(method, address);
    const [request, ...others] = requests;
    assert.ok(request !== undefined && others.length === 0, `The traffic file has ${requests.length} request lines of ${name}, not one`);
    return request;
  }

  /** The response line of the request: the first response line with its ID after the request line. Fails when there is none. */
  responseOf(request: RecordedLine, name: string): RecordedLine {
    const later = this.file.lines.slice(this.file.lines.indexOf(request) + 1);
    const response = later.find((line) => line.kind === "response" && line.id === request.id);
    assert.ok(response !== undefined, `The traffic file has no response line of ${name}`);
    return response;
  }

  /** Checks that the request line and its response line have no body, and that the response line has no size of a body. */
  checkNoBody(request: RecordedLine, name: string): void {
    assert.ok(!Object.hasOwn(request, "body"), `The request line of ${name} has a body`);
    const response = this.responseOf(request, name);
    assert.ok(!Object.hasOwn(response, "body"), `The response line of ${name} has a body`);
    assert.ok(!Object.hasOwn(response, "bytes"), `The response line of ${name} has the size of the body`);
  }

  /** Checks that no line has a field for the headers of a request or a response. */
  checkNoHeaders(): void {
    for (const line of this.file.lines) assert.ok(!Object.hasOwn(line, "headers"), `A ${line.kind} line of the traffic file has headers`);
  }

  /**
   * The text that the stream items in the frames append to the messages of
   * an answer, joined in their order (fixtures README, "The answer
   * hand-off"). Thus the result does not depend on how the AI product
   * splits the text. A piece of the text is the value of an `append` op,
   * also in a patch list, or of the short form `{"v": "text"}`, which
   * repeats the op of the event before it.
   */
  textInFrames(): string {
    const items = this.file.lines.flatMap((line) =>
      line.kind === "frame" && typeof line.data === "string" ? TrafficRecording.encodedItems(JsonObject.parseArray(line.data) ?? []) : [],
    );
    const data = items
      .join("")
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => line.slice("data: ".length));
    return data.flatMap((event) => TrafficRecording.appended(JsonObject.parse(event))).join("");
  }

  /** The encoded item of each stream item in these messages of a frame, also in the catch-ups of a subscribe reply, in their order. */
  private static encodedItems(messages: readonly unknown[]): string[] {
    return messages.flatMap((message) => {
      const fields = JsonObject.from(message);
      const catchups = fields?.object("reply")?.array("catchups");
      if (catchups !== undefined) return TrafficRecording.encodedItems(catchups);
      const item = fields?.object("payload")?.object("payload")?.string("encoded_item");
      return item === undefined ? [] : [item];
    });
  }

  /** The pieces of text that one event of an answer stream appends. */
  private static appended(event: JsonObject | undefined): string[] {
    const value = event?.field("v");
    const op = event?.string("o");
    if (typeof value === "string") return op === undefined || op === "append" ? [value] : [];
    if (op !== "patch" || !Array.isArray(value)) return [];
    return value.flatMap((patch) => TrafficRecording.appended(JsonObject.from(patch)));
  }
}

// The next start of the app records the traffic. A later step starts the app.
Given("the test build of the app records the traffic", async function (this: BrowserCaptureWorld) {
  await this.recordTraffic();
});

// The body is JSON after the recorder replaced the IDs, so that a person can write a fixture from it.
Then("the traffic file has the conversation request with the prompt {string}", async function (this: TrafficRecordWorld, prompt: string) {
  const recording = await TrafficRecording.of(this);
  const address = this.runningSite.page(ChatBackend.conversationPath).href;
  const request = recording.oneRequest("POST", (url) => url === address, "the conversation request");
  const { body } = request;
  assert.ok(typeof body === "string", "The conversation request in the traffic file has no body");
  const message = JsonObject.from(JsonObject.parse(body)?.array("messages")?.[0]);
  assert.deepEqual(message?.object("content")?.array("parts"), [prompt], "The body of the conversation request in the traffic file does not have the prompt");
  this.promptRequest = request;
});

// After the hand-off in the answer stream, the answer came on the WebSocket of the page.
Then("the traffic file has the answer stream and the frames of the answer", async function (this: TrafficRecordWorld) {
  const { promptRequest, lastAnswer } = this;
  assert.ok(promptRequest !== undefined, "No step before found the conversation request");
  assert.ok(lastAnswer !== undefined, "The AI product did not answer");
  const recording = await TrafficRecording.of(this);
  const { contentType, body } = recording.responseOf(promptRequest, "the conversation request");
  assert.equal(contentType, "text/event-stream");
  assert.ok(typeof body === "string" && body !== "", "The response line of the conversation request has no answer stream");
  assert.equal(recording.textInFrames(), lastAnswer, "The frames in the traffic file do not have the answer");
});

// The storage host is on another origin than the AI product, as on chatgpt.com. The recorder reads no body of another host.
Then("the traffic file has the upload to the storage host, with no body", async function (this: TrafficRecordWorld) {
  const [file, ...others] = this.attachedFiles ?? [];
  assert.ok(file !== undefined && others.length === 0, "The employee did not attach one file");
  const { origin } = this.runningSite.uploadUrl(await this.runningSite.uploaded(file.name));
  const recording = await TrafficRecording.of(this);
  recording.checkNoBody(recording.oneRequest("PUT", (url) => url.startsWith(`${origin}/`), "the upload"), "the upload");
});

// The response body has the sign-in token of the page. The page reads the session at each load, also after the sign-in.
Then("the traffic file has the request for the sign-in session, with no body", async function (this: TrafficRecordWorld) {
  const recording = await TrafficRecording.of(this);
  const address = this.runningSite.page(PageSession.path).href;
  const requests = recording.requests("GET", (url) => url === address);
  assert.ok(requests.length > 0, "The traffic file has no request for the sign-in session");
  for (const request of requests) recording.checkNoBody(request, "the sign-in session");
});

// Each value was in the traffic of the page: the access token in the session and in the headers, the token of the
// WebSocket in the frame that the page sent, the resume token in the answer stream, and the email in the account.
Then(
  "no line of the traffic file has a token, the email, a UUID, a header or the signed query of the upload",
  async function (this: TrafficRecordWorld) {
    const site = this.runningSite;
    const recording = await TrafficRecording.of(this);
    const { text } = recording;
    // A guard: the file has the event of the resume token, so the check of the resume token is not empty.
    assert.match(text, /resume_conversation_token/, "The traffic file has no event of the resume token");
    const tokens = [
      ["the access token of the page", site.accessToken],
      ["the token of the WebSocket", ChatPage.socketToken],
      ["the resume token", ChatBackend.resumeToken],
    ] as const;
    for (const [name, token] of tokens) assert.ok(!text.includes(token), `The traffic file has ${name}`);
    assert.doesNotMatch(text, /eyJ/, "The traffic file has a token in the form of a JWT");
    assert.doesNotMatch(text, /bearer\s/i, "The traffic file has a Bearer token");
    assert.notEqual(site.account, "", "The employee has no email");
    assert.ok(!text.includes(site.account), "The traffic file has the email of the employee");
    assert.doesNotMatch(text, TrafficRecording.uuid, "The traffic file has a UUID");
    recording.checkNoHeaders();
    // The page sent the PUT of each file to its upload address, with the signed query. The reservation response has the address too.
    for (const file of this.attachedFiles ?? []) {
      const fileId = await site.uploaded(file.name);
      assert.ok(site.receivedFile(fileId) !== undefined, `The storage host got no PUT of ${file.name} with the signed query`);
      const { search, searchParams } = site.uploadUrl(fileId);
      const signature = searchParams.get("sig") ?? "";
      assert.notEqual(signature, "", `The upload address of ${file.name} has no signature`);
      assert.ok(!text.includes(search.slice(1)) && !text.includes(signature), `The traffic file has the signed query of the upload of ${file.name}`);
    }
    assert.doesNotMatch(text, /sig=/, "The traffic file has a signed query (sig=)");
  },
);

// The recorder takes the place of the reader of the capture. Thus the app opens no event log (plan, item 12, decision 2).
Then("the app wrote no event log", async function (this: BrowserCaptureWorld) {
  assert.equal(await this.runningApp.eventLog.exists(), false, "The app wrote an event log");
});
