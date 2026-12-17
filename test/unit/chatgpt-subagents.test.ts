import assert from "node:assert/strict";
import { test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { LineWriter } from "../../src/lucidio-app/capture/line-writer.ts";
import { SubagentLines, SubagentMarker, SubagentResponses } from "../../src/lucidio-app/capture/chatgpt/chatgpt-subagents.ts";
import { JsonObject } from "../../src/lucidio-app/capture/json-object.ts";
import type { ProductResponse } from "../../src/lucidio-app/capture/product-request.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers, type SubagentMarkerKind } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { FakeProductRequests } from "../fixtures/fake-product-requests.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";

const threadId = "11111111-1111-4111-8111-111111111111";
const followUp = "conversation-follow-up.request.json";
/** One subagent starts and ends, and then the answer comes, in the thread `threadId`. */
const subagentAnswer = "conversation-subagent.response.sse";
const subagentEvents = ChatGptFixtures.events(subagentAnswer);
/** The fields of the subagent of conversation-subagent.response.sse on its tool lines. */
const storyReview = { subagent: "/root/story_review", subagentThreadId: "66666666-6666-4666-8666-666666666601" };

const subagentThread = storyReview.subagentThreadId;
/** The body of the response of the app's request for the final response of a subagent. */
const turnsBody = ChatGptFixtures.text("subagent-thread-turns.response.json");
/** The final response in `turnsBody`. */
const finalResponse = (JSON.parse(turnsBody) as { readonly data: readonly [{ readonly items: readonly [{ readonly text: string }] }] }).data[0].items[0].text;
/** The endpoint of the app's request for the final response of a subagent: the method, the origin and the path, with no query. */
const turnsEndpoint = "GET https://chatgpt.com/backend-api/flora/subagent/thread/turns";
/** The address of the app's request for the final response of the subagent with this thread, in the thread `threadId`. */
const turnsAddress = (subagentThreadId: string, conversationId = threadId) =>
  `https://chatgpt.com/backend-api/flora/subagent/thread/turns?conversationId=${conversationId}&threadId=${subagentThreadId}&limit=1`;

/** The fields of each line that the reader writes in these tests. */
const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "unknown" } as const;
const noTask = "ChatGPT does not give the task and the steps of a subagent to the browser.";
/** When the app's own requests end in these tests: after all events of the feed. */
const requestEnded = "2026-12-01T14:06:00.000Z";
/** The result of the app's request when the AI product answers with this status and body. */
const answered = (body: string, status = 200): ProductResponse => ({ kind: "response", time: requestEnded, status, body });

/** The index of the first event of the stream that has this text. */
const eventWith = (events: readonly string[], text: string) => events.findIndex((event) => event.includes(text));
/** The indexes of the start marker and the end marker in conversation-subagent.response.sse. */
const [startEvent, endEvent] = [eventWith(subagentEvents, "ThreadItem.started"), eventWith(subagentEvents, "ThreadItem.completed")];
/** The events of conversation-subagent.response.sse with these events in the place of its two markers. */
const withMarkers = (...markers: readonly string[]) => [...subagentEvents.slice(0, startEvent), ...markers, ...subagentEvents.slice(endEvent + 1)];
const { event: markerEvent, message: markerMessage } = ChatGptSubagentMarkers;
/** The event that adds this message to the stream of the thread `threadId`, as the events of the markers do. */
const added = (message: object) => ChatGptStreamEvents.delta({ v: { message, conversation_id: threadId } });
/** The message of the gap line of a marker that the app cannot read. */
const unreadableMarker = "A message of the answer marks the start or the end of a subagent, but its metadata.codex_sub_agent_activity has no agentPath, no agentThreadId or another kind.";

/** Sends the prompt of conversation-follow-up.request.json, and an answer stream with these events. Gives the time of each event. */
function sendAnswer(harness: ChatGptReaderHarness, requestId: string, events: readonly string[]): string[] {
  harness.sendPrompt(requestId, followUp);
  harness.feed.response(requestId);
  return harness.stream(requestId, events);
}

/** The type, the seq and the thread ID of each line, in the order of the log: by time, and then by seq. */
function inLogOrder(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.inLogOrder().map((record) => [record.type, record.seq, "threadId" in record ? record.threadId : undefined]);
}

test("the start of a subagent gives a tool-call line and then a not-available gap line in its thread, and its end gives a tool-response line, at the times of the markers", () => {
  const harness = new ChatGptReaderHarness();

  const times = harness.sendAnswer("r1", followUp, subagentAnswer);

  const [started, completed] = [times[eventWith(subagentEvents, "ThreadItem.started")], times[eventWith(subagentEvents, "ThreadItem.completed")]];
  const tool = { ...base, threadId, tool: "subagent", ...storyReview };
  assert.deepEqual(harness.sink.types(), ["prompt", "tool-call", "gap", "tool-response", "response"]);
  assert.deepEqual(harness.sink.records.slice(1, 4), [
    { ...tool, time: started, seq: 2, type: "tool-call" },
    { ...base, time: started, seq: 3, type: "gap", reason: "not-available", message: noTask, threadId: storyReview.subagentThreadId, parentThreadId: threadId },
    { ...tool, time: completed, seq: 4, type: "tool-response" },
  ]);
});

test("when the answer ends, the app requests the final response of the subagent once, and writes it in the thread of the subagent, at the time of the end of the subagent", async () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const end = eventWith(subagentEvents, "message_stream_complete");
  const times = harness.stream("r1", subagentEvents.slice(0, end));
  assert.deepEqual(harness.requests.addresses, [], "The app sent the request before the end of the answer");

  harness.stream("r1", subagentEvents.slice(end));
  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(harness.requests.addresses, [turnsAddress(subagentThread)]);
  const completed = times[eventWith(subagentEvents, "ThreadItem.completed")];
  assert.deepEqual(harness.sink.records.at(-1), { ...base, time: completed, seq: 6, type: "response", threadId: subagentThread, parentThreadId: threadId, text: finalResponse, complete: true });
  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, threadId],
    ["tool-call", 2, threadId],
    ["gap", 3, subagentThread],
    ["tool-response", 4, threadId],
    ["response", 6, subagentThread],
    ["response", 5, threadId],
  ]);
});

test("the line of the result takes its seq when the result comes, after the lines of a later prompt, and keeps the time of the end of the subagent", async () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAnswer("r1", followUp, subagentAnswer);
  harness.sendAnswer("r2", followUp, "conversation-complete.response.sse");

  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, threadId],
    ["tool-call", 2, threadId],
    ["gap", 3, subagentThread],
    ["tool-response", 4, threadId],
    ["response", 8, subagentThread],
    ["response", 5, threadId],
    ["prompt", 6, threadId],
    ["response", 7, threadId],
  ]);
});

/**
 * Sends the prompt of conversation-follow-up.request.json and the answer of
 * conversation-subagent.response.sse. Then ends the app's request for the
 * final response of the subagent with `result`. Gives the lines that the
 * result wrote, and the time of the end marker of the subagent.
 */
async function endRequest(result: ProductResponse): Promise<{ readonly lines: CaptureRecord[]; readonly ended: string | undefined }> {
  const harness = new ChatGptReaderHarness();
  const times = harness.sendAnswer("r1", followUp, subagentAnswer);
  const written = harness.sink.records.length;
  await harness.requests.end(0, result);
  return { lines: harness.sink.records.slice(written), ended: times[eventWith(subagentEvents, "ThreadItem.completed")] };
}

/** The fields of the line that the result of the app's request writes in the thread of the subagent of conversation-subagent.response.sse, with no type. */
const inSubagentThread = { ...base, time: requestEnded, seq: 6, threadId: subagentThread, parentThreadId: threadId };

test("the final response is the text of the last agentMessage with the phase final_answer, or else of the last agentMessage, with ChatGPT's markers in a readable form, and it is complete only when the turn has the status completed", async () => {
  /** A body with one turn that has this status and these items. */
  const turn = (status: string | undefined, ...items: object[]) => JSON.stringify({ data: [{ id: "turn-1", status, itemsView: "summary", items }] });
  const agent = (text: string, phase?: string) => ({ type: "agentMessage", text, ...(phase === undefined ? {} : { phase }) });
  const bodies: readonly (readonly [string, string, boolean])[] = [
    [turn("completed", agent("First"), agent("Second \ue200cite\ue202turn0search1\ue201"), { type: "reasoning", text: "Not a message" }), "Second [cite: turn0search1]", true],
    [turn("completed", agent("Final", "final_answer"), agent("Later"), agent("Not final", "commentary")), "Final", true],
    [turn("failed", agent("First", "final_answer"), agent("Second", "final_answer")), "Second", false],
    [turn("inProgress", agent("Draft"), { type: "agentMessage", phase: "final_answer" }), "Draft", false],
    [turn(undefined, agent("")), "", false],
  ];
  for (const [body, text, complete] of bodies) {
    const { lines, ended } = await endRequest(answered(body));

    assert.deepEqual(lines, [{ ...inSubagentThread, time: ended, type: "response", text, complete }], body);
  }
});

test("an HTTP error of the app's request gives an error line in the thread of the subagent, with the category and the status, at the time when the request ended", async () => {
  const categories = [
    [401, "auth"],
    [403, "auth"],
    [404, "other"],
    [429, "rate-limit"],
    [500, "server"],
    [503, "server"],
  ] as const;
  for (const [status, category] of categories) {
    const { lines } = await endRequest(answered("", status));

    assert.deepEqual(lines, [{ ...inSubagentThread, type: "error", category, endpoint: turnsEndpoint, httpStatus: status }], `HTTP ${status}`);
  }
});

test("a failed connection of the app's request gives a network error line with the browser's error text", async () => {
  for (const errorText of ["net::ERR_CONNECTION_RESET", "net::ERR_TIMED_OUT"]) {
    const { lines } = await endRequest({ kind: "failed", time: requestEnded, errorText });

    assert.deepEqual(lines, [{ ...inSubagentThread, type: "error", category: "network", endpoint: turnsEndpoint, detail: errorText }], errorText);
  }
});

test("the page cannot abort the app's own request: net::ERR_ABORTED also gives a network error line, and an empty error text gives one with no detail", async () => {
  const aborted = await endRequest({ kind: "failed", time: requestEnded, errorText: "net::ERR_ABORTED" });
  const noText = await endRequest({ kind: "failed", time: requestEnded, errorText: "" });

  const networkError = { ...inSubagentThread, type: "error", category: "network", endpoint: turnsEndpoint };
  assert.deepEqual([aborted.lines, noText.lines], [[{ ...networkError, detail: "net::ERR_ABORTED" }], [networkError]]);
});

/** The unreadable-response gap line of the result of the app's request, in the thread of the subagent of conversation-subagent.response.sse, with this message. */
const unreadableGap = (message: string) => ({ ...inSubagentThread, type: "gap", reason: "unreadable-response", message, endpoint: turnsEndpoint });

test("a response with a status from 200 to 299 that has no data[0], or no agentMessage that has a text, gives an unreadable-response gap line", async () => {
  const unreadable = unreadableGap("The response of GET /backend-api/flora/subagent/thread/turns has no agentMessage in data[0].items.");
  const items = (...values: unknown[]) => JSON.stringify({ data: [{ status: "completed", items: values }] });
  const results = [
    answered("not JSON"),
    answered(JSON.stringify([{ status: "completed" }])),
    answered(JSON.stringify({ data: [] })),
    answered(JSON.stringify({ data: ["turn"] })),
    answered(JSON.stringify({ data: [{ status: "completed" }] })),
    answered(items("text", { type: "userMessage", text: "Review the story" }, { type: "agentMessage" }, { type: "agentMessage", text: 7 })),
    answered("", 204),
  ];
  for (const result of results) {
    const { lines } = await endRequest(result);

    assert.deepEqual(lines, [unreadable], JSON.stringify(result));
  }
});

test("a response with a status that is not from 200 to 299 or from 400 to 599 gives an unreadable-response gap line with its own message, which has no status", async () => {
  const otherStatus = unreadableGap("The response of GET /backend-api/flora/subagent/thread/turns has an HTTP status that is not a success or an error.");
  for (const status of [101, 199, 300, 302, 304, 600]) {
    const { lines } = await endRequest(answered("", status));

    assert.deepEqual(lines, [otherStatus], `HTTP ${status}`);
  }
});

test("when the app sent no request, a not-available gap line in the thread of the subagent says why, and has no endpoint", async () => {
  const reasons = [
    ["no-sign-in", "The app has no sign-in of the page, so it did not send GET /backend-api/flora/subagent/thread/turns."],
    ["not-allowed", "The app may not send GET /backend-api/flora/subagent/thread/turns."],
  ] as const;
  for (const [reason, message] of reasons) {
    const { lines } = await endRequest({ kind: "not-sent", time: requestEnded, reason });

    assert.deepEqual(lines, [{ ...inSubagentThread, type: "gap", reason: "not-available", message }], reason);
  }
});

// The owner's decision of 17 December 2026: the capture-stopped gap line of the stop covers a request that waited.
test("when the app sent no request because the capture stopped, the result gives no line", async () => {
  const { lines } = await endRequest({ kind: "not-sent", time: requestEnded, reason: "capture-stopped" });

  assert.deepEqual(lines, []);
});

test("when the sink cannot write the line of the result, the reader gives the error to reportError, and no promise rejects with no handler", async () => {
  const closed = new Error("The event log is closed.");
  const harness = new ChatGptReaderHarness();
  harness.sendAnswer("r1", followUp, subagentAnswer);
  harness.sink.failWith(closed);

  // Node and Bun fail a test when a promise rejects with no handler while the test runs.
  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(harness.errors, [closed]);
});

test("two subagents at the same time give their lines in the order of their markers, and one request each, in the order of their starts", async () => {
  const [opening, middle] = ["77777777-7777-4777-8777-777777777701", "77777777-7777-4777-8777-777777777702"];
  const events = withMarkers(
    markerEvent("started", "/root/opening", opening, threadId),
    markerEvent("started", "/root/middle", middle, threadId),
    markerEvent("completed", "/root/middle", middle, threadId),
    markerEvent("completed", "/root/opening", opening, threadId),
  );
  const harness = new ChatGptReaderHarness();
  const times = sendAnswer(harness, "r1", events);
  assert.deepEqual(harness.requests.addresses, [turnsAddress(opening), turnsAddress(middle)]);

  await harness.requests.end(1, answered(turnsBody));
  await harness.requests.end(0, answered(turnsBody));

  /** The time of the marker with this index, from 0, in the order of the markers. */
  const marker = (index: number) => times[startEvent + index];
  const firstText = times[eventWith(events, "Here is your story.")];
  assert.deepEqual(
    harness.sink.records.slice(1).map((record) => [record.type, record.seq, record.time, "threadId" in record && record.threadId, "subagent" in record && record.subagent]),
    [
      ["tool-call", 2, marker(0), threadId, "/root/opening"],
      ["gap", 3, marker(0), opening, false],
      ["tool-call", 4, marker(1), threadId, "/root/middle"],
      ["gap", 5, marker(1), middle, false],
      ["tool-response", 6, marker(2), threadId, "/root/middle"],
      ["tool-response", 7, marker(3), threadId, "/root/opening"],
      ["response", 8, firstText, threadId, false],
      // Each final response has the time of the end of its subagent.
      ["response", 9, marker(2), middle, false],
      ["response", 10, marker(3), opening, false],
    ],
  );
});

test("the lines of a subagent that starts before the conversation ID comes wait for it, with the seq and the time of their events, and the request names the conversation of the stream", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", "conversation-new-chat.request.json");
  harness.feed.response("r1");
  // The first event of the fixture, the delta encoding, has no conversation ID, and this start marker has none.
  const [, started] = harness.stream("r1", [...subagentEvents.slice(0, 1), markerEvent("started", storyReview.subagent, subagentThread)]);
  assert.deepEqual(harness.sink.types(), []);

  harness.stream("r1", [...subagentEvents.slice(1, startEvent), ...subagentEvents.slice(endEvent)]);

  assert.deepEqual(
    harness.sink.records.slice(0, 3).map((record) => [record.type, record.seq, record.time, "threadId" in record && record.threadId]),
    [
      ["prompt", 1, sent, threadId],
      ["tool-call", 2, started, threadId],
      ["gap", 3, started, subagentThread],
    ],
  );
  assert.deepEqual(harness.requests.addresses, [turnsAddress(subagentThread)]);
});

test("the subagent of an answer after a hand-off that the employee stopped: the app requests its final response when the last item of the topic ends the answer", async () => {
  const [conversation, subagent] = ["11111111-1111-4111-8111-111111111112", "44444444-4444-4444-8444-000000000133"];
  const frames = ChatGptFixtures.frames("conversation-handoff-stopped.frames.json");
  const interrupted = frames.findIndex((frame) => frame.includes("interrupted"));
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1", "conversation-handoff-stopped.response.sse");
  const times = harness.receiveFrames(frames.slice(0, interrupted));
  harness.sendStop("s1", conversation);
  assert.deepEqual(harness.requests.addresses, [], "The app sent the request before the end of the answer");

  harness.receiveFrames(frames.slice(interrupted));
  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(harness.requests.addresses, [turnsAddress(subagent, conversation)]);
  const completed = times[frames.findIndex((frame) => frame.includes("SubAgentActivityThreadItem.completed"))];
  // The prompt line, 17 lines before the answer, the response line of the answer and the user-stopped error line come first.
  assert.deepEqual(harness.sink.records.at(-1), { ...base, time: completed, seq: 21, type: "response", threadId: subagent, parentThreadId: conversation, text: finalResponse, complete: true });
});

test("the app requests the final response of a subagent once for each answer, also when the stream names the subagent again, and the final response has the time of its last end", async () => {
  const [start, end] = [markerEvent("started", storyReview.subagent, subagentThread, threadId), markerEvent("completed", storyReview.subagent, subagentThread, threadId)];
  const harness = new ChatGptReaderHarness();
  const times = sendAnswer(harness, "r1", withMarkers(start, end, start, end));

  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(harness.requests.addresses, [turnsAddress(subagentThread)]);
  const subagentLines = ["tool-call", "gap", "tool-response"];
  assert.deepEqual(harness.sink.types(), ["prompt", ...subagentLines, ...subagentLines, "response", "response"]);
  assert.equal(harness.sink.records.at(-1)?.time, times[startEvent + 3]);
});

test("a later answer that names the same subagent sends its own request, and each answer gets a response line in the thread of the subagent, with the time of its own end marker", async () => {
  const harness = new ChatGptReaderHarness();
  const first = harness.sendAnswer("r1", followUp, subagentAnswer);
  const second = harness.sendAnswer("r2", followUp, subagentAnswer);

  await harness.requests.end(0, answered(turnsBody));
  await harness.requests.end(1, answered(turnsBody));

  assert.deepEqual(harness.requests.addresses, [turnsAddress(subagentThread), turnsAddress(subagentThread)]);
  // Each answer has a prompt line, the three lines of the markers and a response line: seq 1 to 10.
  assert.deepEqual(
    harness.sink.records.flatMap((record) => (record.type === "response" && record.threadId === subagentThread ? [[record.seq, record.time, record.parentThreadId]] : [])),
    [
      [11, first[endEvent], threadId],
      [12, second[endEvent], threadId],
    ],
  );
});

test("a subagent with only an end marker gets a request too, in the order of the first marker of each subagent, and its final response has the time of its end marker", async () => {
  const [review, edit] = ["77777777-7777-4777-8777-777777777703", "77777777-7777-4777-8777-777777777704"];
  const harness = new ChatGptReaderHarness();
  const times = sendAnswer(
    harness,
    "r1",
    withMarkers(markerEvent("completed", "/root/review", review, threadId), markerEvent("started", "/root/edit", edit, threadId), markerEvent("completed", "/root/edit", edit, threadId)),
  );
  assert.deepEqual(harness.requests.addresses, [turnsAddress(review), turnsAddress(edit)]);

  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(harness.sink.types(), ["prompt", "tool-response", "tool-call", "gap", "tool-response", "response", "response"]);
  assert.deepEqual(harness.sink.records.at(-1), { ...base, time: times[startEvent], seq: 7, type: "response", threadId: review, parentThreadId: threadId, text: finalResponse, complete: true });
});

/** The marker of the start or the end of the subagent of conversation-subagent.response.sse, with these fields of its codex_sub_agent_activity. A field with the value undefined is removed. */
const markerWithActivity = (kind: SubagentMarkerKind, activity: object) => ({
  ...markerMessage(kind, storyReview.subagent, subagentThread),
  metadata: { codex_sub_agent_activity: { agentPath: storyReview.subagent, agentThreadId: subagentThread, kind, ...activity } },
});

test("a marker whose codex_sub_agent_activity the app cannot read gives only an unreadable-response gap line in the thread of the turn, at the time of its event, and no request, and the answer keeps its response line", () => {
  const unreadable = [
    { ...markerMessage("started", storyReview.subagent, subagentThread), metadata: { is_visually_hidden_from_conversation: true } },
    { ...markerMessage("completed", storyReview.subagent, subagentThread), metadata: { codex_sub_agent_activity: "completed" } },
    markerWithActivity("started", { agentPath: undefined }),
    markerWithActivity("started", { agentPath: "" }),
    markerWithActivity("completed", { agentThreadId: undefined }),
    markerWithActivity("completed", { agentThreadId: 7 }),
    markerWithActivity("started", { kind: "completed" }),
    markerWithActivity("completed", { kind: "started" }),
    markerWithActivity("started", { kind: "wait" }),
    markerWithActivity("completed", { kind: undefined }),
  ];
  for (const marker of unreadable) {
    const harness = new ChatGptReaderHarness();
    const events = withMarkers(added(marker));

    const times = sendAnswer(harness, "r1", events);
    harness.feed.finished("r1");

    assert.deepEqual(
      harness.sink.records.slice(1),
      [
        { ...base, time: times[startEvent], seq: 2, type: "gap", reason: "unreadable-response", message: unreadableMarker, threadId },
        { ...base, time: times[eventWith(events, "Here is your story.")], seq: 3, type: "response", threadId, text: "Here is your story.", complete: true },
      ],
      JSON.stringify(marker),
    );
    assert.deepEqual(harness.requests.addresses, [], JSON.stringify(marker));
  }
});

test("the gap line of a marker that the app cannot read waits for the thread of the turn, with the seq and the time of its event", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", "conversation-new-chat.request.json");
  harness.feed.response("r1");
  // The first event of the fixture, the delta encoding, has no conversation ID, and this marker has none.
  const marker = ChatGptStreamEvents.delta({ v: { message: markerWithActivity("started", { agentThreadId: undefined }) } });
  const [, marked] = harness.stream("r1", [...subagentEvents.slice(0, 1), marker]);
  assert.deepEqual(harness.sink.types(), []);

  const rest = [...subagentEvents.slice(1, startEvent), ...subagentEvents.slice(endEvent + 1)];
  const times = harness.stream("r1", rest);

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq, record.time, "threadId" in record && record.threadId]),
    [
      ["prompt", 1, sent, threadId],
      ["gap", 2, marked, threadId],
      ["response", 3, times[eventWith(rest, "Here is your story.")], threadId],
    ],
  );
});

test("a marker that the app cannot read is content: an answer with only such a marker gets the gap line of the marker, and no gap line for an answer with no content", () => {
  const harness = new ChatGptReaderHarness();

  const [marked] = sendAnswer(harness, "r1", [added(markerWithActivity("started", { agentPath: undefined })), ChatGptStreamEvents.data({ type: "message_stream_complete", conversation_id: threadId })]);
  harness.feed.finished("r1");

  assert.deepEqual(harness.sink.records.slice(1), [{ ...base, time: marked, seq: 2, type: "gap", reason: "unreadable-response", message: unreadableMarker, threadId }]);
});

test("the other thread items of ChatGPT, for example CollabAgentToolCallThreadItem.started, .completed and .wait, give no line and send no request, whatever their metadata has", () => {
  /** A message about the subagent of conversation-subagent.response.sse to this recipient, with this metadata. */
  const threadItem = (recipient: string, metadata: object) => ({ ...markerMessage("started", storyReview.subagent, subagentThread), recipient, metadata });
  /** The metadata of a wait, in the form of the fixtures README, with this status. */
  const toolCall = (status: string) => ({ codex_collab_agent_tool_call: { tool: "wait", status, prompt: null } });
  const activity = (kind: string) => ({ codex_sub_agent_activity: { agentPath: storyReview.subagent, agentThreadId: subagentThread, kind } });
  const items = [
    threadItem("CollabAgentToolCallThreadItem.wait", toolCall("completed")),
    threadItem("CollabAgentToolCallThreadItem.wait", {}),
    threadItem("CollabAgentToolCallThreadItem.wait", activity("wait")),
    threadItem("CollabAgentToolCallThreadItem.started", toolCall("inProgress")),
    threadItem("CollabAgentToolCallThreadItem.completed", {}),
    // Only the recipient makes a marker, not the metadata.
    threadItem("CollabAgentToolCallThreadItem.started", activity("started")),
    threadItem("CollabAgentToolCallThreadItem.completed", activity("completed")),
  ];
  const harness = new ChatGptReaderHarness();

  sendAnswer(harness, "r1", withMarkers(...items.map(added)));

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  assert.deepEqual(harness.requests.addresses, []);
});

/** The marker of a message of an answer stream. */
function markerOf(message: object): SubagentMarker {
  const fields = JsonObject.from(message);
  const marker = fields === undefined ? undefined : SubagentMarker.of(fields);
  if (marker === undefined) throw new Error("The message is not a subagent marker.");
  return marker;
}

test("the lines of one answer request the final response of each subagent once, also when the end of the answer comes again", () => {
  const markers = (["started", "completed"] as const).map((kind) => markerOf(markerMessage(kind, storyReview.subagent, subagentThread)));
  for (const conversationId of [threadId, undefined]) {
    const sink = new RecordingRecordSink();
    const lines = new LineWriter(sink, new RecordSequence(), "chatgpt-webapp");
    const requests = new FakeProductRequests();
    const answer = new SubagentLines({ subagentMarkers: markers }, lines, lines.actor(), new SubagentResponses(ChatGptReaderHarness.product, requests, lines, () => {}));
    answer.stamp(requestEnded);

    answer.end(requestEnded, conversationId);
    answer.end(requestEnded, conversationId);
    answer.write(threadId);

    // With no conversation ID, the app sends no request, and a gap line in the thread of the subagent says why.
    const [addresses, types] = conversationId === undefined ? [[], ["tool-call", "gap", "tool-response", "gap"]] : [[turnsAddress(subagentThread)], ["tool-call", "gap", "tool-response"]];
    assert.deepEqual([requests.addresses, sink.types()], [addresses, types], String(conversationId));
  }
});

test("the IDs go only into the query of the request, and the request has the origin of the AI product and the path of the page's request", () => {
  const odd = "../../me?limit=9&threadId=other#top";
  const harness = new ChatGptReaderHarness();

  sendAnswer(harness, "r1", withMarkers(markerEvent("started", "/root/odd", odd, threadId)));

  const address = new URL(harness.requests.addresses[0] ?? "");
  assert.deepEqual(
    [address.origin, address.pathname, [...address.searchParams], address.hash],
    ["https://chatgpt.com", "/backend-api/flora/subagent/thread/turns", [["conversationId", threadId], ["threadId", odd], ["limit", "1"]], ""],
  );
});

test("when the answer ends before the app knows the conversation ID, the app sends no request, and a not-available gap line in the thread of the subagent says why", () => {
  const newThread = "new:22222222-2222-4222-8222-222222222201";
  const noThread = "The app does not know the thread of the turn, so it did not send GET /backend-api/flora/subagent/thread/turns.";
  for (const end of ["aborted request", "complete stream"] as const) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", "conversation-new-chat.request.json");
    harness.feed.response("r1");
    // These events have no conversation ID.
    const [started] = harness.stream("r1", [markerEvent("started", storyReview.subagent, subagentThread)]);

    // The answer ends when the page aborts the request, or when the stream is complete. Then the request ends, and the thread is new: and the message ID.
    const [ended] = end === "aborted request" ? [harness.feed.failed("r1", "net::ERR_ABORTED")] : harness.stream("r1", [ChatGptStreamEvents.data({ type: "message_stream_complete" })]);
    if (end === "complete stream") harness.feed.finished("r1");

    assert.deepEqual(harness.requests.addresses, [], end);
    const gap = { ...base, type: "gap", reason: "not-available", threadId: subagentThread, parentThreadId: newThread };
    assert.deepEqual(
      harness.sink.records.slice(1),
      [
        { ...base, time: started, seq: 2, type: "tool-call", threadId: newThread, tool: "subagent", ...storyReview },
        { ...gap, time: started, seq: 3, message: noTask },
        { ...gap, time: ended, seq: 4, message: noThread },
      ],
      end,
    );
  }
});

test("a subagent with no end marker gives no tool-response line, and when the page aborts the answer, its final response has the time of the end of the answer", async () => {
  const harness = new ChatGptReaderHarness();
  sendAnswer(harness, "r1", subagentEvents.slice(0, endEvent));

  const aborted = harness.feed.failed("r1", "net::ERR_ABORTED");
  await harness.requests.end(0, answered(turnsBody));

  assert.deepEqual(harness.sink.types(), ["prompt", "tool-call", "gap", "response"]);
  assert.deepEqual(harness.sink.records.at(-1), { ...base, time: aborted, seq: 4, type: "response", threadId: subagentThread, parentThreadId: threadId, text: finalResponse, complete: true });
});

test("a note of the scratch pad that the start marker ends takes its seq before the lines of the subagent", () => {
  const note = { author: { role: "assistant" }, recipient: "all", channel: "commentary", status: "finished_successfully", content: { content_type: "text", parts: ["I'll ask a subagent to review the story."] } };
  const harness = new ChatGptReaderHarness();

  const times = sendAnswer(harness, "r1", [...subagentEvents.slice(0, startEvent), ChatGptStreamEvents.delta({ v: { message: note, conversation_id: threadId } }), ...subagentEvents.slice(startEvent)]);

  assert.deepEqual(
    harness.sink.records.slice(1, 5).map((record) => [record.type, record.seq, record.time]),
    [
      ["thinking", 2, times[startEvent]],
      ["tool-call", 3, times[startEvent + 1]],
      ["gap", 4, times[startEvent + 1]],
      ["tool-response", 5, times[startEvent + 2]],
    ],
  );
});

test("no line of the app's request has the query of the request", async () => {
  const results: readonly ProductResponse[] = [answered("", 401), answered("not JSON"), { kind: "failed", time: requestEnded, errorText: "net::ERR_CONNECTION_RESET" }];
  for (const result of results) {
    const { lines } = await endRequest(result);

    assert.equal(lines.length, 1, JSON.stringify(result));
    assert.doesNotMatch(JSON.stringify(lines), /\?|conversationId|limit=/u, JSON.stringify(result));
  }
});
