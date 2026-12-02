import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";

const { product, conversationPath, accountPath } = ChatGptReaderHarness;
const threadId = "11111111-1111-4111-8111-111111111111";
const newChat = "conversation-new-chat.request.json";
const followUp = "conversation-follow-up.request.json";
const completeAnswer = ChatGptFixtures.events("conversation-complete.response.sse");

test("reads only the conversation request and the account request of the AI product", () => {
  const { reader } = new ChatGptReaderHarness();

  assert.equal(reader.reads("POST", `${product.origin}${conversationPath}`), true);
  assert.equal(reader.reads("GET", `${product.origin}${accountPath}`), true);
  assert.equal(reader.reads("GET", `${product.origin}${conversationPath}`), false);
  assert.equal(reader.reads("POST", `https://other.example${conversationPath}`), false);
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

test("reads the answer stream in pieces of any size, with any line end", () => {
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
