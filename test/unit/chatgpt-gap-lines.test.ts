import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The gap lines of the reader (plan, rule 13): requests and answers that it cannot read, answers at addresses that it
// does not know, uploads that it cannot read, and redirects.

const { product, handoffTopic, reservationFlow, createFlow, reservedFileId } = ChatGptReaderHarness;
const { conversationPath, stopPath, accountPath } = ChatBackend;
const { data, delta } = ChatGptStreamEvents;
const threadId = "11111111-1111-4111-8111-111111111111";
const newChat = "conversation-new-chat.request.json";
const followUp = "conversation-follow-up.request.json";
/** The thread of conversation-new-chat.request.json when its request ends before the conversation ID comes. */
const newThread = "new:22222222-2222-4222-8222-222222222201";
/** The file ID in files-create.response.json. */
const createdFileId = "file_00000000000040008000000000000001";
const completeAnswer = ChatGptFixtures.events("conversation-complete.response.sse");
/** The events of conversation-handoff.response.sse: the delta encoding, the resume token, the hand-off and [DONE]. */
const handoffEvents = ChatGptFixtures.events("conversation-handoff.response.sse");
const handoffIndex = handoffEvents.findIndex((event) => event.includes('"stream_handoff"'));
const handoffFrames = ChatGptFixtures.frames("conversation-handoff.frames.json");
/** A heartbeat on the topic of the hand-off. It is not a stream item. */
const heartbeat = ChatGptReaderHarness.topicFrame(handoffTopic, { type: "heartbeat" });

const base = { formatVersion: 1, product: "chatgpt", user: "unknown" } as const;
/** The prompt line of conversation-follow-up.request.json, with no time and no seq. */
const followUpPrompt = { ...base, type: "prompt", threadId, messageId: "22222222-2222-4222-8222-222222222202", model: "gpt-6-2", text: "Lucidio capture test 2. Reply with exactly: OK2" };
/** The prompt line of conversation-new-chat.request.json, with no time, no seq and no thread ID. */
const newChatPrompt = { ...base, type: "prompt", messageId: "22222222-2222-4222-8222-222222222201", model: "gpt-6-2", text: "Lucidio capture test 1. Reply with exactly: OK" };
const conversationEndpoint = `POST ${product.origin}${conversationPath}`;
/** A path on the origin of the AI product that the reader does not know. */
const unknownPath = "/backend-api/g/conversation";
const unknownEndpoint = `POST ${product.origin}${unknownPath}`;

/** The message of each gap line. Each message is a fixed text. */
const messages = {
  noBody: "The request has no body.",
  notObject: "The body is not a JSON object.",
  noMessages: "The body has no messages.",
  noParts: "The body has no messages[0].content.parts.",
  noIds: "The body has no conversation_id and no messages[0].id.",
  unknown: "The response is an event stream, but the app does not read this address.",
  notEventStream: "The response is not an event stream.",
  encoding: "The answer stream uses a delta encoding other than v1.",
  noContent: "The answer stream has no answer message, no tool message and no subagent marker.",
  noTopic: "The stream_handoff has no subscribe_ws_topic option with a topic_id.",
  lateTopic: "No stream item and no done came on the WebSocket topic of the stream_handoff in 60 seconds.",
  redirect: "The request got a redirect.",
  noReservationId: "The response has no reservation_id.",
  noFileId: "The response has no file_id.",
  noUploadUrl: "The response has no upload_url that is an address.",
} as const;

/** What links a gap line to other lines. */
interface GapLinks {
  readonly threadId?: string;
  readonly fileId?: string;
}

/** A gap line about the request `endpoint`, with the links that it has. */
function gap(time: string | undefined, seq: number, reason: string, message: string, endpoint: string, links: GapLinks = {}): object {
  return { ...base, time, seq, type: "gap", reason, message, ...links, endpoint };
}

/** The time `ms` milliseconds after `time`. */
function after(time: string, ms: number): string {
  return new Date(Date.parse(time) + ms).toISOString();
}

/** The event that names the delta encoding of a stream. */
const encoding = (name: string) => `event: delta_encoding\ndata: ${JSON.stringify(name)}\n\n`;
/** The event that adds this message to a stream of the thread `threadId`. */
const add = (message: object) => delta({ p: "", o: "add", v: { message, conversation_id: threadId } });
/** A system message. It is not an answer message, not a tool message and not a subagent marker. */
const systemMessage = add({ author: { role: "system" }, recipient: "all", channel: null, status: "finished_successfully", content: { content_type: "text", parts: [""] } });
const streamComplete = data({ type: "message_stream_complete", conversation_id: threadId });
/** The event that adds an answer message with this text. */
const answerMessage = (text: string) =>
  add({ author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [text] } });
/** The event that appends this text to the text of the message that the stream added last. */
const appendText = (text: string) => delta({ p: "/message/content/parts/0", o: "append", v: text });
/** A frame with a stream item of the topic of the hand-off, with this item ID and these events of the answer stream. */
const streamItem = (id: string, events: string) => ChatGptReaderHarness.topicFrame(handoffTopic, { type: "stream-item", encoded_item: events, stream_item_id: id });
/** The frame with the done message of the topic of the hand-off. */
const topicDone = ChatGptReaderHarness.topicFrame(handoffTopic, { type: "done" });

/**
 * The body of a conversation request fixture with these fields changed,
 * these fields of messages[0] changed, and these messages after
 * messages[0]. A field with the value undefined is removed.
 */
function changedRequest(fixture: string, { fields = {}, message = {}, more = [] }: { fields?: object; message?: object; more?: readonly object[] }): string {
  const body = JSON.parse(ChatGptFixtures.text(fixture)) as { readonly messages: readonly object[] };
  return JSON.stringify({ ...body, messages: [{ ...body.messages[0], ...message }, ...more], ...fields });
}

/**
 * Sends a conversation request with this body, and the answer of
 * conversation-complete.response.sse, which has the thread `threadId`. The
 * request ends. Gives the harness and the time of the request.
 */
function sendBody(body: string | undefined): { readonly harness: ChatGptReaderHarness; readonly sent: string } {
  const harness = newHarness();
  const sent = harness.feed.request("r1", "POST", conversationPath, body);
  harness.feed.response("r1");
  harness.stream("r1", completeAnswer);
  harness.feed.finished("r1");
  return { harness, sent };
}

/** Sends the prompt of a request fixture, and a response with these events of an answer stream. The request does not end. Gives the time of each event. */
function answer(harness: ChatGptReaderHarness, events: readonly string[], fixture = followUp): string[] {
  harness.sendPrompt("r1", fixture);
  harness.feed.response("r1");
  return harness.stream("r1", events);
}

/**
 * Sends the prompt of conversation-new-chat.request.json and a conversation
 * stream with a hand-off, by default the events of
 * conversation-handoff.response.sse. Then the page aborts the request, as it
 * does after [DONE]. Gives the time of the hand-off.
 */
function handOff(harness: ChatGptReaderHarness, events: readonly string[] = handoffEvents): string {
  const times = answer(harness, events, newChat);
  harness.feed.failed("r1", "net::ERR_ABORTED");
  const handoff = times[handoffIndex];
  if (handoff === undefined) throw new Error("The stream has no hand-off.");
  return handoff;
}

/** The harnesses of the test that runs. */
const harnesses: ChatGptReaderHarness[] = [];

/** A new harness. After the test, its lines must have each seq from 1 to n. */
function newHarness(): ChatGptReaderHarness {
  const harness = new ChatGptReaderHarness();
  harnesses.push(harness);
  return harness;
}

// The reader must lose no seq: seq goes up by one for each event (docs/spec/log-structure.md). After each test, the
// harness sends one more prompt, which takes the next seq. Then the lines of each harness must have each seq from 1 to
// n. Thus the check also finds a seq that the reader took for a line that it did not write.
afterEach(() => {
  for (const harness of harnesses.splice(0)) {
    harness.sendPrompt("next", followUp);
    const seqs = harness.sink.records.map((record) => record.seq).toSorted((a, b) => a - b);
    assert.deepEqual(
      seqs,
      seqs.map((_, index) => index + 1),
      "Each seq from 1 to n has one line.",
    );
  }
});

/** The unreadable-response gap lines that the reader wrote. */
function unreadableResponses(harness: ChatGptReaderHarness): unknown[] {
  return harness.sink.records.filter((record) => record.type === "gap" && record.reason === "unreadable-response");
}

test("a conversation request that the reader cannot read gives an unreadable-request gap line at the time of the request, which names the first check that failed, and no line of its prompt or its answer", () => {
  const cases: readonly { readonly body: string | undefined; readonly message: string; readonly links?: GapLinks }[] = [
    { body: undefined, message: messages.noBody },
    { body: "not JSON", message: messages.notObject },
    { body: JSON.stringify([{ conversation_id: threadId }]), message: messages.notObject },
    { body: JSON.stringify(threadId), message: messages.notObject },
    { body: JSON.stringify({ action: "next" }), message: messages.noMessages },
    { body: changedRequest(followUp, { fields: { messages: undefined } }), message: messages.noMessages, links: { threadId } },
    { body: changedRequest(followUp, { fields: { messages: { 0: "Hello" } } }), message: messages.noMessages, links: { threadId } },
    { body: changedRequest(followUp, { fields: { messages: ["Hello"] } }), message: messages.noParts, links: { threadId } },
    { body: changedRequest(followUp, { message: { content: undefined } }), message: messages.noParts, links: { threadId } },
    { body: changedRequest(followUp, { message: { content: { content_type: "text", text: "Hello" } } }), message: messages.noParts, links: { threadId } },
    { body: changedRequest(followUp, { message: { content: { content_type: "text", parts: "Hello" } } }), message: messages.noParts, links: { threadId } },
    { body: changedRequest(newChat, { message: { id: undefined } }), message: messages.noIds },
    { body: changedRequest(followUp, { fields: { conversation_id: 7 }, message: { id: "" } }), message: messages.noIds },
    { body: JSON.stringify({ messages: [] }), message: messages.noIds },
  ];
  for (const [index, { body, message, links = {} }] of cases.entries()) {
    const { harness, sent } = sendBody(body);

    assert.deepEqual(harness.sink.records, [gap(sent, 1, "unreadable-request", message, conversationEndpoint, links)], `case ${index}`);
  }
});

test("another action, a second message and a first part that is not a text are not gaps", () => {
  const image = { content_type: "image_asset_pointer", asset_pointer: "file-service://file_00000000000040008000000000000003" };
  const second = { id: "22222222-2222-4222-8222-222222222299", author: { role: "user" }, content: { content_type: "text", parts: ["A second message"] } };
  const { text: _text, ...promptWithNoText } = followUpPrompt;
  const cases = [
    { body: changedRequest(followUp, { fields: { action: "variant" } }), prompt: followUpPrompt },
    { body: changedRequest(followUp, { more: [second] }), prompt: followUpPrompt },
    { body: changedRequest(followUp, { message: { content: { content_type: "multimodal_text", parts: [image, "Describe it"] } } }), prompt: promptWithNoText },
  ];
  for (const [index, { body, prompt }] of cases.entries()) {
    const { harness, sent } = sendBody(body);

    assert.deepEqual(harness.sink.types(), ["prompt", "response"], `case ${index}`);
    assert.deepEqual(harness.sink.records[0], { ...prompt, time: sent, seq: 1 }, `case ${index}`);
  }
});

test("a redirect of a conversation request that the reader cannot read gives only its gap line, and a failed connection gives its error line in the same thread", () => {
  const body = JSON.stringify({ conversation_id: threadId });
  const redirected = newHarness();
  const sent = redirected.feed.request("r1", "POST", conversationPath, body);

  redirected.feed.redirect("r1");

  assert.deepEqual(redirected.sink.records, [gap(sent, 1, "unreadable-request", messages.noMessages, conversationEndpoint, { threadId })]);
  const failing = newHarness();
  failing.feed.request("r1", "POST", conversationPath, body);
  const failed = failing.feed.failed("r1", "net::ERR_CONNECTION_RESET");
  assert.deepEqual(failing.sink.records.slice(1), [
    { ...base, time: failed, seq: 2, type: "error", threadId, category: "network", endpoint: conversationEndpoint, detail: "net::ERR_CONNECTION_RESET" },
  ]);
});

test("names each other POST to the origin of the AI product with no body, but not POST /backend-api/files/process_upload_stream, and reads the other requests as before", () => {
  const { reader } = newHarness();
  const at = (path: string) => `${product.origin}${path}`;
  const noBody = { requestBody: false, responseBody: false };

  for (const path of [unknownPath, "/backend-api/other", "/"]) assert.deepEqual(reader.reads("POST", at(path)), noBody, path);
  const notNamed = [
    ["POST", at("/backend-api/files/process_upload_stream")],
    ["GET", at(unknownPath)],
    ["PUT", at(unknownPath)],
    ["POST", `https://other.example${unknownPath}`],
    ["POST", `https://chatgpt.com.example${unknownPath}`],
    ["POST", `http://chatgpt.com${unknownPath}`],
  ] as const;
  for (const [method, url] of notNamed) assert.equal(reader.reads(method, url), undefined, `${method} ${url}`);
  assert.deepEqual(reader.reads("POST", at(conversationPath)), { requestBody: true, responseBody: true });
  assert.deepEqual(reader.reads("POST", at(stopPath)), { requestBody: true, responseBody: false });
  assert.deepEqual(reader.reads("GET", at(accountPath)), { requestBody: false, responseBody: true });
  assert.deepEqual(reader.reads("POST", at(reservationFlow.path)), { requestBody: false, responseBody: true });
  assert.deepEqual(reader.reads("POST", at(`${reservationFlow.path}/${reservedFileId}/claim_and_finish`)), { requestBody: true, responseBody: false });
  assert.deepEqual(reader.reads("POST", at(createFlow.path)), { requestBody: true, responseBody: true });
});

test("a POST to an unknown address whose response has a status from 200 to 299 and is an event stream gives an unknown-request gap line at the time of the response, with no thread ID", () => {
  const responses = [
    [200, "text/event-stream"],
    [299, "text/event-stream"],
    [200, "text/event-stream; charset=utf-8"],
  ] as const;
  for (const [status, contentType] of responses) {
    const harness = newHarness();
    // As from the tap: the request has no body, and the response gives no data.
    harness.feed.request("x1", "POST", unknownPath);

    const answered = harness.feed.response("x1", status, contentType);
    harness.feed.finished("x1");

    assert.deepEqual(harness.sink.records, [gap(answered, 1, "unknown-request", messages.unknown, unknownEndpoint)], `${status} ${contentType}`);
  }
});

test("a POST to an unknown address gives no line for another response, a redirect, an HTTP error, a failed connection or an abort", () => {
  const endings: readonly ((harness: ChatGptReaderHarness) => void)[] = [
    (harness) => harness.feed.response("x1", 200, "application/json"),
    (harness) => harness.feed.response("x1", 204, ""),
    (harness) => harness.feed.response("x1", 600),
    (harness) => harness.feed.redirect("x1", 307),
    (harness) => harness.feed.response("x1", 404),
    (harness) => harness.feed.response("x1", 503, "application/json"),
    (harness) => harness.feed.failed("x1", "net::ERR_CONNECTION_RESET"),
    (harness) => harness.feed.failed("x1", "net::ERR_ABORTED"),
  ];
  for (const [index, end] of endings.entries()) {
    const harness = newHarness();
    harness.feed.request("x1", "POST", unknownPath);

    end(harness);
    harness.feed.finished("x1");

    assert.deepEqual(harness.sink.records, [], `ending ${index}`);
  }
});

test("an answer whose response has a status from 200 to 299 but is not an event stream gives an unreadable-response gap line at the time of the response, and no response line", () => {
  const responses = [
    [200, "application/json"],
    [299, "text/html"],
    [200, ""],
  ] as const;
  for (const [status, contentType] of responses) {
    const harness = newHarness();
    const sent = harness.sendPrompt("r1", followUp);

    const answered = harness.feed.response("r1", status, contentType);
    harness.stream("r1", completeAnswer);
    harness.feed.finished("r1");

    assert.deepEqual(
      harness.sink.records,
      [{ ...followUpPrompt, time: sent, seq: 1 }, gap(answered, 2, "unreadable-response", messages.notEventStream, conversationEndpoint, { threadId })],
      `${status} ${contentType}`,
    );
  }
});

test("the gap line of a new conversation whose answer is not an event stream waits with the prompt line for the thread ID: new: and the message ID when the request ends", () => {
  const harness = newHarness();
  const sent = harness.sendPrompt("r1", newChat);
  const answered = harness.feed.response("r1", 200, "application/json");
  harness.feed.data("r1", JSON.stringify({ detail: "Not an answer stream" }));
  assert.deepEqual(harness.sink.records, []);

  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records, [
    { ...newChatPrompt, time: sent, seq: 1, threadId: newThread },
    gap(answered, 2, "unreadable-response", messages.notEventStream, conversationEndpoint, { threadId: newThread }),
  ]);
});

test("a stream with a delta encoding other than v1 gives an unreadable-response gap line at the time of that event, and the reader then reads only the conversation ID", () => {
  const harness = newHarness();
  const sent = harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");

  // conversation-complete.response.sse with the delta encoding v2. Its other events have the conversation ID, the answer and message_stream_complete.
  const [changed] = harness.stream("r1", [encoding("v2"), ...completeAnswer.slice(1)]);
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records, [
    { ...newChatPrompt, time: sent, seq: 1, threadId },
    gap(changed, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId }),
  ]);
});

test("a stream item with a delta encoding other than v1 after a hand-off gives the gap line at the time of its frame, and no other line of the answer", () => {
  const harness = newHarness();
  handOff(harness);
  const changed = streamItem("item-encoding-v2", encoding("v2"));

  const [received] = harness.receiveFrames([changed, ...handoffFrames]);

  assert.deepEqual(harness.sink.types(), ["prompt", "gap"]);
  assert.deepEqual(harness.sink.records[1], gap(received, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId }));
});

test("an answer that ends with no answer message, no tool message and no subagent marker gives an unreadable-response gap line at the time of the end", () => {
  const endings: readonly { readonly name: string; readonly end: (harness: ChatGptReaderHarness) => string | undefined }[] = [
    { name: "message_stream_complete", end: (harness) => answer(harness, [systemMessage, streamComplete])[1] },
    {
      name: "the end of the request",
      end: (harness) => {
        answer(harness, [systemMessage]);
        return harness.feed.finished("r1");
      },
    },
    {
      name: "done on the topic",
      end: (harness) => {
        handOff(harness);
        return harness.receiveFrames([streamItem("item-system", systemMessage), topicDone])[1];
      },
    },
    {
      name: "message_stream_complete on the topic",
      end: (harness) => {
        handOff(harness);
        return harness.receiveFrames([streamItem("item-system", systemMessage), streamItem("item-complete", streamComplete)])[1];
      },
    },
  ];
  for (const { name, end } of endings) {
    const harness = newHarness();

    const ended = end(harness);

    assert.deepEqual(harness.sink.types(), ["prompt", "gap"], name);
    assert.deepEqual(harness.sink.records[1], gap(ended, 2, "unreadable-response", messages.noContent, conversationEndpoint, { threadId }), name);
  }
});

test("a scratch pad is not an answer: an answer with only a note gives the thinking line and then the gap line", () => {
  const harness = newHarness();
  const note = add({ author: { role: "assistant" }, recipient: "all", channel: "commentary", status: "finished_successfully", content: { content_type: "text", parts: ["I'll check."] } });

  const [noted, completed] = answer(harness, [note, streamComplete]);

  assert.deepEqual(
    harness.sink.records.slice(1),
    [
      { ...base, time: noted, seq: 2, type: "thinking", threadId, kind: "note", text: "I'll check." },
      gap(completed, 3, "unreadable-response", messages.noContent, conversationEndpoint, { threadId }),
    ],
  );
});

test("an answer with only tool messages, an answer with only a subagent, and an answer message with no text are not gaps", () => {
  const call = { author: { role: "assistant" }, recipient: "web.run", status: "finished_successfully", content: { content_type: "text", parts: ["weather Paris"] } };
  const output = { author: { role: "tool", name: "web.run" }, recipient: "all", status: "finished_successfully", content: { content_type: "text", parts: ["Paris: cloudy"] } };
  const subagentThread = "44444444-4444-4444-8444-000000000201";

  const tools = newHarness();
  answer(tools, [add(call), add(output), streamComplete]);
  assert.deepEqual(tools.sink.types(), ["prompt", "tool-call", "tool-response"]);

  const subagent = newHarness();
  answer(subagent, [
    ChatGptSubagentMarkers.event("started", "/root/review", subagentThread, threadId),
    ChatGptSubagentMarkers.event("completed", "/root/review", subagentThread, threadId),
    streamComplete,
  ]);
  assert.deepEqual(unreadableResponses(subagent), []);
  assert.deepEqual(subagent.sink.types(), ["prompt", "tool-call", "gap", "tool-response"]);

  // As the owner decided on 5 December 2026: a complete response line with an empty text, at the time of the end.
  const empty = newHarness();
  const [, completed] = answer(empty, [answerMessage(""), streamComplete]);
  assert.deepEqual(empty.sink.records.slice(1), [{ ...base, time: completed, seq: 2, type: "response", threadId, text: "", complete: true }]);
});

test("an event that the reader cannot read in a stream that it can read is not a gap", () => {
  const unreadable = [
    "data: not JSON\n\n",
    "data: [1, 2]\n\n",
    "data: 7\n\n",
    data({ type: "a_new_event" }),
    delta({ p: "/message/unknown", o: "a_new_op", v: 1 }),
    // Only the event delta_encoding names the delta encoding. These events, for example a keep-alive, do not.
    'event: ping\ndata: "ping"\n\n',
    'data: "v2"\n\n',
  ];
  const harness = newHarness();
  const [first = "", ...others] = completeAnswer;

  answer(harness, [first, ...unreadable, ...others]);
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  const response = harness.sink.records[1];
  assert.deepEqual(response?.type === "response" && [response.text, response.complete], ["OK2", true]);
});

test("a stop, an abort, a reload, a failed connection and an HTTP error of an answer with no answer message are not gaps", () => {
  const ends: readonly { readonly name: string; readonly end: (harness: ChatGptReaderHarness) => void; readonly types: readonly string[] }[] = [
    {
      name: "a stop in the conversation stream",
      end: (harness) => {
        answer(harness, [systemMessage]);
        harness.sendStop("s1", threadId);
        harness.stream("r1", [streamComplete]);
        harness.feed.finished("r1");
      },
      types: ["prompt", "error"],
    },
    {
      name: "a stop after a hand-off",
      end: (harness) => {
        handOff(harness);
        harness.sendStop("s1", threadId);
        harness.receiveFrames([topicDone]);
      },
      types: ["prompt", "error"],
    },
    {
      name: "a stop after a hand-off, and then nothing on the topic in 60 seconds",
      end: (harness) => {
        const handedOff = handOff(harness);
        // After a stop, the page unsubscribes from the topic (test/fixtures/chatgpt/README.md).
        harness.sendStop("s1", threadId);
        harness.feed.waitUntil(after(handedOff, 60_001));
        harness.receiveFrames([heartbeat]);
      },
      types: ["prompt", "error"],
    },
    { name: "an abort, as at a reload", end: (harness) => failAnswer(harness, "net::ERR_ABORTED"), types: ["prompt"] },
    { name: "a failed connection", end: (harness) => failAnswer(harness, "net::ERR_CONNECTION_RESET"), types: ["prompt", "error"] },
    {
      name: "an HTTP error",
      end: (harness) => {
        harness.sendPrompt("r1", followUp);
        harness.feed.response("r1", 500, "application/json");
      },
      types: ["prompt", "error"],
    },
  ];
  for (const { name, end, types } of ends) {
    const harness = newHarness();

    end(harness);

    assert.deepEqual(harness.sink.types(), types, name);
  }
});

/** Sends an answer with only a system message, and then the request fails with this error text of the browser. */
function failAnswer(harness: ChatGptReaderHarness, errorText: string): void {
  answer(harness, [systemMessage]);
  harness.feed.failed("r1", errorText);
}

test("a stream item of the topic with another event whose data is a JSON text, for example a keep-alive, is not a gap: the reader still reads the answer", () => {
  const harness = newHarness();
  handOff(harness);
  const [subscribeReply = "", ...others] = handoffFrames;
  const items = [streamItem("item-ping", 'event: ping\ndata: "ping"\n\n'), streamItem("item-text", 'data: "v2"\n\n')];

  harness.receiveFrames([subscribeReply, ...items, ...others]);

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
  const response = harness.sink.records[2];
  assert.deepEqual(response?.type === "response" && [response.text, response.complete], ["OK", true]);
});

test("a stream_handoff with no subscribe_ws_topic option, or with no topic_id in it, gives an unreadable-response gap line at the time of the hand-off", () => {
  const handoffs = [
    { type: "stream_handoff", conversation_id: threadId, options: [{ type: "resume_sse_endpoint", topic_id: handoffTopic }] },
    { type: "stream_handoff", conversation_id: threadId, options: [{ type: "subscribe_ws_topic" }, { type: "resume_sse_endpoint", topic_id: handoffTopic }] },
    { type: "stream_handoff", conversation_id: threadId },
  ];
  for (const handoff of handoffs) {
    const harness = newHarness();
    const handedOff = handOff(harness, handoffEvents.with(handoffIndex, data(handoff)));

    // The page can get the answer on the topic, but the reader does not know the topic.
    harness.receiveFrames(handoffFrames);

    assert.deepEqual(harness.sink.types(), ["prompt", "gap"], JSON.stringify(handoff));
    assert.deepEqual(harness.sink.records[1], gap(handedOff, 2, "unreadable-response", messages.noTopic, conversationEndpoint, { threadId }));
  }
});

test("with no stream item and no done on the topic of a hand-off in 60 seconds, the first event after that gives an unreadable-response gap line with the time of the hand-off and the next seq, and the reader still reads the topic when it comes", () => {
  const harness = newHarness();
  const handedOff = handOff(harness);
  // A heartbeat is not a stream item, and an event at the limit is not after it. A next prompt takes seq 2.
  harness.feed.waitUntil(after(handedOff, 30_000));
  harness.receiveFrames([heartbeat]);
  harness.sendPrompt("r2", followUp);
  harness.feed.waitUntil(after(handedOff, 60_000));
  harness.feed.request("x1", "POST", unknownPath);
  assert.deepEqual(harness.sink.types(), ["prompt", "prompt"]);

  harness.feed.waitUntil(after(handedOff, 60_001));
  harness.feed.response("x1", 204, "");

  assert.deepEqual(harness.sink.records.slice(2), [gap(handedOff, 3, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId })]);
  // As the log structure says: if the answer comes later, the log also has its response line.
  harness.receiveFrames(handoffFrames);
  assert.deepEqual(harness.sink.types(), ["prompt", "prompt", "gap", "thinking", "response"]);
  const response = harness.sink.records[4];
  assert.deepEqual(response?.type === "response" && [response.seq, response.text, response.complete], [5, "OK", true]);
});

test("a stream item in 60 seconds after the hand-off gives no gap line, also when the rest of the topic comes later", () => {
  const harness = newHarness();
  const handedOff = handOff(harness);
  const [subscribeReply = "", ...others] = handoffFrames;
  harness.feed.waitUntil(after(handedOff, 59_990));
  harness.receiveFrames([subscribeReply]);

  harness.feed.waitUntil(after(handedOff, 600_000));
  harness.receiveFrames(others);

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
});

test("done on the topic in 60 seconds with no answer gives only the gap line of an answer with no content, at the time of the done", () => {
  const harness = newHarness();
  const handedOff = handOff(harness);
  harness.feed.waitUntil(after(handedOff, 10_000));

  const [done] = harness.receiveFrames([topicDone]);
  harness.feed.waitUntil(after(handedOff, 120_000));
  harness.receiveFrames([heartbeat]);

  assert.deepEqual(unreadableResponses(harness), [gap(done, 2, "unreadable-response", messages.noContent, conversationEndpoint, { threadId })]);
});

test("the gap line of a late topic waits for the thread ID, and takes its seq when the reader writes it", () => {
  const harness = newHarness();
  // A new conversation whose hand-off has no conversation ID. The request does not end.
  const handoff = data({ type: "stream_handoff", options: [{ type: "subscribe_ws_topic", topic_id: handoffTopic }] });
  const [, handedOff = ""] = answer(harness, [encoding("v1"), handoff], newChat);
  harness.feed.waitUntil(after(handedOff, 60_010));
  harness.receiveFrames([heartbeat]);
  harness.sendPrompt("r2", followUp);
  assert.deepEqual(harness.sink.types(), ["prompt"]);

  harness.feed.failed("r1", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.types(), ["prompt", "prompt", "gap"]);
  assert.deepEqual(harness.sink.records[2], gap(handedOff, 3, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId: newThread }));
});

test("when the stream becomes unreadable after the text of the answer took its seq, the gap line takes that seq, with the time of the event that made the stream unreadable", () => {
  // In the conversation stream: a delta encoding other than v1, or a first hand-off with no topic, after the first text.
  const handoffWithNoTopic = data({ type: "stream_handoff", conversation_id: threadId });
  for (const [problem, message] of [
    [encoding("v2"), messages.encoding],
    [handoffWithNoTopic, messages.noTopic],
  ] as const) {
    const harness = newHarness();
    const [, , unreadable] = answer(harness, [encoding("v1"), answerMessage("O"), problem, appendText("K"), streamComplete]);
    harness.feed.finished("r1");

    assert.deepEqual(harness.sink.records.slice(1), [gap(unreadable, 2, "unreadable-response", message, conversationEndpoint, { threadId })], message);
  }

  // After a hand-off: a stream item with a delta encoding other than v1, after the item with the first text.
  const harness = newHarness();
  handOff(harness);
  const [, unreadable] = harness.receiveFrames([streamItem("item-text", answerMessage("O")), streamItem("item-encoding-v2", encoding("v2") + appendText("K")), topicDone]);

  assert.deepEqual(harness.sink.records.slice(1), [gap(unreadable, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId })]);
});

test("after an answer message with no text, a delta encoding other than v1 gives the gap line a new seq, and the end of the answer takes no seq for a response line", () => {
  const harness = newHarness();
  const [, , unreadable] = answer(harness, [encoding("v1"), answerMessage(""), encoding("v2"), streamComplete]);
  harness.feed.finished("r1");

  const next = harness.sendPrompt("r2", followUp);

  assert.deepEqual(harness.sink.records.slice(1), [gap(unreadable, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId }), { ...followUpPrompt, time: next, seq: 3 }]);
});

test("a late topic that comes in a form that the reader cannot read keeps the gap line of the late topic as the only gap line, and the response line keeps its seq, with the text so far, not complete", () => {
  const harness = newHarness();
  // The text of the answer starts before the hand-off.
  const handoff = data({ type: "stream_handoff", conversation_id: threadId, options: [{ type: "subscribe_ws_topic", topic_id: handoffTopic }] });
  const [, firstText, handedOff = ""] = answer(harness, [encoding("v1"), answerMessage("O"), handoff]);
  harness.feed.failed("r1", "net::ERR_ABORTED");
  harness.feed.waitUntil(after(handedOff, 60_001));

  harness.receiveFrames([streamItem("item-encoding-v2", encoding("v2") + appendText("K")), topicDone]);

  assert.deepEqual(harness.sink.records.slice(1), [
    gap(handedOff, 3, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId }),
    { ...base, time: firstText, seq: 2, type: "response", threadId, text: "O", complete: false },
  ]);
});

test("an event that makes the stream unreadable after the end of the answer changes nothing: the answer keeps its response line and its seq", () => {
  const harness = newHarness();
  // A new conversation whose stream has no conversation ID: its lines wait for the end of the request.
  const answerWithNoConversation = delta({
    p: "",
    o: "add",
    v: { message: { author: { role: "assistant" }, recipient: "all", channel: "final", status: "finished_successfully", content: { content_type: "text", parts: ["OK"] } } },
  });
  const [, firstText] = answer(harness, [encoding("v1"), answerWithNoConversation, data({ type: "message_stream_complete" }), encoding("v2")], newChat);

  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  assert.deepEqual(harness.sink.records[1], { ...base, time: firstText, seq: 2, type: "response", threadId: newThread, text: "OK", complete: true });
});

test("a redirect of the conversation request ends it with no error line: the reader writes the prompt line that it holds, and an unreadable-response gap line at the time of the redirect", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    const harness = newHarness();
    const sent = harness.sendPrompt("r1", newChat);

    const redirected = harness.feed.redirect("r1", status);

    assert.deepEqual(
      harness.sink.records,
      [{ ...newChatPrompt, time: sent, seq: 1, threadId: newThread }, gap(redirected, 2, "unreadable-response", messages.redirect, conversationEndpoint, { threadId: newThread })],
      `HTTP ${status}`,
    );
  }

  const harness = newHarness();
  const sent = harness.sendPrompt("r1", followUp);
  const redirected = harness.feed.redirect("r1");
  assert.deepEqual(harness.sink.records, [{ ...followUpPrompt, time: sent, seq: 1 }, gap(redirected, 2, "unreadable-response", messages.redirect, conversationEndpoint, { threadId })]);
});

test("after a redirect, the request to the new address is a new request with the same request ID", () => {
  const harness = newHarness();
  harness.sendPrompt("r1", followUp);
  harness.feed.redirect("r1", 307);

  // The new address is a POST that the reader does not know. The tap gives the request only because the reader names it.
  harness.feed.request("r1", "POST", unknownPath);
  const answered = harness.feed.response("r1");
  harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(harness.sink.types(), ["prompt", "gap", "gap"]);
  assert.deepEqual(harness.sink.records[2], gap(answered, 3, "unknown-request", messages.unknown, unknownEndpoint));
});

test("a redirect of another request that the reader reads gives no line", () => {
  const starts: readonly ((harness: ChatGptReaderHarness) => void)[] = [
    (harness) => harness.feed.request("x1", "POST", stopPath, ChatGptFixtures.text("stop-conversation.request.json")),
    (harness) => harness.feed.request("x1", "GET", accountPath),
    (harness) => harness.feed.request("x1", "POST", reservationFlow.path),
    (harness) => harness.feed.request("x1", "POST", createFlow.path, ChatGptFixtures.text("files-create.request.json")),
    (harness) => harness.startClaim("x1"),
    (harness) => harness.feed.request("x1", "POST", unknownPath),
    (harness) => {
      harness.sendUploadRequest("u1", createFlow);
      harness.feed.finished("u1");
      harness.startPut("x1", createFlow);
    },
  ];
  for (const [index, start] of starts.entries()) {
    const harness = newHarness();
    start(harness);
    const lines = harness.sink.records.length;

    harness.feed.redirect("x1");

    assert.deepEqual(harness.sink.records.slice(lines), [], `request ${index}`);
  }
});

test("a reservation or create response with a status from 200 to 299 and no file ID or no upload address gives an unreadable-response gap line at its end, with the file ID if it has one, and no file-upload line", () => {
  const reservation = (fields: object) => ChatGptFixtures.changed(reservationFlow.response, fields);
  const created = (fields: object) => ChatGptFixtures.changed(createFlow.response, fields);
  const cases = [
    { flow: reservationFlow, body: reservation({ reservation_id: undefined }), message: messages.noReservationId },
    { flow: reservationFlow, body: reservation({ reservation_id: "" }), message: messages.noReservationId },
    { flow: reservationFlow, body: "not JSON", message: messages.noReservationId },
    { flow: reservationFlow, body: reservation({ upload_url: undefined }), message: messages.noUploadUrl, links: { fileId: reservedFileId } },
    { flow: reservationFlow, body: reservation({ upload_url: "not an address" }), message: messages.noUploadUrl, links: { fileId: reservedFileId } },
    { flow: createFlow, body: created({ file_id: 7 }), message: messages.noFileId },
    { flow: createFlow, body: created({ upload_url: [ChatGptReaderHarness.uploadUrl(createFlow)] }), message: messages.noUploadUrl, links: { fileId: createdFileId } },
  ];
  for (const [index, { flow, body, message, links = {} }] of cases.entries()) {
    const harness = newHarness();
    const ended = harness.sendUploadResponse("u1", flow, body);

    // The page can still send its PUT, but the reader does not know the upload address.
    harness.sendPut("p1", flow);
    harness.sendClaim("c1");

    assert.deepEqual(harness.sink.records, [gap(ended, 1, "unreadable-response", message, `POST ${product.origin}${flow.path}`, links)], `case ${index}`);
  }
});

test("an upload response with a status that is not from 200 to 299, a failed connection or an abort gives no gap line", () => {
  for (const status of [600, 500]) {
    const harness = newHarness();

    harness.sendUploadResponse("u1", reservationFlow, "{}", status);

    assert.deepEqual(unreadableResponses(harness), [], `HTTP ${status}`);
  }
  for (const errorText of ["net::ERR_CONNECTION_RESET", "net::ERR_ABORTED"]) {
    const harness = newHarness();
    harness.feed.request("u1", "POST", reservationFlow.path);
    harness.feed.response("u1", 200, "application/json");

    harness.feed.failed("u1", errorText);

    assert.deepEqual(unreadableResponses(harness), [], errorText);
  }
});

test("the message of a gap line is a fixed text: it never contains the prompt or another value from the traffic", () => {
  const prompt = "Hello, the plan for 2027 is in minutes.txt";
  const promptIn = (fixture: string) => changedRequest(fixture, { message: { content: { content_type: "text", parts: [prompt] } } });
  const harness = newHarness();
  // A request that the reader cannot read, an answer that is not an event stream, a redirect, and an answer at an unknown address.
  harness.feed.request("r1", "POST", conversationPath, changedRequest(followUp, { message: { content: { content_type: "text", text: prompt } } }));
  harness.feed.request("r2", "POST", conversationPath, promptIn(followUp));
  harness.feed.response("r2", 200, "text/html");
  harness.feed.request("r3", "POST", conversationPath, promptIn(newChat));
  harness.feed.redirect("r3");
  harness.feed.request("r4", "POST", unknownPath);
  harness.feed.response("r4");
  // An answer stream in another delta encoding, and an answer with no content.
  harness.feed.request("r5", "POST", conversationPath, promptIn(followUp));
  harness.feed.response("r5");
  harness.stream("r5", [encoding("v2")]);
  harness.feed.request("r6", "POST", conversationPath, promptIn(followUp));
  harness.feed.response("r6");
  harness.stream("r6", [systemMessage, streamComplete]);
  // A claim with no file size, and a create response with no upload address.
  harness.sendClaim("c1", { changes: { file_size: undefined } });
  harness.sendUploadResponse("u1", createFlow, ChatGptFixtures.changed(createFlow.response, { upload_url: undefined }));

  const gaps = harness.sink.records.flatMap((record) => (record.type === "gap" ? [record.message] : []));
  assert.equal(gaps.length, 8);
  const values = [prompt, "2027", threadId, "22222222-2222-4222-8222-22222222220", reservedFileId, createdFileId, "minutes.txt", "expenses.csv", unknownPath, "oaiusercontent.com", product.hostname];
  for (const message of gaps) {
    for (const value of values) assert.ok(!message.includes(value), `"${message}" contains "${value}"`);
  }
});
