import assert from "node:assert/strict";
import { After, Given, Then, When } from "@cucumber/cucumber";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import { TestPlaceholderKey } from "../fixtures/test-placeholder-key.ts";
import { McpRequests } from "../fixtures/test-relay/mcp-requests.ts";
import { TestRelayRun } from "../fixtures/test-relay/test-relay-run.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";
import { TrafficRecordFile } from "../fixtures/traffic-record-file.ts";
import type { BrowserCaptureWorld } from "./browser-capture.steps.ts";

// The keyed placeholders of the plan of Phase 0 task 6 (rule 10, decision D6).
// The app and the laptop part get the same placeholder key. Thus the traffic
// file and the call record give one ID the same placeholder.

/**
 * The state of a scenario of the keyed placeholders. The world of the browser
 * capture is the world of each scenario, thus each field has a name that the
 * other steps do not use.
 */
interface PlaceholderWorld extends BrowserCaptureWorld {
  /** The placeholder key of the scenario: 64 hex digits, new and random. No step writes it. */
  placeholderKey?: string;
  /** The relay, and the laptop part with the placeholder key. The scenario stops them at its end. */
  keyedRelayRun?: TestRelayRun;
  /** The ID of the conversation that the AI product shows. */
  shownConversationId?: string;
}

/** A keyed placeholder of a UUID: `<uuid-k` and 12 hex digits (plan, rule 10). */
const keyedUuid = /^<uuid-k[0-9a-f]{12}>$/;
/** The prompt of the employee in the conversation. Test text only. */
const prompt = "Look up record R-1.";
/** The answer of the AI product. Test text only. */
const answer = "Record R-1 is open.";

/** The value that a step before set. Fails with the message `missing` when no step set it. */
function given<T>(value: T | undefined, missing: string): T {
  assert.ok(value !== undefined, missing);
  return value;
}

/** The relay and the laptop part of the scenario, which a step before must start. */
function keyedRunOf(world: PlaceholderWorld): TestRelayRun {
  return given(world.keyedRelayRun, "The test relay did not start");
}

/**
 * The traffic file of the scenario. The employee quits the app first: the app
 * writes the lines of the open requests at the quit (plan of the browser
 * capture, item 12). A second quit does nothing.
 */
async function trafficFileOf(world: PlaceholderWorld): Promise<TrafficRecordFile> {
  const folder = given(world.trafficFolder, "No step asked the app to record the traffic");
  await world.runningApp.quit();
  return TrafficRecordFile.read(folder);
}

/**
 * The body of the last tool call in the call record, as JSON. The step waits
 * for the timing line of that call: then the laptop part has written each
 * line of the call.
 */
function recordedToolCall(world: PlaceholderWorld): Promise<JsonObject> {
  return keyedRunOf(world).callRecord.waitFor("the request line and the timing line of the tool call", (lines) => {
    const request = lines.findLast((line) => line.kind === "request" && line.method === "tools/call");
    if (request === undefined || !lines.some((line) => line.kind === "timing" && line.id === request.id)) return undefined;
    return typeof request.body === "string" ? JsonObject.parse(request.body) : undefined;
  });
}

Given(
  "the app records the traffic, and the laptop part writes the call record, with the same placeholder key",
  async function (this: PlaceholderWorld) {
    // The person makes the run key at the start of the run, as with `openssl rand -hex 32`. The app starts in a later step.
    const key = TestPlaceholderKey.make();
    this.placeholderKey = key;
    await this.recordTraffic(key);
    this.keyedRelayRun = await TestRelayRun.start({ placeholderKey: key });
    await this.keyedRelayRun.linkLaptop();
  },
);

// The page sends the ID in the conversation request of a prompt, and the answer stream has it, as on chatgpt.com.
Given("the AI product shows the conversation {string}", async function (this: PlaceholderWorld, conversationId: string) {
  await this.start({ conversationId });
  await this.sendPrompt(prompt);
  await this.answer(answer);
  this.shownConversationId = conversationId;
});

// ChatGPT sends the anonymized conversation ID in `openai/session` (plan, fact F9).
When("the test client calls {string} with the same ID as the conversation ID", async function (this: PlaceholderWorld, tool: string) {
  const run = keyedRunOf(this);
  const requests = new McpRequests("2026-07-28", { session: given(this.shownConversationId, "The AI product shows no conversation") });
  await run.client.sendAll(requests.start());
  const reply = await run.client.send(requests.callTool(tool, { recordId: "R-1" }));
  assert.equal(reply.status, 200, `The tool call got HTTP ${reply.status}`);
});

Then("the traffic file and the call record have the same placeholder for that ID", async function (this: PlaceholderWorld) {
  const address = this.runningSite.page(ChatBackend.conversationPath).href;
  const request = (await trafficFileOf(this)).lines.find((line) => line.kind === "request" && line.method === "POST" && line.url === address);
  assert.ok(typeof request?.body === "string", "The traffic file has no conversation request with a body");
  const inTraffic = JsonObject.parse(request.body)?.string("conversation_id");
  const inCallRecord = (await recordedToolCall(this)).object("params")?.object("_meta")?.string("openai/session");

  assert.match(inTraffic ?? "", keyedUuid, "The conversation request in the traffic file has no keyed placeholder for the ID");
  assert.match(inCallRecord ?? "", keyedUuid, "The tool call in the call record has no keyed placeholder for the ID");
  assert.equal(inCallRecord, inTraffic, "The call record and the traffic file have different placeholders for the ID");
});

// The step reads the raw text of each file. A message names a value, and does not show it.
Then("no file has the ID or the placeholder key", async function (this: PlaceholderWorld) {
  await recordedToolCall(this);
  const callRecords = await keyedRunOf(this).callRecord.texts();
  assert.ok(callRecords.length > 0, "The folder of the call record has no file");
  const files = [{ name: "The traffic file", text: (await trafficFileOf(this)).text }, ...callRecords.map((text) => ({ name: "A file of the call record", text }))];
  const values = [
    { what: "the conversation ID", value: given(this.shownConversationId, "The AI product shows no conversation") },
    { what: "the placeholder key", value: given(this.placeholderKey, "No step made a placeholder key") },
  ];
  for (const { name, text } of files) {
    for (const { what, value } of values) assert.ok(!text.toLowerCase().includes(value.toLowerCase()), `${name} has ${what}`);
  }
});

After(async function (this: PlaceholderWorld) {
  await this.keyedRelayRun?.close();
});
