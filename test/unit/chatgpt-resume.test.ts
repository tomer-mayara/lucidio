import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptGapLines } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { EventLimitPieces } from "../fixtures/event-limit-pieces.ts";
import { LostBodyMessages } from "../fixtures/lost-body-messages.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// Ticket T34: an answer of ChatGPT that goes on at the resume address after a broken stream, with the samples of T33
// (see "An answer after a broken stream" in test/fixtures/chatgpt/README.md).

const { product } = ChatGptReaderHarness;
const { after, causes, messages, stopLines } = ChatGptGapLines;
/** The conversation of the samples of a resume. */
const threadId = "77777777-7777-4777-8777-000000000001";
const newChat = "conversation-new-chat.request.json";
const resumeRequest = "conversation-resume.request.json";
const brokenEvents = ChatGptFixtures.events("conversation-broken.response.sse");
const resumeEvents = ChatGptFixtures.events("conversation-resume.response.sse");
/** The event of the stream that broke with the first text of the answer: the append of "O". */
const firstText = brokenEvents.findIndex((event) => event.includes('"v":"O"'));
/** The text of the answer in the stream that broke, and in the response of the resume. */
const brokenText = "Once upon a time, a team chose a short sprint. On the first day, they wrote the plan. On the second day, the network stopped.";
const resumedText = " On the third day, it came back. The team read the log. Each answer was there, from the first word to the last word.";
/** The browser's error text of the stream that broke in the samples. */
const networkChanged = "net::ERR_NETWORK_CHANGED";

const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "unknown" } as const;
const resumeEndpoint = `POST ${product.origin}${ChatBackend.resumePath}`;

/** The times of a stream that broke: the prompt, each event, and the break. */
interface Break {
  readonly sent: string;
  readonly times: readonly string[];
  readonly broke: string;
}

/**
 * Sends the prompt of a new chat, and the response with the events of the
 * stream that broke. Then the stream breaks.
 */
function breakStream(harness: ChatGptReaderHarness): Break {
  const sent = harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");
  const times = harness.stream("r1", brokenEvents);
  return { sent, times, broke: harness.feed.failed("r1", networkChanged) };
}

/**
 * Sends the request of the resume, and its response with the events of the
 * sample. The page then aborts the request after [DONE]. Gives the time of
 * the response.
 */
function resume(harness: ChatGptReaderHarness, requestId: string, body?: string): string {
  harness.sendResume(requestId, body);
  const responded = harness.feed.response(requestId);
  harness.stream(requestId, resumeEvents);
  harness.feed.failed(requestId, "net::ERR_ABORTED");
  return responded;
}

/** The response line of an answer with the text of the two streams, which is complete. */
function completeAnswer(times: readonly string[]): object {
  return { ...base, time: times[firstText], seq: 3, type: "response", threadId, text: brokenText + resumedText, complete: true };
}

/** Lets the time go on to `ms` after the break, sends a resume, and checks that the log then has the complete answer as its third line. */
function resumeAfter(harness: ChatGptReaderHarness, { times, broke }: Break, ms: number): void {
  harness.feed.waitUntil(after(broke, ms));
  resume(harness, "u1");

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
  assert.deepEqual(harness.sink.records[2], completeAnswer(times));
}

test("the reader reads the request body and the response body of the resume address", () => {
  const harness = new ChatGptReaderHarness();

  assert.deepEqual(harness.reader.reads("POST", new URL(ChatBackend.resumePath, product).href), { requestBody: true, responseBody: true });
});

test("an answer whose stream breaks, and whose resume gets its response 5 seconds later, has one complete response line with the text of the two streams and the time of its first text, and no error line and no gap line", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  resumeAfter(harness, broken, 5_000);

  assert.deepEqual(harness.errors, []);
});

/** The prompt line of the new chat in the thread of the samples, and the thinking line of the stream that broke, with their times. */
function linesBeforeTheAnswer({ sent, times }: Break): object[] {
  const thought = brokenEvents.findIndex((event) => event.includes('"summary":"Thinking"'));
  return [
    { ...base, time: sent, seq: 1, type: "prompt", threadId, messageId: "22222222-2222-4222-8222-222222222201", model: "gpt-6-2", text: "Lucidio capture test 1. Reply with exactly: OK" },
    { ...base, time: times[thought], seq: 2, type: "thinking", threadId, kind: "thought", text: "Thinking" },
  ];
}

/** The lines of a break with no resume: the response line with the text so far, which is not complete, and the error line of the break. */
function linesOfABreak({ times, broke }: Break, errorSeq: number): object[] {
  return [
    { ...base, time: times[firstText], seq: 3, type: "response", threadId, text: brokenText, complete: false },
    { ...base, time: broke, seq: errorSeq, type: "error", threadId, category: "network", endpoint: `POST ${product.origin}${ChatBackend.conversationPath}`, detail: networkChanged },
  ];
}

test("with no resume, an event 59 seconds after the break gives no line, and an event 61 seconds after the break gives the response line with the text so far, not complete, and then the error line with the time of the break", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);

  harness.feed.waitUntil(after(broken.broke, 59_000));
  harness.feed.request("x1", "GET", "/backend-api/conversations");
  harness.feed.waitUntil(after(broken.broke, 60_000));
  harness.feed.request("x2", "GET", "/backend-api/conversations");
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  harness.feed.waitUntil(after(broken.broke, 61_000));
  harness.feed.request("x3", "GET", "/backend-api/conversations");

  assert.deepEqual(harness.sink.records, [...linesBeforeTheAnswer(broken), ...linesOfABreak(broken, 4)]);
});

test("with no resume, a stop of the capture 10 seconds after the break gives the response line and the error line of the break at once, before the line of the stop", () => {
  for (const cause of causes) {
    const harness = new ChatGptReaderHarness();
    const broken = breakStream(harness);
    harness.feed.waitUntil(after(broken.broke, 10_000));

    const stopped = harness.feed.captureStopped(cause);

    assert.deepEqual(harness.sink.records, [...linesBeforeTheAnswer(broken), ...linesOfABreak(broken, 4), ...stopLines(stopped, 5, cause)], cause);
  }
});

test("tries of the resume that fail with no response, or that get the status 404, give no line, and a later good try continues the answer", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);

  // The tries of the second recording of G2b, at about 0.4, 1.0, 1.7, 3.1 and 4.4 seconds after the break.
  for (const [index, ms] of [400, 1_000, 1_700, 3_100, 4_400].entries()) {
    harness.feed.waitUntil(after(broken.broke, ms));
    harness.sendResume(`t${index}`);
    harness.feed.failed(`t${index}`, "net::ERR_INTERNET_DISCONNECTED");
  }
  harness.sendResume("t5");
  harness.feed.response("t5", 404, "application/json");
  harness.feed.finished("t5");
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  resumeAfter(harness, broken, 5_300);
});

/** Sends a request of the page to the resume address whose request body the tap could not get. The request does not end. */
function sendResumeWithLostBody(harness: ChatGptReaderHarness, requestId: string): void {
  harness.feed.request(requestId, "POST", ChatBackend.resumePath);
  harness.feed.lost(requestId, "request");
}

// Review of PR 233, P2: rule 2 applies also to a try whose request body is lost.
test("tries of the resume whose request body the tap could not get give no line when they get the status 404 or fail with no response, and a later good try continues the answer", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);

  sendResumeWithLostBody(harness, "t1");
  harness.feed.response("t1", 404, "application/json");
  harness.feed.finished("t1");
  sendResumeWithLostBody(harness, "t2");
  harness.feed.failed("t2", "net::ERR_INTERNET_DISCONNECTED");
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  resumeAfter(harness, broken, 5_000);
});

test("a resume whose request body the tap could not get, and that gets a response with a status from 200 to 299, gives one not-available gap line at the time of the response, with no thread; the reader reads no event of it, and the answer still waits", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);

  sendResumeWithLostBody(harness, "u1");
  const responded = harness.feed.response("u1");
  harness.stream("u1", resumeEvents);
  harness.feed.failed("u1", "net::ERR_ABORTED");

  const lost = { ...base, time: responded, seq: 4, type: "gap", reason: "not-available", message: LostBodyMessages.request.timeout, endpoint: resumeEndpoint };
  assert.deepEqual(harness.sink.records.slice(2), [lost]);
  resume(harness, "u2");
  assert.deepEqual(harness.sink.records.slice(3), [completeAnswer(times)]);
});

test("when the stream breaks inside an event, the resume at the count of the whole events sends that event again, and the answer has all of its text", () => {
  // The page got the 18 events of the sample, and a part of the first event of the resume, the append of " On the third
  // day, it came back.": its first half, or all of it but the last line end (review of PR 233).
  const [cutEvent = "", ...otherEvents] = resumeEvents;
  for (const cut of [Math.floor(cutEvent.length / 2), cutEvent.length - 1]) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", newChat);
    harness.feed.response("r1");
    const times = harness.stream("r1", brokenEvents);
    harness.feed.data("r1", cutEvent.slice(0, cut));
    harness.feed.failed("r1", networkChanged);

    harness.sendResume("u1");
    harness.feed.response("u1");
    harness.stream("u1", [cutEvent, ...otherEvents]);
    harness.feed.failed("u1", "net::ERR_ABORTED");

    assert.deepEqual(harness.sink.records.slice(2), [completeAnswer(times)], `cut at ${cut}`);
  }
});

// Review of PR 233, P1: the page of alex has an answer with a subagent that waits for a resume. The page then sends the
// account request of another account, and the capture stops before its response. The app must send no request for the
// final response of the subagent: the request would go with the sign-in of the other account.
test("a stop of the capture while an answer with a subagent waits for a resume, and while the account request of another account is open, gives the lines of a break with no resume, and the app asks for no final response of the subagent", () => {
  const subagentEvents = ChatGptFixtures.events("conversation-subagent.response.sse");
  const firstAnswerText = subagentEvents.findIndex((event) => event.includes("Here is your story."));
  for (const cause of ["detach", "crash"] as const) {
    const harness = new ChatGptReaderHarness();
    harness.sendAccount("m1", "me.response.json");
    harness.sendPrompt("r1", "conversation-follow-up.request.json");
    harness.feed.response("r1");
    harness.stream("r1", subagentEvents.slice(0, firstAnswerText + 1));
    harness.feed.failed("r1", networkChanged);
    harness.feed.request("m2", "GET", ChatBackend.accountPath);
    assert.equal(harness.requests.openAccountChecks, 1, cause);

    harness.feed.captureStopped(cause);

    assert.deepEqual(harness.requests.addresses, [], cause);
    assert.deepEqual([harness.requests.checksAtStops, harness.requests.openAccountChecks], [[1], 0], cause);
    const alex = "alex@example.com";
    const lines = ["prompt", "tool-call", "gap", "tool-response", "response", "error", "gap"].map((type) => `${type} ${alex}`);
    assert.deepEqual(harness.sink.records.map((record) => `${record.type} ${record.user}`), lines, cause);
    const response = harness.sink.records[4];
    assert.equal(response?.type === "response" && response.complete, false, cause);
    const last = harness.sink.records.at(-1);
    assert.equal(last?.type === "gap" && last.reason, "capture-stopped", cause);
  }
});

/** The unreadable-response gap line of a resume that the reader cannot join, at `time`, with this seq and thread. */
function notJoined(time: string, seq: number, thread: string): object {
  const message = "The conversation_id and the offset of the request do not name an answer stream that broke.";
  return { ...base, time, seq, type: "gap", reason: "unreadable-response", message, threadId: thread, endpoint: resumeEndpoint };
}

test("a resume of a conversation with no answer that waits gives one unreadable-response gap line in the thread of the conversation, and the reader reads no event of it", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);
  const otherThread = "77777777-7777-4777-8777-000000000099";

  const responded = resume(harness, "u1", ChatGptFixtures.changed(resumeRequest, { conversation_id: otherThread }));

  // The text of the answer took seq 3.
  assert.deepEqual(harness.sink.records.slice(2), [notJoined(responded, 4, otherThread)]);
  // The answer of the other thread still waits, and the resume of its conversation continues it.
  resume(harness, "u2");
  assert.deepEqual(harness.sink.records.slice(3), [completeAnswer(times)]);
});

test("a resume with another offset gives the same gap line, and the answer that waits gets its response line, not complete, and its error line at once", () => {
  for (const offset of [17, 19, "18", undefined]) {
    const harness = new ChatGptReaderHarness();
    const broken = breakStream(harness);

    const responded = resume(harness, "u1", ChatGptFixtures.changed(resumeRequest, { offset }));

    assert.deepEqual(harness.sink.records.slice(2), [notJoined(responded, 4, threadId), ...linesOfABreak(broken, 5)], String(offset));
  }
});

/** The text of the first three events of the response of the resume: two appends, and the title again. */
const firstResumedText = " On the third day, it came back. The team read the log.";

/** Sends a resume that joins the answer, and the first three events of its response. Gives the time of the third event. */
function resumeInPart(harness: ChatGptReaderHarness, requestId: string): string {
  harness.sendResume(requestId);
  harness.feed.response(requestId);
  const [, , third = ""] = harness.stream(requestId, resumeEvents.slice(0, 3));
  return third;
}

test("a resume whose stream breaks again makes the answer wait again, and a second resume at the new offset continues it", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);
  resumeInPart(harness, "u1");
  harness.feed.failed("u1", networkChanged);
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  // The page got 18 events of the conversation stream and 3 events of the first resume.
  harness.sendResume("u2", ChatGptFixtures.changed(resumeRequest, { offset: 21 }));
  harness.feed.response("u2");
  harness.stream("u2", resumeEvents.slice(3));

  assert.deepEqual(harness.sink.records.slice(2), [completeAnswer(times)]);
});

test("when the stream of a resume breaks and no resume follows in 60 seconds, the error line has the time and the endpoint of the request of the resume", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);
  resumeInPart(harness, "u1");
  const brokeAgain = harness.feed.failed("u1", networkChanged);

  harness.feed.waitUntil(after(brokeAgain, 60_001));
  harness.feed.request("x1", "GET", "/backend-api/conversations");

  assert.deepEqual(harness.sink.records.slice(2), [
    { ...base, time: times[firstText], seq: 3, type: "response", threadId, text: brokenText + firstResumedText, complete: false },
    { ...base, time: brokeAgain, seq: 4, type: "error", threadId, category: "network", endpoint: resumeEndpoint, detail: networkChanged },
  ]);
});

/** A gap line of the answer of the thread of the samples, at `time`, with this seq and message, about the request of the resume. */
function resumeGap(time: string, seq: number, message: string): object {
  return { ...base, time, seq, type: "gap", reason: "unreadable-response", message, threadId, endpoint: resumeEndpoint };
}

// Review of PR 233, P2: a gap line from an event of a resume names the request of the resume, whose response has the event.
test("an event of more than 4 MiB in a resume that continues the answer gives the unreadable-response gap line with the endpoint of the resume, and the response line keeps the text so far, not complete", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);
  resumeInPart(harness, "u1");

  const over = harness.feed.data("u1", EventLimitPieces.tooLargeEvent());
  harness.stream("u1", resumeEvents.slice(3));

  assert.deepEqual(harness.sink.records.slice(2), [
    resumeGap(over, 4, EventLimitPieces.tooLarge),
    { ...base, time: times[firstText], seq: 3, type: "response", threadId, text: brokenText + firstResumedText, complete: false },
  ]);
});

test("a stream_handoff with no topic in a resume that continues the answer gives the gap line with the endpoint of the resume, in the place of the response line", () => {
  const harness = new ChatGptReaderHarness();
  breakStream(harness);
  resumeInPart(harness, "u1");

  const unreadable = harness.feed.data("u1", ChatGptStreamEvents.data({ type: "stream_handoff", conversation_id: threadId }));
  harness.feed.failed("u1", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.records.slice(2), [resumeGap(unreadable, 3, messages.noTopic)]);
});

test("a hand-off in a resume that continues the answer, whose topic gives nothing in 60 seconds, gives the gap line of a late topic with the endpoint of the resume", () => {
  const harness = new ChatGptReaderHarness();
  breakStream(harness);
  resumeInPart(harness, "u1");
  const handOff = { type: "stream_handoff", conversation_id: threadId, options: [{ type: "subscribe_ws_topic", topic_id: ChatGptReaderHarness.handoffTopic }] };
  const handedOff = harness.feed.data("u1", ChatGptStreamEvents.data(handOff));
  harness.feed.failed("u1", "net::ERR_ABORTED");

  harness.feed.waitUntil(after(handedOff, 61_000));
  harness.feed.request("x1", "GET", "/backend-api/conversations");

  assert.deepEqual(harness.sink.records.slice(2), [resumeGap(handedOff, 4, messages.lateTopic)]);
});

test("a stop of the capture while a resume continues the answer cuts the answer off, with no error line", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);
  resumeInPart(harness, "u1");

  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.records.slice(2), [{ ...base, time: times[firstText], seq: 3, type: "response", threadId, text: brokenText + firstResumedText, complete: false }]);
});

test("a stop of the employee while the answer waits for a resume gives its user-stopped error line at once, and the lines of the break come at the end of the wait", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);

  const stopped = harness.sendStop("s1", threadId);
  const userStopped = { ...base, time: stopped, seq: 4, type: "error", threadId, category: "user-stopped", endpoint: `POST ${product.origin}${ChatBackend.conversationPath}` };
  assert.deepEqual(harness.sink.records.slice(2), [userStopped]);
  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.records.slice(2), [userStopped, ...linesOfABreak(broken, 5)]);
});

test("a response of the resume with a status from 200 to 299 that is not an event stream gives the gap line of such a response, and the answer that waits gets its lines at once", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);

  harness.sendResume("u1");
  const responded = harness.feed.response("u1", 200, "application/json");
  harness.feed.data("u1", "{}");
  harness.feed.finished("u1");

  const gap = { ...base, time: responded, seq: 4, type: "gap", reason: "unreadable-response", message: "The response is not an event stream.", threadId, endpoint: resumeEndpoint };
  assert.deepEqual(harness.sink.records.slice(2), [gap, ...linesOfABreak(broken, 5)]);
});

test("a response body of a resume that the tap could not get gives a not-available gap line that does not take the place of the response line", () => {
  const harness = new ChatGptReaderHarness();
  const { times } = breakStream(harness);
  harness.sendResume("u1");
  harness.feed.response("u1");

  const lost = harness.feed.lost("u1", "response");
  harness.feed.failed("u1", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.records.slice(2), [
    { ...base, time: lost, seq: 4, type: "gap", reason: "not-available", message: LostBodyMessages.response.timeout, threadId, endpoint: resumeEndpoint },
    { ...base, time: times[firstText], seq: 3, type: "response", threadId, text: brokenText, complete: false },
  ]);
});

test("when a second answer of the thread breaks while the first one waits, the first one gets its lines at once, because a resume names only the conversation", () => {
  const harness = new ChatGptReaderHarness();
  const broken = breakStream(harness);
  harness.feed.request("r2", "POST", ChatBackend.conversationPath, ChatGptFixtures.changed("conversation-follow-up.request.json", { conversation_id: threadId }));
  harness.feed.response("r2");
  harness.stream("r2", brokenEvents);
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "prompt", "thinking"]);

  harness.feed.failed("r2", networkChanged);

  assert.deepEqual(harness.sink.records.slice(4), linesOfABreak(broken, 7));
});
