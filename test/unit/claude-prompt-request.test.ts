import assert from "node:assert/strict";
import { test } from "node:test";
import { ClaudePromptRequest, UnreadablePrompt } from "../../src/lucidio-app/capture/claude/claude-prompt-request.ts";
import type { RequestSent } from "../../src/lucidio-app/capture/network-event.ts";
import type { MessageTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";

// The prompt request of Claude (ticket T14 of the plan of more AI products, row 1, and rule 12). The class gets a
// request of PerformAction with the bytes of its body, and gives the facts of the prompt. The README of the fixtures of
// Claude gives the field numbers: 1.2 the conversation ID, 2.1 the ID of the prompt message, 2.3 the text, 2.7.2 the
// model, and 2.4 each file, with its file ID in 2.4.1 and its name in 2.4.2.

/** The request event of a PerformAction with these bytes, as the tap gives it to a reader that reads the body as bytes. */
function performAction(bytes?: Uint8Array): RequestSent {
  return {
    kind: "request",
    requestId: "r1",
    time: "2026-12-12T10:00:00.000Z",
    method: "POST",
    url: "https://claude.example/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction",
    ...(bytes === undefined ? {} : { bytes }),
  };
}

/** The request event of the sample with this name. */
function sample(name: string): RequestSent {
  return performAction(ClaudeFixtures.body(name));
}

/** The request event of the sample with this name, after `change` changed a copy of its tree. */
function changedSample(name: string, change: (tree: Record<string, Record<string, unknown>>) => void): RequestSent {
  const tree = structuredClone(ClaudeFixtures.tree(name)) as Record<string, Record<string, unknown>>;
  change(tree);
  return performAction(MessageTreeBytes.message(tree as unknown as MessageTree));
}

/** The facts of the request that have a value, as a plain object, so that a test also sees a field that it does not expect. */
function facts(request: RequestSent): object {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof ClaudePromptRequest, `The request is not a prompt that the class can read: ${JSON.stringify(read)}`);
  return Object.fromEntries(Object.entries(read).filter(([, value]) => value !== undefined));
}

/** The cause of a request that the class cannot read. */
function cause(request: RequestSent): string {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof UnreadablePrompt, `The class read the request: ${JSON.stringify(read)}`);
  return read.cause;
}

const conversation1 = "00000000-0000-4000-8000-0000000c0001";
const conversation2 = "00000000-0000-4000-8000-0000000c0002";

test("each prompt of the fixtures gives its text, its model, its conversation ID, the ID of its message and its files, and no other value", () => {
  const prompts: readonly (readonly [string, object])[] = [
    [
      "prompt-new-conversation.request.message.json",
      { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0001", model: "claude-a", text: "Say hello in one short sentence.", files: [] },
    ],
    ["prompt-next.request.message.json", { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0002", text: "Now say it in French.", files: [] }],
    [
      "prompt-other-model.request.message.json",
      { conversationId: conversation2, messageId: "00000000-0000-4000-8000-0000000a0003", model: "claude-b", text: "What is the capital of France?", files: [] },
    ],
    [
      "prompt-to-stop.request.message.json",
      { conversationId: conversation2, messageId: "00000000-0000-4000-8000-0000000a0004", text: "What is the weather in Example Town this week?", files: [] },
    ],
    [
      "prompt-with-file.request.message.json",
      {
        conversationId: conversation2,
        messageId: "00000000-0000-4000-8000-0000000a0007",
        text: "Summarize this file in one sentence.",
        files: [{ name: "expenses.csv", fileId: "00000000-0000-4000-8000-0000000f0001" }],
      },
    ],
    [
      "prompt-with-image.request.message.json",
      {
        conversationId: conversation2,
        messageId: "00000000-0000-4000-8000-0000000a0008",
        text: "Describe this chart in one sentence.",
        files: [{ name: "chart.png", fileId: "00000000-0000-4000-8000-0000000f0002" }],
      },
    ],
    [
      "prompt-reopened-conversation.request.message.json",
      { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0009", text: "Name one fruit in one short sentence.", files: [] },
    ],
  ];

  for (const [name, expected] of prompts) assert.deepEqual(facts(sample(name)), expected, name);
});

test("a prompt gives each file of 2.4 in its order, leaves out a file with no name, and gives no file ID when 2.4.1 is absent", () => {
  const request = changedSample("prompt-with-file.request.message.json", (tree) => {
    tree["2"] = { ...tree["2"], 4: [{ 1: "file-1", 2: "first.csv", 3: 10, 4: "text/csv" }, { 1: "file-2", 3: 20 }, { 2: "third.png" }] };
  });

  assert.deepEqual(facts(request), {
    conversationId: conversation2,
    messageId: "00000000-0000-4000-8000-0000000a0007",
    text: "Summarize this file in one sentence.",
    files: [{ name: "first.csv", fileId: "file-1" }, { name: "third.png" }],
  });
});

test("a prompt with no ID of its message, or with no model in 2.7, gives no message ID or no model", () => {
  const request = changedSample("prompt-new-conversation.request.message.json", (tree) => {
    delete tree["2"]?.["1"];
    tree["2"] = { ...tree["2"], 7: { 1: 1 } };
  });

  assert.deepEqual(facts(request), { conversationId: conversation1, text: "Say hello in one short sentence.", files: [] });
});

test("the stop, the settings of the draft and the action that attaches a file are not a prompt", () => {
  for (const name of ["stop.request.message.json", "draft-settings.request.message.json", "attach-file.request.message.json"]) {
    assert.equal(ClaudePromptRequest.read(sample(name)), ClaudePromptRequest.notAPrompt, name);
  }
});

test("a request with no body, or a body that is not a protobuf message, gives the cause", () => {
  assert.equal(cause(performAction()), "The request has no body.");
  // A frame of the Connect protocol starts with the flag 0: a tag with the field number 0.
  assert.equal(cause(performAction(ProtobufBytes.frame(0, ClaudeFixtures.body("prompt-next.request.message.json")))), "The body is not a protobuf message: field number not from 1 to 536870911.");
});

test("a prompt with no text, or with an empty text, gives the cause", () => {
  for (const text of [undefined, ""]) {
    const request = changedSample("prompt-next.request.message.json", (tree) => {
      if (text === undefined) delete tree["2"]?.["3"];
      else tree["2"] = { ...tree["2"], 3: text };
    });
    assert.equal(cause(request), "The prompt has no text in field 2.3.", String(text));
  }
});

test("a prompt with no conversation ID gives the cause", () => {
  for (const change of [(tree: Record<string, Record<string, unknown>>) => delete tree["1"]?.["2"], (tree: Record<string, Record<string, unknown>>) => delete tree["1"]]) {
    assert.equal(cause(changedSample("prompt-next.request.message.json", change)), "The body has no conversation ID in field 1.2.");
  }
});

test("a field of the wrong type gives the cause, with the path of the field", () => {
  const cases: readonly (readonly [(tree: Record<string, Record<string, unknown>>) => void, string])[] = [
    [(tree) => (tree["2"] = 7 as unknown as Record<string, unknown>), "Field 2 is not a message."],
    [(tree) => (tree["1"] = 7 as unknown as Record<string, unknown>), "Field 1 is not a message."],
    [(tree) => (tree["1"] = { ...tree["1"], 2: 7 }), "Field 1.2 is not a text."],
    [(tree) => (tree["2"] = { ...tree["2"], 3: 7 }), "Field 2.3 is not a text."],
    // Three zero bytes are not a text: a text has no control character other than a tab and the end of a line.
    [(tree) => (tree["2"] = { ...tree["2"], 3: { bytes: 3 } }), "Field 2.3 is not a text."],
    [(tree) => (tree["2"] = { ...tree["2"], 1: 7 }), "Field 2.1 is not a text."],
    [(tree) => (tree["2"] = { ...tree["2"], 7: 7 }), "Field 2.7 is not a message."],
    [(tree) => (tree["2"] = { ...tree["2"], 7: { 2: 7 } }), "Field 2.7.2 is not a text."],
    [(tree) => (tree["2"] = { ...tree["2"], 4: [{ 2: "first.csv" }, 7] }), "Field 2.4 is not a message."],
    [(tree) => (tree["2"] = { ...tree["2"], 4: { 2: 7 } }), "Field 2.4.2 is not a text."],
    [(tree) => (tree["2"] = { ...tree["2"], 4: { 1: 7, 2: "first.csv" } }), "Field 2.4.1 is not a text."],
  ];

  for (const [change, expected] of cases) assert.equal(cause(changedSample("prompt-next.request.message.json", change)), expected, expected);
});

test("a field that is not a list, with more than one value, gives the cause", () => {
  const cases: readonly (readonly [(tree: Record<string, Record<string, unknown>>) => void, string])[] = [
    [(tree) => (tree["2"] = { ...tree["2"], 3: ["Now say it in French.", "Another text."] }), "Field 2.3 has more than one value."],
    [(tree) => (tree["1"] = { ...tree["1"], 2: [conversation1, conversation2] }), "Field 1.2 has more than one value."],
    [(tree) => (tree["2"] = [tree["2"], tree["2"]] as unknown as Record<string, unknown>), "Field 2 has more than one value."],
  ];

  for (const [change, expected] of cases) assert.equal(cause(changedSample("prompt-next.request.message.json", change)), expected, expected);
});
