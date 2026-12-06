import assert from "node:assert/strict";
import { ChatGptFixtures } from "./chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "./chatgpt/chatgpt-stream-events.ts";
import { ChatGptReaderHarness } from "./chatgpt-reader-harness.ts";
import { ChatBackend } from "./test-site/chat-backend.ts";

// The shared fixtures of the tests of the gap lines of the reader (plan, rule 13), in test/unit/chatgpt-gap-lines-*.test.ts.
// Each of these test files calls checkSeqs after each test.

const { product, handoffTopic } = ChatGptReaderHarness;
const { conversationPath } = ChatBackend;
const { data, delta } = ChatGptStreamEvents;
export const threadId = "11111111-1111-4111-8111-111111111111";
export const newChat = "conversation-new-chat.request.json";
export const followUp = "conversation-follow-up.request.json";
/** The thread of conversation-new-chat.request.json when its request ends before the conversation ID comes. */
export const newThread = "new:22222222-2222-4222-8222-222222222201";
/** The file ID in files-create.response.json. */
export const createdFileId = "file_00000000000040008000000000000001";
export const completeAnswer = ChatGptFixtures.events("conversation-complete.response.sse");
/** The events of conversation-handoff.response.sse: the delta encoding, the resume token, the hand-off and [DONE]. */
export const handoffEvents = ChatGptFixtures.events("conversation-handoff.response.sse");
export const handoffIndex = handoffEvents.findIndex((event) => event.includes('"stream_handoff"'));
export const handoffFrames = ChatGptFixtures.frames("conversation-handoff.frames.json");
/** A heartbeat on the topic of the hand-off. It is not a stream item. */
export const heartbeat = ChatGptReaderHarness.topicFrame(handoffTopic, { type: "heartbeat" });

export const base = { formatVersion: 1, product: "chatgpt", user: "unknown" } as const;
/** The prompt line of conversation-follow-up.request.json, with no time and no seq. */
export const followUpPrompt = { ...base, type: "prompt", threadId, messageId: "22222222-2222-4222-8222-222222222202", model: "gpt-6-2", text: "Lucidio capture test 2. Reply with exactly: OK2" };
/** The prompt line of conversation-new-chat.request.json, with no time, no seq and no thread ID. */
export const newChatPrompt = { ...base, type: "prompt", messageId: "22222222-2222-4222-8222-222222222201", model: "gpt-6-2", text: "Lucidio capture test 1. Reply with exactly: OK" };
export const conversationEndpoint = `POST ${product.origin}${conversationPath}`;
/** A path on the origin of the AI product that the reader does not know. */
export const unknownPath = "/backend-api/g/conversation";
export const unknownEndpoint = `POST ${product.origin}${unknownPath}`;

/** The message of each gap line. Each message is a fixed text. */
export const messages = {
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
export interface GapLinks {
  readonly threadId?: string;
  readonly fileId?: string;
}

/** A gap line about the request `endpoint`, with the links that it has. */
export function gap(time: string | undefined, seq: number, reason: string, message: string, endpoint: string, links: GapLinks = {}): object {
  return { ...base, time, seq, type: "gap", reason, message, ...links, endpoint };
}

/** The time `ms` milliseconds after `time`. */
export function after(time: string, ms: number): string {
  return new Date(Date.parse(time) + ms).toISOString();
}

/** The event that names the delta encoding of a stream. */
export const encoding = (name: string) => `event: delta_encoding\ndata: ${JSON.stringify(name)}\n\n`;
/** The event that adds this message to a stream of the thread `threadId`. */
export const add = (message: object) => delta({ p: "", o: "add", v: { message, conversation_id: threadId } });
/** A system message. It is not an answer message, not a tool message and not a subagent marker. */
export const systemMessage = add({ author: { role: "system" }, recipient: "all", channel: null, status: "finished_successfully", content: { content_type: "text", parts: [""] } });
export const streamComplete = data({ type: "message_stream_complete", conversation_id: threadId });
/** The event that adds an answer message with this text. */
export const answerMessage = (text: string) =>
  add({ author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [text] } });
/** The event that appends this text to the text of the message that the stream added last. */
export const appendText = (text: string) => delta({ p: "/message/content/parts/0", o: "append", v: text });
/** A frame with a stream item of the topic of the hand-off, with this item ID and these events of the answer stream. */
export const streamItem = (id: string, events: string) => ChatGptReaderHarness.topicFrame(handoffTopic, { type: "stream-item", encoded_item: events, stream_item_id: id });
/** The frame with the done message of the topic of the hand-off. */
export const topicDone = ChatGptReaderHarness.topicFrame(handoffTopic, { type: "done" });

/**
 * The body of a conversation request fixture with these fields changed,
 * these fields of messages[0] changed, and these messages after
 * messages[0]. A field with the value undefined is removed.
 */
export function changedRequest(fixture: string, { fields = {}, message = {}, more = [] }: { fields?: object; message?: object; more?: readonly object[] }): string {
  const body = JSON.parse(ChatGptFixtures.text(fixture)) as { readonly messages: readonly object[] };
  return JSON.stringify({ ...body, messages: [{ ...body.messages[0], ...message }, ...more], ...fields });
}

/**
 * Sends a conversation request with this body, and the answer of
 * conversation-complete.response.sse, which has the thread `threadId`. The
 * request ends. Gives the harness and the time of the request.
 */
export function sendBody(body: string | undefined): { readonly harness: ChatGptReaderHarness; readonly sent: string } {
  const harness = newHarness();
  const sent = harness.feed.request("r1", "POST", conversationPath, body);
  harness.feed.response("r1");
  harness.stream("r1", completeAnswer);
  harness.feed.finished("r1");
  return { harness, sent };
}

/** Sends the prompt of a request fixture, and a response with these events of an answer stream. The request does not end. Gives the time of each event. */
export function answer(harness: ChatGptReaderHarness, events: readonly string[], fixture = followUp): string[] {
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
export function handOff(harness: ChatGptReaderHarness, events: readonly string[] = handoffEvents): string {
  const times = answer(harness, events, newChat);
  harness.feed.failed("r1", "net::ERR_ABORTED");
  const handoff = times[handoffIndex];
  if (handoff === undefined) throw new Error("The stream has no hand-off.");
  return handoff;
}

/** The harnesses of the test that runs. */
const harnesses: ChatGptReaderHarness[] = [];

/** A new harness. After the test, checkSeqs checks its lines. */
export function newHarness(): ChatGptReaderHarness {
  const harness = new ChatGptReaderHarness();
  harnesses.push(harness);
  return harness;
}

/**
 * Checks that the reader lost no seq: seq goes up by one for each event
 * (docs/spec/log-structure.md). Call it after each test. Each harness of the
 * test sends one more prompt, which takes the next seq. Then the lines of each
 * harness must have each seq from 1 to n. Thus the check also finds a seq that
 * the reader took for a line that it did not write.
 */
export function checkSeqs(): void {
  for (const harness of harnesses.splice(0)) {
    harness.sendPrompt("next", followUp);
    const seqs = harness.sink.records.map((record) => record.seq).toSorted((a, b) => a - b);
    assert.deepEqual(
      seqs,
      seqs.map((_, index) => index + 1),
      "Each seq from 1 to n has one line.",
    );
  }
}

/** The unreadable-response gap lines that the reader wrote. */
export function unreadableResponses(harness: ChatGptReaderHarness): unknown[] {
  return harness.sink.records.filter((record) => record.type === "gap" && record.reason === "unreadable-response");
}
