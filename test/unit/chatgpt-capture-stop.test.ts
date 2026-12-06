import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import type { CaptureStop } from "../../src/lucidio-app/capture/network-event.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The lines of the reader at a stop of the capture (plan, rule 14). These are the lines that it holds, the gap line of a
// late hand-off topic, and the capture-stopped gap lines of an upload with no claim and of the stop. The last tests
// check the reading after the stop.

const {
  add,
  after,
  answer,
  answerMessage,
  appendText,
  base,
  causes,
  conversationEndpoint,
  createdFileId,
  encoding,
  gap,
  handOff,
  handoffEvents,
  handoffFrames,
  lateHandOff,
  lateHandOffLines,
  messages,
  newChat,
  newChatPrompt,
  newThread,
  stopLines,
  streamItem,
  systemMessage,
  threadId,
  topicDone,
} = ChatGptGapLines;
const { handoffTopic, reservationFlow, createFlow, reservedFileId } = ChatGptReaderHarness;
const { data, delta } = ChatGptStreamEvents;
const { event: marker } = ChatGptSubagentMarkers;

/** A new conversation whose prompt uses two files: conversation-with-two-attachments.request.json with no conversation_id. */
const newChatWithFiles = ChatGptFixtures.changed("conversation-with-two-attachments.request.json", { conversation_id: undefined });
/** The message ID of the prompt of `newChatWithFiles`. */
const attachingMessage = "22222222-2222-4222-8222-222222222203";
/** The thread of `newChatWithFiles` when the conversation ID does not come. */
const attachingThread = `new:${attachingMessage}`;
/** A hand-off with no conversation ID. */
const handoffWithNoThread = data({ type: "stream_handoff", options: [{ type: "subscribe_ws_topic", topic_id: handoffTopic }] });
/** The event that adds this message to a stream with no conversation ID, as at the start of a new conversation. */
const addWithNoThread = (message: object) => delta({ p: "", o: "add", v: { message } });
/** A note of the scratch pad. */
const note = { author: { role: "assistant" }, recipient: "all", channel: "commentary", status: "finished_successfully", content: { content_type: "text", parts: ["I'll check the file."] } };
/** A thoughts message with one thought, which is not finished. */
const thoughts = (summary: string) => ({
  author: { role: "assistant" },
  recipient: "all",
  channel: null,
  status: "in_progress",
  content: { content_type: "thoughts", thoughts: [{ summary, content: summary, chunks: [], finished: false }] },
});
/** A code tool call whose status is not finished. Its text streams. */
const codeCall = { author: { role: "assistant" }, recipient: "container.exec", status: "in_progress", content: { content_type: "code", text: "print(" } };
/** The thread and the name of a subagent, and its gap line for the task and the steps, with no time and no seq. */
const subagentThread = "66666666-6666-4666-8666-666666666601";
const subagentName = "/root/review";
const noTask = { ...base, type: "gap", reason: "not-available", message: "ChatGPT does not give the task and the steps of a subagent to the browser.", threadId: subagentThread };

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

test("each stop of the capture other than a quit gives one capture-stopped gap line with the time of the stop and a fixed message for its cause, with no thread and no endpoint", () => {
  for (const cause of causes) {
    const harness = harnesses.create();

    const stopped = harness.feed.captureStopped(cause);

    assert.deepEqual(harness.sink.records, stopLines(stopped, 1, cause), cause);
  }
});

test("at a stop, the prompt line and the attachment line of a new conversation that wait for the conversation ID get the thread new: and the message ID, before the capture-stopped gap line", () => {
  for (const cause of causes) {
    const harness = harnesses.create();
    const sent = harness.sendPrompt("r1", newChat);
    const sentWithFiles = harness.feed.request("r2", "POST", ChatBackend.conversationPath, newChatWithFiles);
    harness.feed.response("r2");
    harness.stream("r2", [encoding("v1")]);

    const stopped = harness.feed.captureStopped(cause);

    const files = [
      { name: "minutes.txt", fileId: reservedFileId },
      { name: "expenses.csv", fileId: createdFileId },
    ];
    const withFiles = { ...base, time: sentWithFiles, threadId: attachingThread, messageId: attachingMessage };
    assert.deepEqual(
      harness.sink.records,
      [
        { ...newChatPrompt, time: sent, seq: 1, threadId: newThread },
        { ...withFiles, seq: 2, type: "prompt", model: "gpt-6-2", text: "Summarize these files in one sentence." },
        { ...withFiles, seq: 3, type: "attachment", files },
        ...stopLines(stopped, 4, cause),
      ],
      cause,
    );
  }
});

test("at a stop, an answer in the conversation stream is cut off: its response line has the text so far, at the time of its first text, and is not complete, with no gap line", () => {
  const harness = harnesses.create();
  const [firstText] = answer(harness, [answerMessage("Once upon"), appendText(" a time")]);

  const stopped = harness.feed.captureStopped("crash");

  assert.deepEqual(harness.sink.records.slice(1), [
    { ...base, time: firstText, seq: 2, type: "response", threadId, text: "Once upon a time", complete: false },
    ...stopLines(stopped, 3, "crash"),
  ]);
});

test("at a stop, an answer message with no text gives a response line with no text at the time of the stop, as an end with no completion does, and an answer with no answer message gives no response line and no gap line", () => {
  const noText = harnesses.create();
  answer(noText, [answerMessage("")]);
  const stopped = noText.feed.captureStopped("quit");
  assert.deepEqual(noText.sink.records.slice(1), [{ ...base, time: stopped, seq: 2, type: "response", threadId, text: "", complete: false }]);

  const noAnswer = harnesses.create();
  answer(noAnswer, [systemMessage]);
  noAnswer.feed.captureStopped("quit");
  assert.deepEqual(noAnswer.sink.types(), ["prompt"]);
});

test("at a stop, an answer after a hand-off with text and no done is cut off in the same way, also when its request has not ended", () => {
  for (const requestEnded of [true, false]) {
    const harness = harnesses.create();
    if (requestEnded) handOff(harness);
    else answer(harness, handoffEvents, newChat);
    const [firstText] = harness.receiveFrames([streamItem("item-text", answerMessage("Once upon") + appendText(" a time"))]);

    harness.feed.captureStopped("quit");

    const response = { ...base, time: firstText, seq: 2, type: "response", threadId, text: "Once upon a time", complete: false };
    assert.deepEqual(harness.sink.records.slice(1), [response], `request ended: ${String(requestEnded)}`);
  }
});

test("at a stop in 60 seconds after a hand-off, the topic gives no gap line, and the answer with no answer message gives no line", () => {
  const harness = harnesses.create();
  const handedOff = handOff(harness);
  harness.feed.waitUntil(after(handedOff, 59_990));

  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.types(), ["prompt"]);
});

test("at a stop more than 60 seconds after a hand-off with no stream item, the gap line of the late topic comes first, and the answer is then cut off with the text that came before the hand-off", () => {
  const harness = harnesses.create();
  const times = lateHandOff(harness);

  const stopped = harness.feed.captureStopped("crash");

  assert.deepEqual(harness.sink.records.slice(1), [...lateHandOffLines(times), ...stopLines(stopped, 4, "crash")]);
});

test("at a stop, the gap line of a late topic of a new conversation with no conversation ID gets the thread new: and the message ID", () => {
  const harness = harnesses.create();
  // The request has not ended.
  const [, handedOff = ""] = answer(harness, [encoding("v1"), handoffWithNoThread], newChat);
  harness.feed.waitUntil(after(handedOff, 60_010));

  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.types(), ["prompt", "gap"]);
  assert.deepEqual(harness.sink.records[1], gap(handedOff, 2, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId: newThread }));
});

test("at a stop, a tool call that is not finished gives its line with the text so far, at the time of the event that added it", () => {
  const harness = harnesses.create();
  const [added] = answer(harness, [add(codeCall), delta({ p: "/message/content/text", o: "append", v: "6 * 7" })]);

  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.records.slice(1), [{ ...base, time: added, seq: 2, type: "tool-call", threadId, tool: "container.exec", input: "print(6 * 7" }]);
});

test("at a stop, a thinking line that waits for the thread, and each entry of the scratch-pad message that has not ended, give their lines with the time when they came", () => {
  const harness = harnesses.create();
  const sent = harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");
  // These events have no conversation ID. The thoughts message ends the note. Then a patch changes its thought.
  const [noted, thought] = harness.stream("r1", [addWithNoThread(note), addWithNoThread(thoughts("Reading the file")), delta({ p: "/message/content/thoughts/0/summary", o: "replace", v: "Read the file" })]);

  harness.feed.captureStopped("quit");

  const thinking = { ...base, type: "thinking", threadId: newThread };
  assert.deepEqual(harness.sink.records, [
    { ...newChatPrompt, time: sent, seq: 1, threadId: newThread },
    { ...thinking, time: noted, seq: 2, kind: "note", text: "I'll check the file." },
    { ...thinking, time: thought, seq: 3, kind: "thought", text: "Read the file" },
  ]);
});

test("at a stop, the lines of a subagent of the answer are written, also in a thread new:, and the app requests no final response", () => {
  const knownThread = harnesses.create();
  answer(knownThread, [marker("started", subagentName, subagentThread, threadId), marker("completed", subagentName, subagentThread, threadId)]);
  knownThread.feed.captureStopped("crash");
  assert.deepEqual(knownThread.sink.types(), ["prompt", "tool-call", "gap", "tool-response", "gap"]);

  const newConversation = harnesses.create();
  newConversation.sendPrompt("r1", newChat);
  newConversation.feed.response("r1");
  // This marker has no conversation ID.
  const [started] = newConversation.stream("r1", [marker("started", subagentName, subagentThread)]);
  newConversation.feed.captureStopped("quit");
  assert.deepEqual(newConversation.sink.records.slice(1), [
    { ...base, time: started, seq: 2, type: "tool-call", threadId: newThread, tool: "subagent", subagent: subagentName, subagentThreadId: subagentThread },
    { ...noTask, time: started, seq: 3, parentThreadId: newThread },
  ]);

  for (const harness of [knownThread, newConversation]) assert.deepEqual(harness.requests.addresses, []);
});

test("at a stop, a reservation with a PUT and no claim gives a capture-stopped gap line with its file ID and the time of its first PUT, and an upload with no PUT or with a response that has not ended gives no line", () => {
  const harness = harnesses.create();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  const put = harness.sendPut("p1", reservationFlow);
  harness.sendPut("p2", reservationFlow);
  // A create request whose response has not ended, with no PUT, and a reservation request with no response.
  harness.sendUploadRequest("u2", createFlow);
  harness.feed.request("u3", "POST", reservationFlow.path);

  harness.feed.captureStopped("quit");

  assert.deepEqual(harness.sink.records, [{ ...base, time: put, seq: 1, type: "gap", reason: "capture-stopped", message: messages.notClaimed, fileId: reservedFileId }]);
});

test("a reservation whose claim came gives no capture-stopped gap line at a stop, also when the reader cannot read the body of the claim", () => {
  const claims = [
    { changes: {}, lines: ["file-upload"] },
    { changes: { file_name: undefined }, lines: ["unreadable-request"] },
  ];
  for (const { changes, lines } of claims) {
    const harness = harnesses.create();
    harness.sendUploadRequest("u1", reservationFlow);
    harness.sendPut("p1", reservationFlow);
    harness.sendClaim("c1", { changes });

    harness.feed.captureStopped("quit");

    assert.deepEqual(
      harness.sink.records.map((record) => (record.type === "gap" ? record.reason : record.type)),
      lines,
      JSON.stringify(changes),
    );
  }
});

/**
 * Sends a new conversation whose lines all wait for the conversation ID. It
 * has a prompt with two files, a note, a code tool call, the start of a
 * subagent and the first text of the answer. A reservation has a PUT and no
 * claim. Then the capture stops for `cause`. Gives the lines and the time of
 * the stop.
 */
function stopWithHeldLines(cause: CaptureStop): { readonly records: readonly CaptureRecord[]; readonly stopped: string } {
  const harness = harnesses.create();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.sendPut("p1", reservationFlow);
  harness.feed.request("r1", "POST", ChatBackend.conversationPath, newChatWithFiles);
  harness.feed.response("r1");
  const answerWithNoThread = addWithNoThread({ author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [""] } });
  harness.stream("r1", [addWithNoThread(note), addWithNoThread(codeCall), marker("started", subagentName, subagentThread), answerWithNoThread, appendText("Once upon a time")]);
  const stopped = harness.feed.captureStopped(cause);
  return { records: harness.sink.records, stopped };
}

test("a quit and a crash write the same lines that the reader holds, and only the crash then writes its capture-stopped gap line", () => {
  const quit = stopWithHeldLines("quit");
  const crash = stopWithHeldLines("crash");

  assert.deepEqual(crash.records, [...quit.records, ...stopLines(crash.stopped, quit.records.length + 1, "crash")]);
  assert.deepEqual(
    quit.records.map((record) => [record.type, record.seq, "threadId" in record && record.threadId]),
    [
      ["prompt", 1, attachingThread],
      ["attachment", 2, attachingThread],
      ["thinking", 3, attachingThread],
      ["tool-call", 4, attachingThread],
      ["tool-call", 5, attachingThread],
      ["gap", 6, subagentThread],
      ["response", 7, attachingThread],
      ["gap", 8, false],
    ],
  );
});

test("after a stop, the reader forgets the open requests, the topics and the uploads, keeps the user, and reads new requests as usual", () => {
  const harness = harnesses.create();
  harness.sendAccount("a1", "me.response.json");
  handOff(harness);
  harness.sendUploadRequest("u1", reservationFlow);
  harness.feed.finished("u1");
  harness.sendPut("p1", reservationFlow);
  harness.feed.captureStopped("detach");
  const written = harness.sink.records.length;

  // The topic, the upload and the requests of before the stop give no line.
  harness.receiveFrames([streamItem("item-late", answerMessage("Late")), topicDone]);
  harness.feed.finished("r1");
  harness.sendClaim("c1");
  const { origin, pathname } = new URL(ChatGptReaderHarness.uploadUrl(reservationFlow));
  assert.equal(harness.reader.reads("PUT", `${origin}${pathname}`), undefined);
  assert.deepEqual(harness.sink.records.slice(written), []);

  // A new prompt with the request ID of a request of before the stop, and its answer after a new hand-off.
  handOff(harness);
  harness.receiveFrames(handoffFrames);

  assert.deepEqual(
    harness.sink.records.slice(written).map((record) => [record.type, record.seq, record.user]),
    [
      ["prompt", written + 1, "alex@example.com"],
      ["thinking", written + 2, "alex@example.com"],
      ["response", written + 3, "alex@example.com"],
    ],
  );
});

test("a stop request after a stop gives no user-stopped error line and no second response line for the cut-off answer", () => {
  const harness = harnesses.create();
  answer(harness, [answerMessage("Once upon"), appendText(" a time")]);
  harness.feed.captureStopped("detach");

  harness.sendStop("s1", threadId);

  assert.deepEqual(harness.sink.types(), ["prompt", "response", "gap"]);
});
