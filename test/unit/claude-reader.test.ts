import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ClaudeReader } from "../../src/lucidio-app/capture/claude/claude-reader.ts";
import type { NetworkReader } from "../../src/lucidio-app/capture/network-event.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { NetworkEventFeed } from "../fixtures/network-event-feed.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

// The reader of Claude (tickets T07 and T14 of the plan of more AI products). It reads the prompts and the changes of
// the model. It reads no answer yet. It names each other POST to the origin of Claude with no body, to find an answer at
// an address that it does not know (rule 13 of the browser capture plan). The tests give the reader a test address: no
// test opens Claude. The README of the fixtures of Claude gives the paths and the field numbers.

/** The address of Claude that the reader gets. */
const product = new URL("https://claude.example/");
/** A path on the origin of Claude that the reader does not know. */
const path = "/api/stream";
/** The path of each action on a conversation: a prompt, a stop, or the settings of the draft. */
const performActionPath = "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction";
/** The path of the change of the model, with a fake organization ID. */
const modelPath = "/api/organizations/00000000-0000-4000-8000-0000000d0001/model_selector_state/chat";
const endpoint = `POST ${product.origin}${path}`;
const unknownMessage = "The response is an event stream, but the app does not read this address.";

/** A reader of Claude that writes to a recording sink, and a feed that gives it network events. */
function claudeReader(): { reader: NetworkReader; sink: RecordingRecordSink; feed: NetworkEventFeed } {
  const sink = new RecordingRecordSink();
  const reader = new ClaudeReader("claude-webapp", product, sink, new RecordSequence());
  return { reader, sink, feed: new NetworkEventFeed(reader, product.origin) };
}

/** The gap line of a streamed answer to the POST to `path`, with the product of Claude. */
function unknownRequestGap(time: string, seq: number): object {
  return { formatVersion: 2, time, seq, product: "claude-webapp", source: "browser", user: "unknown", type: "gap", reason: "unknown-request", message: unknownMessage, endpoint };
}

test("the reader of Claude names each other POST to the origin of Claude with no body", () => {
  const { reader } = claudeReader();

  for (const address of [`${product.origin}${path}`, `${product.origin}/`, `${product.origin}/api/organizations/o1/chat_conversations`]) {
    assert.deepEqual(reader.reads("POST", address), { requestBody: false, responseBody: false }, address);
  }
});

test("the reader of Claude names PerformAction with the bytes of its request body, and the change of the model with its request body as text", () => {
  const { reader } = claudeReader();

  assert.deepEqual(reader.reads("POST", `${product.origin}${performActionPath}`), { requestBody: true, responseBody: false, bytes: true });
  assert.deepEqual(reader.reads("PATCH", `${product.origin}${modelPath}`), { requestBody: true, responseBody: false });
  assert.deepEqual(reader.reads("PATCH", `${product.origin}/api/organizations/o1/model_selector_state/chat`), { requestBody: true, responseBody: false });
});

test("the reader of Claude does not name another method, another origin, another path of the model, or a WebSocket", () => {
  const { reader } = claudeReader();
  const others = [
    ["GET", `${product.origin}${path}`],
    ["PUT", `${product.origin}${path}`],
    ["POST", `https://other.example${path}`],
    ["POST", `https://claude.example.other${path}`],
    ["POST", `http://claude.example${path}`],
    ["GET", `${product.origin}${performActionPath}`],
    ["POST", `https://other.example${performActionPath}`],
    ["PATCH", `https://other.example${modelPath}`],
    ["PATCH", `${product.origin}/api/organizations//model_selector_state/chat`],
    ["PATCH", `${product.origin}/api/organizations/o1/o2/model_selector_state/chat`],
    ["PATCH", `${product.origin}/api/organizations/o1/model_selector_state/other`],
    ["PUT", `${product.origin}${modelPath}`],
  ] as const;

  for (const [method, address] of others) assert.equal(reader.reads(method, address), undefined, `${method} ${address}`);
  assert.equal(reader.readsSocket("wss://claude.example/api/ws"), false);
});

test("a streamed answer with a status from 200 to 299 gives one unknown-request gap line at the time of the response, with the endpoint and no text of the body", () => {
  for (const [status, contentType] of [
    [200, "text/event-stream"],
    [299, "text/event-stream; charset=utf-8"],
  ] as const) {
    const { sink, feed } = claudeReader();
    feed.request("c1", "POST", path);

    const answered = feed.response("c1", status, contentType);
    // The tap gives no data of a request that the reader names with no body. This data checks that no line has it.
    feed.data("c1", 'data: {"text":"Secret answer"}\n\n');
    feed.finished("c1");

    assert.deepEqual(sink.records, [unknownRequestGap(answered, 1)], `${status} ${contentType}`);
  }
});

test("an answer that does not stream, a redirect, an HTTP error, a failure and an abort give no line, and the reader forgets the request at its end", () => {
  const { sink, feed } = claudeReader();
  // Each end is the last event of the request, as the tap gives it: `finished` after a response, the redirect, or `failed`.
  const ends: readonly ((requestId: string) => void)[] = [
    (requestId) => {
      feed.response(requestId, 200, "application/json");
      feed.finished(requestId);
    },
    (requestId) => {
      feed.response(requestId, 204, "");
      feed.finished(requestId);
    },
    (requestId) => feed.redirect(requestId, 303),
    (requestId) => {
      feed.response(requestId, 500, "text/event-stream");
      feed.finished(requestId);
    },
    (requestId) => feed.failed(requestId, "net::ERR_CONNECTION_RESET"),
    (requestId) => feed.failed(requestId, "net::ERR_ABORTED"),
  ];

  for (const [index, end] of ends.entries()) {
    feed.request(`c${index}`, "POST", path);
    end(`c${index}`);
    // A streamed response with the ID of a request that ended gives no line: the reader forgot the request.
    feed.response(`c${index}`);
  }

  assert.deepEqual(sink.records, []);
});

test("each streamed answer gives its own gap line, with the next seq of the counter", () => {
  const { sink, feed } = claudeReader();
  feed.request("c1", "POST", path);
  feed.request("c2", "POST", path);

  const second = feed.response("c2");
  const first = feed.response("c1");

  assert.deepEqual(sink.records, [unknownRequestGap(second, 1), unknownRequestGap(first, 2)]);
});

/** The message of the capture-stopped gap line of each cause of a stop other than a quit. */
const stopMessages = {
  crash: "The page crashed.",
  detach: "The debugger of the page detached.",
  enable: "The command Network.enable failed or did not end in 5 seconds.",
} as const;

test("a stop of the capture with the cause crash, detach or enable gives a capture-stopped gap line with the product of Claude, and a quit gives no line", () => {
  for (const cause of ["crash", "detach", "enable", "quit"] as const) {
    const { sink, feed } = claudeReader();

    const stopped = feed.captureStopped(cause);

    const lines = cause === "quit" ? [] : [{ formatVersion: 2, time: stopped, seq: 1, product: "claude-webapp", source: "browser", user: "unknown", type: "gap", reason: "capture-stopped", message: stopMessages[cause] }];
    assert.deepEqual(sink.records, lines, cause);
  }
});

test("after a stop of the capture, the reader forgets the open requests, and reads the new requests as before", () => {
  const { sink, feed } = claudeReader();
  feed.request("c1", "POST", path);
  feed.captureStopped("detach");

  feed.response("c1");
  feed.request("c2", "POST", path);
  const answered = feed.response("c2");

  assert.deepEqual(
    sink.records.map((record) => (record.type === "gap" ? `${record.reason} ${record.seq}` : record.type)),
    ["capture-stopped 1", "unknown-request 2"],
  );
  assert.equal(sink.records[1]?.time, answered);
});

/** The fields of each prompt line of the reader of Claude. */
const promptBase = { formatVersion: 2, product: "claude-webapp", source: "browser", user: "unknown", type: "prompt" } as const;

/** The page sends the request of the sample with this name to PerformAction, and Claude answers it. Returns the time of the request. */
function sendAction(feed: NetworkEventFeed, requestId: string, name: string): string {
  const time = feed.requestBytes(requestId, "POST", performActionPath, ClaudeFixtures.body(name));
  feed.response(requestId, 200, "application/proto");
  feed.finished(requestId);
  return time;
}

/** The page sends the change of the model with this JSON body. */
function changeModel(feed: NetworkEventFeed, requestId: string, body: string): void {
  feed.request(requestId, "PATCH", modelPath, body);
  feed.response(requestId, 200, "application/json");
  feed.finished(requestId);
}

test("a prompt gives a prompt line at the time of its request, with the conversation ID as the thread ID, the ID of the prompt message, the model and the text", () => {
  const { sink, feed } = claudeReader();

  const sent = sendAction(feed, "p1", "prompt-new-conversation.request.message.json");

  assert.deepEqual(sink.records, [
    {
      ...promptBase,
      time: sent,
      seq: 1,
      threadId: "00000000-0000-4000-8000-0000000c0001",
      messageId: "00000000-0000-4000-8000-0000000a0001",
      model: "claude-a",
      text: "Say hello in one short sentence.",
    },
  ]);
});

test("the settings of the draft, the stop and the action that attaches a file give no line", () => {
  const { sink, feed } = claudeReader();

  for (const [index, name] of ["draft-settings.request.message.json", "stop.request.message.json", "attach-file.request.message.json"].entries()) {
    sendAction(feed, `a${index}`, name);
  }

  assert.deepEqual(sink.records, []);
});

test("when the page named no model yet, a prompt with no model in its request gives a prompt line with no model", () => {
  const { sink, feed } = claudeReader();

  const sent = sendAction(feed, "p1", "prompt-reopened-conversation.request.message.json");

  assert.deepEqual(sink.records, [
    {
      ...promptBase,
      time: sent,
      seq: 1,
      threadId: "00000000-0000-4000-8000-0000000c0001",
      messageId: "00000000-0000-4000-8000-0000000a0009",
      text: "Name one fruit in one short sentence.",
    },
  ]);
});

/** The model of each prompt line of the sink, in the order of the lines. */
function promptModels(sink: RecordingRecordSink): (string | undefined)[] {
  return sink.records.map((record) => (record.type === "prompt" ? record.model : `${record.type} line`));
}

test("a prompt with no model in its request gets the model of an earlier prompt", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");
  sendAction(feed, "p2", "prompt-next.request.message.json");
  sendAction(feed, "p3", "prompt-other-model.request.message.json");
  sendAction(feed, "p4", "prompt-to-stop.request.message.json");

  assert.deepEqual(promptModels(sink), ["claude-a", "claude-a", "claude-b", "claude-b"]);
});

test("a prompt with no model in its request gets the model of a later change of the model, and a model in the request comes first", () => {
  const { sink, feed } = claudeReader();

  sendAction(feed, "p1", "prompt-new-conversation.request.message.json");
  changeModel(feed, "m1", ClaudeFixtures.text("model-selector-state.request.json"));
  sendAction(feed, "p2", "prompt-next.request.message.json");
  changeModel(feed, "m2", '{"model":"claude-c"}');
  sendAction(feed, "p3", "prompt-new-conversation.request.message.json");
  sendAction(feed, "p4", "prompt-next.request.message.json");

  assert.deepEqual(promptModels(sink), ["claude-a", "claude-b", "claude-a", "claude-a"]);
});

test("a change of the model with no model in its body, or with a body that is not JSON, does not change the model, and gives no line", () => {
  const { sink, feed } = claudeReader();

  changeModel(feed, "m1", ClaudeFixtures.text("model-selector-state.request.json"));
  for (const [index, body] of ['{"model":""}', '{"model":7}', "{}", "[]", "not JSON"].entries()) changeModel(feed, `m${index + 2}`, body);
  feed.request("m9", "PATCH", modelPath);
  sendAction(feed, "p1", "prompt-next.request.message.json");

  assert.deepEqual(promptModels(sink), ["claude-b"]);
});

test("after a stop of the capture, the reader keeps the last model that the page named", () => {
  const { sink, feed } = claudeReader();

  changeModel(feed, "m1", ClaudeFixtures.text("model-selector-state.request.json"));
  feed.captureStopped("detach");
  sendAction(feed, "p1", "prompt-next.request.message.json");

  assert.deepEqual(promptModels(sink), ["gap line", "claude-b"]);
});
