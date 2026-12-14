import assert from "node:assert/strict";
import { test } from "node:test";
import { ClaudePromptRequest, ModelChange, Stop, UnknownAction, UnreadablePrompt } from "../../src/lucidio-app/capture/claude/claude-prompt-request.ts";
import type { RequestSent } from "../../src/lucidio-app/capture/network-event.ts";
import type { MessageTree } from "../../src/lucidio-app/traffic-record/traffic-line.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { MessageTreeBytes } from "../fixtures/message-tree-bytes.ts";
import { ProtobufBytes } from "../fixtures/protobuf-bytes.ts";

// The prompt request of Claude (ticket T14 of the plan of more AI products, row 1, ticket T19, row 1, ticket T31, row 2,
// ticket T17, row 2, and rule 12). The class gets a request of PerformAction with the bytes of its body, and gives the facts of the prompt.
// The README of the fixtures of Claude gives the field numbers: 1.2 the conversation ID, 2.1 the ID of the prompt
// message, 2.3 the text, 2.7.2 the model, and 2.4 each file, with its file ID in 2.4.1 and its name in 2.4.2. The field
// after the head in field 1 tells the action: 2 a prompt, 3 a stop, 9 a setting of the conversation, 15 the settings of
// the draft, and 27 a change of the model inside a conversation, with the model in 27.1.2. A stop names the answer message
// in 3.1.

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

/** The values of `read` that are not undefined, as a plain object, so that a test also sees a field that it does not expect. */
function definedValues(read: object): object {
  return Object.fromEntries(Object.entries(read).filter(([, value]) => value !== undefined));
}

/** The facts of the request that have a value, as a plain object. */
function facts(request: RequestSent): object {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof ClaudePromptRequest, `The request is not a prompt that the class can read: ${JSON.stringify(read)}`);
  return definedValues(read);
}

/** The cause of a request that the class cannot read. */
function cause(request: RequestSent): string {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof UnreadablePrompt, `The class read the request: ${JSON.stringify(read)}`);
  return read.cause;
}

const conversation1 = "00000000-0000-4000-8000-0000000c0001";
const conversation2 = "00000000-0000-4000-8000-0000000c0002";

test("each prompt of the fixtures gives its text, its model, its conversation ID, the IDs of its message and of its answer message, and its files, and no other value", () => {
  const prompts: readonly (readonly [string, object])[] = [
    [
      "prompt-new-conversation.request.message.json",
      { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0001", answerId: "00000000-0000-4000-8000-0000000b0001", model: "claude-a", text: "Say hello in one short sentence.", files: [] },
    ],
    ["prompt-next.request.message.json", { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0002", answerId: "00000000-0000-4000-8000-0000000b0002", text: "Now say it in French.", files: [] }],
    [
      "prompt-other-model.request.message.json",
      { conversationId: conversation2, messageId: "00000000-0000-4000-8000-0000000a0003", answerId: "00000000-0000-4000-8000-0000000b0003", model: "claude-b", text: "What is the capital of France?", files: [] },
    ],
    [
      "prompt-to-stop.request.message.json",
      { conversationId: conversation2, messageId: "00000000-0000-4000-8000-0000000a0004", answerId: "00000000-0000-4000-8000-0000000b0004", text: "What is the weather in Example Town this week?", files: [] },
    ],
    [
      "prompt-with-file.request.message.json",
      {
        conversationId: conversation2,
        messageId: "00000000-0000-4000-8000-0000000a0007",
        answerId: "00000000-0000-4000-8000-0000000b0007",
        text: "Summarize this file in one sentence.",
        files: [{ name: "expenses.csv", fileId: "00000000-0000-4000-8000-0000000f0001" }],
      },
    ],
    [
      "prompt-with-image.request.message.json",
      {
        conversationId: conversation2,
        messageId: "00000000-0000-4000-8000-0000000a0008",
        answerId: "00000000-0000-4000-8000-0000000b0008",
        text: "Describe this chart in one sentence.",
        files: [{ name: "chart.png", fileId: "00000000-0000-4000-8000-0000000f0002" }],
      },
    ],
    [
      "prompt-reopened-conversation.request.message.json",
      { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0009", answerId: "00000000-0000-4000-8000-0000000b0009", text: "Name one fruit in one short sentence.", files: [] },
    ],
    // The prompt after a change of the model inside a conversation has no model (ticket T31).
    ["prompt-after-model-change.request.message.json", { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0010", answerId: "00000000-0000-4000-8000-0000000b0010", text: "Now say it in German.", files: [] }],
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
    answerId: "00000000-0000-4000-8000-0000000b0007",
    text: "Summarize this file in one sentence.",
    files: [{ name: "first.csv", fileId: "file-1" }, { name: "third.png" }],
  });
});

test("a prompt with no ID of its message or of its answer message, or with no model in 2.7, gives no message ID, no answer ID or no model", () => {
  const request = changedSample("prompt-new-conversation.request.message.json", (tree) => {
    delete tree["2"]?.["1"];
    delete tree["2"]?.["2"];
    tree["2"] = { ...tree["2"], 7: { 1: 1 } };
  });
  const emptyAnswerId = changedSample("prompt-next.request.message.json", (tree) => {
    tree["2"] = { ...tree["2"], 2: "" };
  });

  assert.deepEqual(facts(request), { conversationId: conversation1, text: "Say hello in one short sentence.", files: [] });
  assert.deepEqual(facts(emptyAnswerId), { conversationId: conversation1, messageId: "00000000-0000-4000-8000-0000000a0002", text: "Now say it in French.", files: [] });
});

test("the settings of the draft and the action that attaches a file are not a prompt", () => {
  // From ticket T17, the class reads the stop: see the tests of the stop at the end of this file.
  for (const name of ["draft-settings.request.message.json", "attach-file.request.message.json"]) {
    assert.equal(ClaudePromptRequest.read(sample(name)), ClaudePromptRequest.notAPrompt, name);
  }
});

test("a request with no body, or with a body of 0 bytes, or a body that is not a protobuf message, gives the cause", () => {
  assert.equal(cause(performAction()), "The request has no body.");
  // A body of 0 bytes is a protobuf message with no field, also no field 1: the request has no body.
  assert.equal(cause(performAction(new Uint8Array(0))), "The request has no body.");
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
    // The ID of the answer message (ticket T15).
    [(tree) => (tree["2"] = { ...tree["2"], 2: 7 }), "Field 2.2 is not a text."],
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

/** The head of stop.request.message.json, with the conversation ID `conversation2` in 1.2. */
const stopHead = ClaudeFixtures.tree("stop.request.message.json")["1"];

test("the action of field 9, and a known action next to a field that the class does not know, are not a prompt", () => {
  const trees: readonly MessageTree[] = [
    { 1: stopHead, 9: { 1: { 17: "high" } } },
    { 1: stopHead, 22: 1, 15: { 1: { 12: "Europe/Example" } } },
  ];

  for (const tree of trees) assert.equal(ClaudePromptRequest.read(performAction(MessageTreeBytes.message(tree))), ClaudePromptRequest.notAPrompt, JSON.stringify(tree));
});

test("an action that the class does not know gives the number of the first field after field 1, and the conversation ID when the class can read it", () => {
  const head = ProtobufBytes.length(1, MessageTreeBytes.message(stopHead as MessageTree));
  const cases: readonly (readonly [string, Uint8Array, number, string | undefined])[] = [
    ["field 22", MessageTreeBytes.message({ 1: stopHead, 22: { 1: "00000000-0000-4000-8000-0000000b0004" } } as MessageTree), 22, conversation2],
    // A tree gives its fields in the order of their numbers, so this body comes from its fields, in this order.
    ["field 30, then the head and field 22", ProtobufBytes.message(ProtobufBytes.varint(30, 1), head, ProtobufBytes.varint(22, 1)), 30, conversation2],
    ["a conversation ID of the wrong type", MessageTreeBytes.message({ 1: { 2: 7 }, 7: 1 } as MessageTree), 7, undefined],
    ["a head of the wrong type", MessageTreeBytes.message({ 1: 7, 7: 1 } as MessageTree), 7, undefined],
  ];

  for (const [name, body, field, conversationId] of cases) {
    const read = ClaudePromptRequest.read(performAction(body));
    assert.ok(read instanceof UnknownAction, name);
    assert.deepEqual({ field: read.field, conversationId: read.conversationId }, { field, conversationId }, name);
  }
});

test("a cause after the class read field 1.2 has the conversation ID, and a cause about the body or about field 1.2 has none", () => {
  const read = (request: RequestSent): UnreadablePrompt => {
    const result = ClaudePromptRequest.read(request);
    assert.ok(result instanceof UnreadablePrompt, `The class read the request: ${JSON.stringify(result)}`);
    return result;
  };
  const noText = changedSample("prompt-next.request.message.json", (tree) => {
    delete tree["2"]?.["3"];
  });
  const wrongConversation = changedSample("prompt-next.request.message.json", (tree) => {
    tree["1"] = { ...tree["1"], 2: 7 };
  });

  assert.equal(read(noText).conversationId, conversation1);
  assert.equal(read(performAction(MessageTreeBytes.message({ 1: stopHead } as MessageTree))).conversationId, conversation2);
  assert.equal(read(performAction(MessageTreeBytes.message({ 1: stopHead } as MessageTree))).cause, "The body has no action: it has only field 1.");
  for (const request of [wrongConversation, performAction(), performAction(new Uint8Array(0)), performAction(ProtobufBytes.frame(0, ClaudeFixtures.body("prompt-next.request.message.json")))]) {
    assert.equal(read(request).conversationId, undefined);
  }
});

// Ticket T31, row 2: the action of field 27 is a change of the model inside a conversation. 27.1.2 is the model, in the
// form of 2.7.2 of a prompt. The conversation ID is in 1.2. A change of the model has the conversation ID when the class
// can read it: it is the thread ID of the error line of a failed change. From ticket T15, a change of the model needs a
// conversation ID: the reader keeps the last model for each conversation.
// A body with field 2 is a prompt. Else a body with field 27 is a change of the model, also next to a field 3, 9 or 15,
// or next to a field that the class does not know.

/** The sample of the change of the model inside a conversation, with the conversation ID `conversation1` in 1.2. */
const modelChangeSample = "model-change.request.message.json";
/** The cause of a change of the model with no model that the class can read. */
const noModel = "The change of the model has no model in field 27.1.2.";

/** The values of the change of the model that the class gives for this request and that have a value, as a plain object. */
function modelChange(request: RequestSent): object {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof ModelChange, `The request is not a change of the model that the class can read: ${JSON.stringify(read)}`);
  return definedValues(read);
}

/** The cause and the conversation ID of a request that the class cannot read. */
function causeAndConversation(request: RequestSent): object {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof UnreadablePrompt, `The class read the request: ${JSON.stringify(read)}`);
  return { cause: read.cause, conversationId: read.conversationId };
}

test("the action of field 27 of the fixtures is a change of the model, with the model in 27.1.2, the conversation ID in 1.2, and no other value", () => {
  assert.deepEqual(modelChange(sample(modelChangeSample)), { model: "claude-b", conversationId: conversation1 });
});

test("a body with field 27 and no model in 27.1.2, or with an empty model, gives the cause, with the conversation ID", () => {
  const cases: readonly (readonly [string, (tree: Record<string, Record<string, unknown>>) => void])[] = [
    ["no field 27.1", (tree) => (tree["27"] = {})],
    ["no field 27.1.2", (tree) => (tree["27"] = { 1: {} })],
    ["an empty model", (tree) => (tree["27"] = { 1: { 2: "" } })],
  ];

  for (const [name, change] of cases) {
    assert.deepEqual(causeAndConversation(changedSample(modelChangeSample, change)), { cause: noModel, conversationId: conversation1 }, name);
  }
});

test("a field of the wrong type, or with more than one value, on the path 27.1.2 gives the cause, with the conversation ID", () => {
  const cases: readonly (readonly [(tree: Record<string, Record<string, unknown>>) => void, string])[] = [
    [(tree) => (tree["27"] = 7 as unknown as Record<string, unknown>), "Field 27 is not a message."],
    [(tree) => (tree["27"] = { 1: 7 }), "Field 27.1 is not a message."],
    [(tree) => (tree["27"] = { 1: { 2: 7 } }), "Field 27.1.2 is not a text."],
    // Three zero bytes are not a text: a text has no control character other than a tab and the end of a line.
    [(tree) => (tree["27"] = { 1: { 2: { bytes: 3 } } }), "Field 27.1.2 is not a text."],
    [(tree) => (tree["27"] = { 1: { 2: ["claude-b", "claude-c"] } }), "Field 27.1.2 has more than one value."],
    [(tree) => (tree["27"] = [tree["27"], tree["27"]] as unknown as Record<string, unknown>), "Field 27 has more than one value."],
  ];

  for (const [change, expected] of cases) {
    assert.deepEqual(causeAndConversation(changedSample(modelChangeSample, change)), { cause: expected, conversationId: conversation1 }, expected);
  }
});

test("a change of the model needs a conversation ID (ticket T15): a field 1.2 that the class cannot read, an empty one, or no field 1 gives the cause, with no conversation ID", () => {
  const noConversation = "The change of the model has no conversation ID in field 1.2.";
  const cases: readonly (readonly [string, (tree: Record<string, Record<string, unknown>>) => void, string])[] = [
    ["a conversation ID of the wrong type", (tree) => (tree["1"] = { ...tree["1"], 2: 7 }), "Field 1.2 is not a text."],
    ["an empty conversation ID", (tree) => (tree["1"] = { ...tree["1"], 2: "" }), noConversation],
    ["no field 1.2", (tree) => delete tree["1"]?.["2"], noConversation],
    ["no field 1", (tree) => delete tree["1"], noConversation],
  ];

  for (const [name, change, expected] of cases) {
    assert.deepEqual(causeAndConversation(changedSample(modelChangeSample, change)), { cause: expected, conversationId: undefined }, name);
    // The cause about the model comes first.
    const noModelChange = changedSample(modelChangeSample, (tree) => {
      change(tree);
      tree["27"] = { 1: {} };
    });
    assert.deepEqual(causeAndConversation(noModelChange), { cause: noModel, conversationId: undefined }, `${name} and no model`);
  }
});

test("a body with field 2 and field 27 is a prompt, and the class does not read field 27 of it", () => {
  for (const action of [{ 1: { 2: "claude-c" } }, { 1: {} }, 7]) {
    const request = changedSample("prompt-after-model-change.request.message.json", (tree) => {
      tree["27"] = action as Record<string, unknown>;
    });
    assert.deepEqual(
      facts(request),
      {
        conversationId: conversation1,
        messageId: "00000000-0000-4000-8000-0000000a0010",
        answerId: "00000000-0000-4000-8000-0000000b0010",
        text: "Now say it in German.",
        files: [],
      },
      JSON.stringify(action),
    );
  }
});

/** The actions of field 9 and 15, and the action of field 22, which the class does not know, by the number of their field. */
const otherActions: readonly (readonly [string, unknown])[] = [
  ["9", { 1: { 17: "high" } }],
  ["15", ClaudeFixtures.tree("draft-settings.request.message.json")["15"]],
  // The class does not know the action of field 22.
  ["22", 1],
];

/** Calls `check` for each action, with a change that puts that action into the tree of a body, and the number of its field. */
function forEachAction(
  actions: readonly (readonly [string, unknown])[],
  check: (withAction: (tree: Record<string, Record<string, unknown>>) => void, number: string) => void,
): void {
  for (const [number, action] of actions) {
    check((tree) => {
      tree[number] = action as Record<string, unknown>;
    }, number);
  }
}

test("a body with field 27 and a field 3, 9 or 15, or a field that the class does not know, is a change of the model, also when the class cannot read its model", () => {
  forEachAction([["3", ClaudeFixtures.tree("stop.request.message.json")["3"]], ...otherActions], (withAction, number) => {
    assert.deepEqual(modelChange(changedSample(modelChangeSample, withAction)), { model: "claude-b", conversationId: conversation1 }, number);
    const noModelChange = changedSample(modelChangeSample, (tree) => {
      withAction(tree);
      tree["27"] = { 1: {} };
    });
    assert.deepEqual(causeAndConversation(noModelChange), { cause: noModel, conversationId: conversation1 }, number);
  });
});

// Ticket T17, row 2: the action of field 3 is a stop. 3.1 is the ID of the answer message that the employee stopped, and
// 1.2 is the conversation ID: it is the thread ID of the error line of a failed stop. A body with field 2 is a prompt.
// Else a body with field 27 is a change of the model. Else a body with field 3 is a stop, also next to a field 9 or 15,
// or next to a field that the class does not know: a stop that the class cannot read must give a cause.

/** The sample of the stop, with the answer message `stoppedAnswer` in 3.1 and the conversation ID `conversation2` in 1.2. */
const stopSample = "stop.request.message.json";
const stoppedAnswer = "00000000-0000-4000-8000-0000000b0004";
/** The cause of a stop with no ID of the answer message that the class can read. */
const noStopAnswer = "The stop has no ID of the answer message in field 3.1.";

/** The values of the stop that the class gives for this request and that have a value, as a plain object. */
function stop(request: RequestSent): object {
  const read = ClaudePromptRequest.read(request);
  assert.ok(read instanceof Stop, `The request is not a stop that the class can read: ${JSON.stringify(read)}`);
  return definedValues(read);
}

test("the stop of the fixtures gives the ID of the answer message in 3.1, the conversation ID in 1.2, and no other value", () => {
  assert.deepEqual(stop(sample(stopSample)), { answerId: stoppedAnswer, conversationId: conversation2 });
});

test("a stop with no ID of the answer message in 3.1, or with an empty one, gives the cause, with the conversation ID", () => {
  const cases: readonly (readonly [string, (tree: Record<string, Record<string, unknown>>) => void])[] = [
    ["no field 3.1", (tree) => (tree["3"] = { 2: 1 })],
    ["an empty ID", (tree) => (tree["3"] = { 1: "", 2: 1 })],
    ["an empty field 3", (tree) => (tree["3"] = {})],
  ];

  for (const [name, change] of cases) {
    assert.deepEqual(causeAndConversation(changedSample(stopSample, change)), { cause: noStopAnswer, conversationId: conversation2 }, name);
  }
});

test("a field of the wrong type, or with more than one value, on the path 3.1 gives the cause, with the conversation ID", () => {
  const cases: readonly (readonly [(tree: Record<string, Record<string, unknown>>) => void, string])[] = [
    [(tree) => (tree["3"] = 7 as unknown as Record<string, unknown>), "Field 3 is not a message."],
    [(tree) => (tree["3"] = { 1: 7, 2: 1 }), "Field 3.1 is not a text."],
    [(tree) => (tree["3"] = { 1: [stoppedAnswer, "00000000-0000-4000-8000-0000000b0005"], 2: 1 }), "Field 3.1 has more than one value."],
    [(tree) => (tree["3"] = [tree["3"], tree["3"]] as unknown as Record<string, unknown>), "Field 3 has more than one value."],
  ];

  for (const [change, expected] of cases) {
    assert.deepEqual(causeAndConversation(changedSample(stopSample, change)), { cause: expected, conversationId: conversation2 }, expected);
  }
});

test("a stop with no conversation ID, or an empty one, is a stop with no conversation ID, and a field 1.2 of the wrong type gives the cause", () => {
  for (const change of [(tree: Record<string, Record<string, unknown>>) => delete tree["1"]?.["2"], (tree: Record<string, Record<string, unknown>>) => (tree["1"] = { ...tree["1"], 2: "" })]) {
    assert.deepEqual(stop(changedSample(stopSample, change)), { answerId: stoppedAnswer });
  }
  assert.deepEqual(causeAndConversation(changedSample(stopSample, (tree) => (tree["1"] = { ...tree["1"], 2: 7 }))), { cause: "Field 1.2 is not a text.", conversationId: undefined });
});

test("a body with field 3 and a field 9 or 15, or a field that the class does not know, is a stop, also when the class cannot read its answer ID", () => {
  forEachAction(otherActions, (withAction, number) => {
    assert.deepEqual(stop(changedSample(stopSample, withAction)), { answerId: stoppedAnswer, conversationId: conversation2 }, number);
    const noAnswer = changedSample(stopSample, (tree) => {
      withAction(tree);
      tree["3"] = { 2: 1 };
    });
    assert.deepEqual(causeAndConversation(noAnswer), { cause: noStopAnswer, conversationId: conversation2 }, number);
  });
});

test("a body with field 2 and field 3 is a prompt, and a body with field 27 and field 3 is a change of the model", () => {
  const stopAction = ClaudeFixtures.tree(stopSample)["3"] as Record<string, unknown>;
  const prompt = changedSample("prompt-next.request.message.json", (tree) => {
    tree["3"] = stopAction;
  });
  const change = changedSample(modelChangeSample, (tree) => {
    tree["3"] = stopAction;
  });

  assert.ok(ClaudePromptRequest.read(prompt) instanceof ClaudePromptRequest);
  assert.ok(ClaudePromptRequest.read(change) instanceof ModelChange);
});
