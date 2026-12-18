import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import type { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";

// The unreadable-response gap lines of the reader for answers (plan, rule 13): answers that are not an event stream,
// have another delta encoding or have no content, what is not a gap, and the seq of the gap line. For the answers after
// a hand-off, see chatgpt-gap-lines-handoffs.test.ts.

const {
  add,
  after,
  answer,
  answerMessage,
  appendText,
  base,
  completeAnswer,
  conversationEndpoint,
  encoding,
  followUp,
  followUpPrompt,
  gap,
  handOff,
  heartbeat,
  messages,
  newChat,
  newChatPrompt,
  newThread,
  streamComplete,
  streamItem,
  systemMessage,
  threadId,
  topicDone,
  unreadableResponses,
} = ChatGptGapLines;
const { data, delta } = ChatGptStreamEvents;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

test("an answer whose response has a status from 200 to 299 but is not an event stream gives an unreadable-response gap line at the time of the response, and no response line", () => {
  const responses = [
    [200, "application/json"],
    [299, "text/html"],
    [200, ""],
  ] as const;
  for (const [status, contentType] of responses) {
    const harness = harnesses.create();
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
  const harness = harnesses.create();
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
  const harness = harnesses.create();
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
    const harness = harnesses.create();

    const ended = end(harness);

    assert.deepEqual(harness.sink.types(), ["prompt", "gap"], name);
    assert.deepEqual(harness.sink.records[1], gap(ended, 2, "unreadable-response", messages.noContent, conversationEndpoint, { threadId }), name);
  }
});

test("a scratch pad is not an answer: an answer with only a note gives the thinking line and then the gap line", () => {
  const harness = harnesses.create();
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

  const tools = harnesses.create();
  answer(tools, [add(call), add(output), streamComplete]);
  assert.deepEqual(tools.sink.types(), ["prompt", "tool-call", "tool-response"]);

  const subagent = harnesses.create();
  answer(subagent, [
    ChatGptSubagentMarkers.event("started", "/root/review", subagentThread, threadId),
    ChatGptSubagentMarkers.event("completed", "/root/review", subagentThread, threadId),
    streamComplete,
  ]);
  assert.deepEqual(unreadableResponses(subagent), []);
  assert.deepEqual(subagent.sink.types(), ["prompt", "tool-call", "gap", "tool-response"]);

  // As the owner decided on 5 December 2026: a complete response line with an empty text, at the time of the end.
  const empty = harnesses.create();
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
  const harness = harnesses.create();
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
    {
      // The answer waits for a resume until the stop of the capture (ticket T34).
      name: "a failed connection, with no resume",
      end: (harness) => {
        failAnswer(harness, "net::ERR_CONNECTION_RESET");
        harness.feed.captureStopped("quit");
      },
      types: ["prompt", "error"],
    },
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
    const harness = harnesses.create();

    end(harness);

    assert.deepEqual(harness.sink.types(), types, name);
  }
});

/** Sends an answer with only a system message, and then the request fails with this error text of the browser. */
function failAnswer(harness: ChatGptReaderHarness, errorText: string): void {
  answer(harness, [systemMessage]);
  harness.feed.failed("r1", errorText);
}

test("when the stream becomes unreadable after the text of the answer took its seq, the gap line takes that seq, with the time of the event that made the stream unreadable", () => {
  // In the conversation stream: a delta encoding other than v1, or a first hand-off with no topic, after the first text.
  const handoffWithNoTopic = data({ type: "stream_handoff", conversation_id: threadId });
  for (const [problem, message] of [
    [encoding("v2"), messages.encoding],
    [handoffWithNoTopic, messages.noTopic],
  ] as const) {
    const harness = harnesses.create();
    const [, , unreadable] = answer(harness, [encoding("v1"), answerMessage("O"), problem, appendText("K"), streamComplete]);
    harness.feed.finished("r1");

    assert.deepEqual(harness.sink.records.slice(1), [gap(unreadable, 2, "unreadable-response", message, conversationEndpoint, { threadId })], message);
  }

  // After a hand-off: a stream item with a delta encoding other than v1, after the item with the first text.
  const harness = harnesses.create();
  handOff(harness);
  const [, unreadable] = harness.receiveFrames([streamItem("item-text", answerMessage("O")), streamItem("item-encoding-v2", encoding("v2") + appendText("K")), topicDone]);

  assert.deepEqual(harness.sink.records.slice(1), [gap(unreadable, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId })]);
});

test("after an answer message with no text, a delta encoding other than v1 gives the gap line a new seq, and the end of the answer takes no seq for a response line", () => {
  const harness = harnesses.create();
  const [, , unreadable] = answer(harness, [encoding("v1"), answerMessage(""), encoding("v2"), streamComplete]);
  harness.feed.finished("r1");

  const next = harness.sendPrompt("r2", followUp);

  assert.deepEqual(harness.sink.records.slice(1), [gap(unreadable, 2, "unreadable-response", messages.encoding, conversationEndpoint, { threadId }), { ...followUpPrompt, time: next, seq: 3 }]);
});

test("an event that makes the stream unreadable after the end of the answer changes nothing: the answer keeps its response line and its seq", () => {
  const harness = harnesses.create();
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
