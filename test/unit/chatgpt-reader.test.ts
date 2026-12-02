import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

const { product, handoffTopic } = ChatGptReaderHarness;
const { conversationPath, accountPath, stopPath } = ChatBackend;
const threadId = "11111111-1111-4111-8111-111111111111";
const newChat = "conversation-new-chat.request.json";
const followUp = "conversation-follow-up.request.json";
const completeAnswer = ChatGptFixtures.events("conversation-complete.response.sse");
const handoffFrames = ChatGptFixtures.frames("conversation-handoff.frames.json");
/** The frame with the first text of the answer after the hand-off: the append of "OK". */
const firstTextFrame = handoffFrames.findIndex((frame) => frame.includes("/message/content/parts/0"));

/** The fields of each line that the reader writes in these tests. */
const base = { formatVersion: 1, product: "chatgpt", user: "unknown" } as const;
/** The response line of the answer in conversation-handoff.frames.json, with no time and no seq. */
const handoffAnswer = { ...base, type: "response", threadId, text: "OK", complete: true };

/** The answer stream of conversation-stopped.response.sse, which stops with no message_stream_complete, in thread `threadId`. */
const stoppedAnswer = "conversation-stopped.response.sse";
/** The event of conversation-stopped.response.sse with the first text of the answer. */
const stoppedFirstText = ChatGptFixtures.events(stoppedAnswer).findIndex((event) => event.includes("The Last Light"));
/** The conversation of conversation-handoff-stopped.response.sse, a new chat. */
const stoppedHandoffThread = "11111111-1111-4111-8111-111111111112";
const stoppedHandoffFrames = ChatGptFixtures.frames("conversation-handoff-stopped.frames.json");
/** The frame with the first text of the stopped answer after the hand-off. */
const stoppedHandoffFirstText = stoppedHandoffFrames.findIndex((frame) => frame.includes(":::writing"));
/** The frame with the last stream item of the stopped answer after the hand-off: finish_details of the type interrupted. */
const interruptedFrame = stoppedHandoffFrames.findIndex((frame) => frame.includes("interrupted"));
/** The user-stopped error line of a stop at `time`, with no seq. */
const userStopped = (time: string | undefined, thread: string) => ({
  ...base,
  time,
  type: "error",
  threadId: thread,
  category: "user-stopped",
  endpoint: `POST ${product.origin}${conversationPath}`,
});

/** The type, the seq and the thread ID of each line, in the order of the log: by time, and then by seq. */
function inLogOrder(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.inLogOrder().map((record) => [record.type, record.seq, "threadId" in record ? record.threadId : undefined]);
}

test("reads only the conversation request, the stop request and the account request of the AI product", () => {
  const { reader } = new ChatGptReaderHarness();

  assert.equal(reader.reads("POST", `${product.origin}${conversationPath}`), true);
  assert.equal(reader.reads("POST", `${product.origin}${stopPath}`), true);
  assert.equal(reader.reads("GET", `${product.origin}${accountPath}`), true);
  assert.equal(reader.reads("GET", `${product.origin}${conversationPath}`), false);
  assert.equal(reader.reads("GET", `${product.origin}${stopPath}`), false);
  assert.equal(reader.reads("POST", `https://other.example${conversationPath}`), false);
  assert.equal(reader.reads("POST", `https://other.example${stopPath}`), false);
  assert.equal(reader.reads("GET", `${product.origin}/api/auth/session`), false);
});

test("the prompt line of a new conversation waits for the conversation ID from the answer stream", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");
  const [encoding = "", resumeToken = ""] = completeAnswer;
  harness.feed.data("r1", encoding);
  assert.deepEqual(harness.sink.records, []);

  harness.feed.data("r1", resumeToken);

  assert.deepEqual(harness.sink.records, [
    {
      formatVersion: 1,
      time: sent,
      seq: 1,
      product: "chatgpt",
      user: "unknown",
      type: "prompt",
      threadId,
      messageId: "22222222-2222-4222-8222-222222222201",
      model: "gpt-6-2",
      text: "Lucidio capture test 1. Reply with exactly: OK",
    },
  ]);
});

test("the prompt line of a next prompt has the conversation ID of the request at once", () => {
  const harness = new ChatGptReaderHarness();

  const sent = harness.sendPrompt("r1", followUp);

  assert.deepEqual(harness.sink.records, [
    {
      formatVersion: 1,
      time: sent,
      seq: 1,
      product: "chatgpt",
      user: "unknown",
      type: "prompt",
      threadId,
      messageId: "22222222-2222-4222-8222-222222222202",
      model: "gpt-6-2",
      text: "Lucidio capture test 2. Reply with exactly: OK2",
    },
  ]);
});

test("the response line joins the patches of the answer, at the time of its first text, when the answer is complete", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const end = completeAnswer.findIndex((event) => event.includes('"message_stream_complete"'));
  const times = harness.stream("r1", completeAnswer.slice(0, end));
  assert.deepEqual(harness.sink.types(), ["prompt"]);

  harness.stream("r1", completeAnswer.slice(end));

  const firstText = completeAnswer.findIndex((event) => event.includes('"v":"OK"'));
  assert.deepEqual(harness.sink.records[1], {
    formatVersion: 1,
    time: times[firstText],
    seq: 2,
    product: "chatgpt",
    user: "unknown",
    type: "response",
    threadId,
    text: "OK2",
    complete: true,
  });
  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
});

test("each line names the email from GET /backend-api/me, and keeps nothing else from it", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAccount("m1", "me.response.json");

  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  harness.stream("r1", completeAnswer);

  assert.deepEqual(
    harness.sink.records.map((record) => record.user),
    ["alex@example.com", "alex@example.com"],
  );
  assert.doesNotMatch(JSON.stringify(harness.sink.records), /Alex Example|5555550100|user-FAKE/);
});

test("the user is unknown before GET /backend-api/me, and when the account has no email", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);
  harness.sendAccount("m1", "me.response.json");
  harness.sendAccount("m2", "me-signed-out.response.json");

  harness.sendPrompt("r2", followUp);

  assert.deepEqual(
    harness.sink.records.map((record) => record.user),
    ["unknown", "unknown"],
  );
});

test("a GET /backend-api/me body with no email field, for example a 429 body, does not change the user", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAccount("m1", "me.response.json");
  harness.feed.request("m2", "GET", accountPath);
  harness.feed.response("m2", 429, "application/json");
  harness.feed.data("m2", '{"detail":"Too many requests"}');
  harness.feed.finished("m2");

  harness.sendPrompt("r1", followUp);

  assert.deepEqual(
    harness.sink.records.map((record) => record.user),
    ["alex@example.com"],
  );
});

test("seq follows the order of the events, also for a prompt line that waits for its conversation ID", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("new", newChat);
  harness.sendPrompt("next", followUp);
  harness.feed.response("new");

  harness.stream("new", completeAnswer.slice(0, 2));

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq, "text" in record ? record.text : undefined]),
    [
      ["prompt", 2, "Lucidio capture test 2. Reply with exactly: OK2"],
      ["prompt", 1, "Lucidio capture test 1. Reply with exactly: OK"],
    ],
  );
});

test("the lines never contain the resume token of the answer stream", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", newChat);
  harness.feed.response("r1");

  harness.stream("r1", completeAnswer);

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  assert.doesNotMatch(JSON.stringify(harness.sink.records), /FAKE\.RESUME\.TOKEN/);
});

test("the answer is the assistant message on the final channel, not a tool message or the reasoning", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", "conversation-web-search.request.json");
  harness.feed.response("r1");

  harness.stream("r1", ChatGptFixtures.events("conversation-web-search.response.sse"));

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  const [prompt, response] = harness.sink.records;
  assert.equal(
    prompt?.type === "prompt" && prompt.text,
    "@Web search Lucidio capture test 6. Search the web for the current weather in Paris and reply in one short sentence.",
  );
  assert.equal(response?.type === "response" && response.text, "Paris, France, is currently cloudy with a temperature of 45°F (7°C).");
});

test("reads the answer stream in pieces of 3 characters, with LF, CRLF or CR line ends", () => {
  for (const lineEnd of ["\n", "\r\n", "\r"]) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", newChat);
    harness.feed.response("r1");
    const stream = completeAnswer.join("").replaceAll("\n", lineEnd);

    for (let start = 0; start < stream.length; start += 3) harness.feed.data("r1", stream.slice(start, start + 3));

    assert.deepEqual(
      harness.sink.records.map((record) => [record.type, record.seq, "threadId" in record ? record.threadId : undefined]),
      [
        ["prompt", 1, threadId],
        ["response", 2, threadId],
      ],
    );
    assert.equal(harness.sink.records[1]?.type === "response" && harness.sink.records[1].text, "OK2");
  }
});

test("a new conversation whose request ends before the conversation ID has the thread new: and the message ID", () => {
  for (const end of ["failed", "finished"] as const) {
    const harness = new ChatGptReaderHarness();
    const sent = harness.sendPrompt("r1", newChat);
    if (end === "failed") harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");
    else {
      harness.feed.response("r1", 401, "application/json");
      harness.feed.data("r1", '{"detail":"Unauthorized"}');
      harness.feed.finished("r1");
    }

    assert.deepEqual(harness.sink.records, [
      {
        formatVersion: 1,
        time: sent,
        seq: 1,
        product: "chatgpt",
        user: "unknown",
        type: "prompt",
        threadId: "new:22222222-2222-4222-8222-222222222201",
        messageId: "22222222-2222-4222-8222-222222222201",
        model: "gpt-6-2",
        text: "Lucidio capture test 1. Reply with exactly: OK",
      },
    ]);
  }
});

test("a new answer to the same prompt gives a prompt line with no message ID and no text", () => {
  const harness = new ChatGptReaderHarness();

  const sent = harness.sendPrompt("r1", "conversation-retry.request.json");

  assert.deepEqual(harness.sink.records, [
    { formatVersion: 1, time: sent, seq: 1, product: "chatgpt", user: "unknown", type: "prompt", threadId, model: "gpt-6-2" },
  ]);
});

test("reads the WebSockets of the host of the AI product and of its subdomains, and no others", () => {
  const { reader } = new ChatGptReaderHarness();

  for (const url of ["wss://ws.chatgpt.com/ws/user/user-FAKE", "wss://chatgpt.com/ws", "ws://chatgpt.com/ws"]) {
    assert.equal(reader.readsSocket(url), true, url);
  }
  const others = ["wss://chatgpt.com.example.net/ws", "wss://notchatgpt.com/ws", "wss://other.example/ws", "https://ws.chatgpt.com/ws", "not an address"];
  for (const url of others) assert.equal(reader.readsSocket(url), false, url);
});

test("after a hand-off, the prompt line has the conversation ID of the stream, and the answer comes from the WebSocket", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendHandoff("r1");
  assert.deepEqual(harness.sink.types(), ["prompt"]);

  const times = harness.receiveFrames(handoffFrames);

  const [prompt, response, ...others] = harness.sink.records;
  assert.deepEqual(
    [prompt?.type, prompt?.time, prompt?.seq, prompt?.type === "prompt" && prompt.threadId, prompt?.type === "prompt" && prompt.text],
    ["prompt", sent, 1, threadId, "Lucidio capture test 1. Reply with exactly: OK"],
  );
  assert.deepEqual(response, { ...handoffAnswer, time: times[firstTextFrame], seq: 2 });
  assert.deepEqual(others, []);
});

test("after a hand-off, the response line has the time of the frame with the first text, and seq in the order of the events", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendHandoff("r1");
  const next = harness.sendPrompt("r2", followUp);

  const times = harness.receiveFrames(handoffFrames);

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq, record.time]),
    [
      ["prompt", 1, sent],
      ["prompt", 2, next],
      ["response", 3, times[firstTextFrame]],
    ],
  );
});

test("after a hand-off, a frame that comes twice does not change the answer", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1");

  const times = harness.receiveFrames(handoffFrames.flatMap((frame) => [frame, frame]));

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  assert.deepEqual(harness.sink.records[1], { ...handoffAnswer, time: times[2 * firstTextFrame], seq: 2 });
});

test("after a hand-off, the reader reads the catch-up items of the subscribe reply first, also when they have the start of the answer", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1");
  // The reply has each item up to the first text of the answer, as when the page subscribes late.
  const frames = ChatGptReaderHarness.subscribeLate(handoffFrames, firstTextFrame + 1);

  const times = harness.receiveFrames(frames);

  assert.deepEqual(harness.sink.records[1], { ...handoffAnswer, time: times[0], seq: 2 });
});

test("after a hand-off, the reader ignores heartbeats, replies, other topics and frames that are not a JSON array of messages", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1");
  const append = 'event: delta\ndata: {"o":"patch","v":[{"p":"/message/content/parts/0","o":"append","v":" and more"}]}\n\n';
  const ignored = [
    ChatGptReaderHarness.topicFrame("conversation-turn-55555555-5555-4555-8555-555555555555", { type: "stream-item", encoded_item: append, stream_item_id: "item-of-another-topic" }),
    ChatGptReaderHarness.topicFrame(handoffTopic, { type: "heartbeat" }),
    JSON.stringify([{ id: 4, type: "reply", reply: { type: "presence" } }]),
    "not JSON",
    JSON.stringify({ type: "message", topic_id: handoffTopic }),
    JSON.stringify([1, null, "text", []]),
  ];

  harness.receiveFrames([...handoffFrames.slice(0, firstTextFrame + 1), ...ignored, ...handoffFrames.slice(firstTextFrame + 1)]);

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  assert.equal(harness.sink.records[1]?.type === "response" && harness.sink.records[1].text, "OK");
});

test("a stream item of a topic with no hand-off gives no line", () => {
  const harness = new ChatGptReaderHarness();

  harness.receiveFrames(handoffFrames);

  assert.deepEqual(harness.sink.records, []);
});

test("a stopped answer in the conversation stream gives a response line with the text so far, not complete, and a user-stopped error line", () => {
  const harness = new ChatGptReaderHarness();
  const times = harness.sendAnswer("r1", followUp, stoppedAnswer);
  // As ChatGPT's Stop button: the page aborts the answer stream, and then sends the stop request.
  harness.feed.failed("r1", "net::ERR_ABORTED");

  const stopped = harness.sendStop("s1");

  const text = "The Last Light of Blackwater Point\n\nFor thirty-seven years, the keeper had kept the lighthouse";
  assert.deepEqual(harness.sink.records.slice(1), [
    { ...base, time: times[stoppedFirstText], seq: 2, type: "response", threadId, text, complete: false },
    { ...userStopped(stopped, threadId), seq: 3 },
  ]);
  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, threadId],
    ["response", 2, threadId],
    ["error", 3, threadId],
  ]);
});

test("a stopped answer after a hand-off gives the same lines: the stop request comes before the last item of the topic", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1", "conversation-handoff-stopped.response.sse");
  const times = harness.receiveFrames(stoppedHandoffFrames.slice(0, interruptedFrame));

  const stopped = harness.sendStop("s1", stoppedHandoffThread);
  // The stop does not end the answer. The last item of the topic ends it.
  assert.deepEqual(harness.sink.types(), ["prompt", "error"]);
  harness.receiveFrames(stoppedHandoffFrames.slice(interruptedFrame));

  const [, error, response, ...others] = harness.sink.records;
  assert.deepEqual(error, { ...userStopped(stopped, stoppedHandoffThread), seq: 3 });
  assert.ok(response?.type === "response", "The third line is not a response line");
  const { text, ...fields } = response;
  assert.deepEqual(fields, { ...base, time: times[stoppedHandoffFirstText], seq: 2, type: "response", threadId: stoppedHandoffThread, complete: false });
  // All of the text so far: the 1,186 characters of the sample.
  assert.equal(text.length, 1186);
  assert.ok(text.startsWith(':::writing{variant="standard" id="71382" title="The Last Watch"}\nOn his last evening'), text.slice(0, 80));
  assert.ok(text.endsWith("Arthur identified"), text.slice(-40));
  assert.deepEqual(others, []);
  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, stoppedHandoffThread],
    ["response", 2, stoppedHandoffThread],
    ["error", 3, stoppedHandoffThread],
  ]);
});

test("a stop request after the end of a complete answer gives no error line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAnswer("r1", followUp, "conversation-complete.response.sse");
  // The page aborts the request after [DONE]. This is not an end with no completion.
  harness.feed.failed("r1", "net::ERR_ABORTED");

  harness.sendStop("s1");

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.type === "response" && record.complete]),
    [
      ["prompt", false],
      ["response", true],
    ],
  );
});

test("a stop request for a conversation with no known answer gives no line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendStop("s1");
  harness.sendAnswer("r1", followUp, stoppedAnswer);

  harness.sendStop("s2", "99999999-9999-4999-8999-999999999999");

  assert.deepEqual(harness.sink.types(), ["prompt"]);
});

test("a second stop request for the same answer gives no second error line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAnswer("r1", followUp, stoppedAnswer);
  const stopped = harness.sendStop("s1");
  harness.feed.failed("r1", "net::ERR_ABORTED");

  harness.sendStop("s2");

  assert.deepEqual(harness.sink.types(), ["prompt", "error", "response"]);
  assert.deepEqual(harness.sink.records[1], { ...userStopped(stopped, threadId), seq: 3 });
});

test("an answer whose request fails with no stop request, as when the employee reloads the page, gives a response line that is not complete, and no error line", () => {
  const harness = new ChatGptReaderHarness();
  const times = harness.sendAnswer("r1", followUp, stoppedAnswer);

  harness.feed.failed("r1", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
  const response = harness.sink.records[1];
  assert.deepEqual(response?.type === "response" && [response.time, response.seq, response.complete], [times[stoppedFirstText], 2, false]);
});

test("an answer with no text yet that ends with no completion gives a response line with no text, at the time of the end", () => {
  const harness = new ChatGptReaderHarness();
  const events = ChatGptFixtures.events(stoppedAnswer);
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  harness.stream("r1", events.slice(0, stoppedFirstText));

  const failed = harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(harness.sink.records[1], { ...base, time: failed, seq: 2, type: "response", threadId, text: "", complete: false });
});

test("a request that ends before the answer message comes gives no response line", () => {
  const harness = new ChatGptReaderHarness();
  const events = ChatGptFixtures.events(stoppedAnswer);
  const answerMessage = events.findIndex((event) => event.includes('"channel":"final"'));
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  harness.stream("r1", events.slice(0, answerMessage));

  harness.feed.failed("r1", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.types(), ["prompt"]);
});

test("after a hand-off, the done message of the topic with no message_stream_complete ends the answer with no completion", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1");

  const times = harness.receiveFrames(handoffFrames.filter((frame) => !frame.includes('\\"message_stream_complete\\"')));

  assert.deepEqual(harness.sink.records[1], { ...handoffAnswer, time: times[firstTextFrame], seq: 2, complete: false });
  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
});
