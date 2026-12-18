import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptStreamEvents } from "../fixtures/chatgpt/chatgpt-stream-events.ts";
import { ChatGptSubagentMarkers } from "../fixtures/chatgpt/chatgpt-subagent-markers.ts";
import { ChatGptGapLines } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ExportedLines } from "../fixtures/exported-lines.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

const { product, handoffTopic, reservationFlow, createFlow } = ChatGptReaderHarness;
const { conversationPath, accountPath, stopPath } = ChatBackend;
const { data, delta } = ChatGptStreamEvents;
const threadId = "11111111-1111-4111-8111-111111111111";
const newChat = "conversation-new-chat.request.json";
const followUp = "conversation-follow-up.request.json";
const completeAnswer = ChatGptFixtures.events("conversation-complete.response.sse");
const handoffFrames = ChatGptFixtures.frames("conversation-handoff.frames.json");
/** The frame with the first text of the answer after the hand-off: the append of "OK". */
const firstTextFrame = handoffFrames.findIndex((frame) => frame.includes("/message/content/parts/0"));
/** The frame that adds the recap of the scratch pad before the answer after the hand-off. */
const recapFrame = handoffFrames.findIndex((frame) => frame.includes("reasoning_recap"));

/** The fields of each line that the reader writes in these tests. */
const base = { formatVersion: 2, product: "chatgpt-webapp", source: "browser", user: "unknown" } as const;
/** The response line of the answer in conversation-handoff.frames.json, with no time and no seq. */
const handoffAnswer = { ...base, type: "response", threadId, text: "OK", complete: true };
/** The thinking line of the recap in conversation-handoff.frames.json, with no time and no seq. */
const handoffRecap = { ...base, type: "thinking", threadId, kind: "recap", text: "Worked for a few seconds" };

/** The answer stream of conversation-stopped.response.sse, which stops with no message_stream_complete, in thread `threadId`. */
const stoppedAnswer = "conversation-stopped.response.sse";
/** The event of conversation-stopped.response.sse with the first text of the answer. */
const stoppedFirstText = ChatGptFixtures.events(stoppedAnswer).findIndex((event) => event.includes("The Last Light"));
/** The conversation of conversation-handoff-stopped.response.sse, a new chat. */
const stoppedHandoffThread = "11111111-1111-4111-8111-111111111112";
const stoppedHandoffTopic = "conversation-turn-33333333-3333-4333-8333-333333333302";
const stoppedHandoffFrames = ChatGptFixtures.frames("conversation-handoff-stopped.frames.json");
/** The frame with the first text of the stopped answer after the hand-off. */
const stoppedHandoffFirstText = stoppedHandoffFrames.findIndex((frame) => frame.includes(":::writing"));
/** The frame with the last stream item of the stopped answer after the hand-off: finish_details of the type interrupted. */
const interruptedFrame = stoppedHandoffFrames.findIndex((frame) => frame.includes("interrupted"));
/** The thread of the subagent in conversation-handoff-stopped.frames.json. */
const stoppedHandoffSubagent = "44444444-4444-4444-8444-000000000133";
/**
 * The types of the lines of conversation-handoff-stopped.frames.json before
 * its response line: a note and 10 thoughts, the lines of the start and the
 * end of a subagent, 2 thoughts and a recap.
 */
const stoppedHandoffLines = [...Array<string>(11).fill("thinking"), "tool-call", "gap", "tool-response", ...Array<string>(3).fill("thinking")];
/** The type, the seq and the thread of each line of `stoppedHandoffLines`. The gap line is in the thread of the subagent. */
const stoppedHandoffLinesInLogOrder = stoppedHandoffLines.map((type, index) => [type, index + 2, type === "gap" ? stoppedHandoffSubagent : stoppedHandoffThread]);
/** The endpoints of the conversation request, the stop request and the account request. */
const conversationEndpoint = `POST ${product.origin}${conversationPath}`;
const stopEndpoint = `POST ${product.origin}${stopPath}`;
const accountEndpoint = `GET ${product.origin}${accountPath}`;
/** The browser's error texts of a connection that fails after the answer stream started: a reset, and a response body that the connection cut. */
const lateFailures = ["net::ERR_CONNECTION_RESET", "net::ERR_INCOMPLETE_CHUNKED_ENCODING"];
/** The user-stopped error line of a stop at `time`, with no seq. */
const userStopped = (time: string | undefined, thread: string) => ({
  ...base,
  time,
  type: "error",
  threadId: thread,
  category: "user-stopped",
  endpoint: conversationEndpoint,
});

/** The fields of the file-upload line of the create flow of the fixtures, with no time and no seq. */
const createdFile = { ...base, type: "file-upload", fileId: "file_00000000000040008000000000000001", name: "expenses.csv", sizeBytes: 2048, mediaType: "text/csv" };
/** The fields of the file-upload line of the reservation flow of the fixtures, with no time and no seq. */
const reservedFile = { ...base, type: "file-upload", fileId: ChatGptReaderHarness.reservedFileId, name: "minutes.txt", sizeBytes: 5625, mediaType: "text/plain" };

/** A next prompt in the thread `threadId` that names two files: minutes.txt of the reservation flow, and expenses.csv of the create flow. */
const twoAttachments = "conversation-with-two-attachments.request.json";
/** The message ID of the prompt of conversation-with-two-attachments.request.json. */
const attachingMessage = "22222222-2222-4222-8222-222222222203";
/** The body of conversation-with-two-attachments.request.json, with the fields that the tests change. */
const attachingRequest = JSON.parse(ChatGptFixtures.text(twoAttachments)) as { readonly messages: readonly [{ readonly metadata: { readonly attachments: readonly object[] } }] };
/** The files of conversation-with-two-attachments.request.json, as the request names them. */
const [minutesAttachment = {}, expensesAttachment = {}] = attachingRequest.messages[0].metadata.attachments;

/**
 * The body of conversation-with-two-attachments.request.json with these
 * items in messages[0].metadata.attachments, and with these other fields of
 * messages[0] changed. A field with the value undefined is removed.
 */
function withAttachments(attachments: readonly unknown[], fields: object = {}): string {
  const [message] = attachingRequest.messages;
  return JSON.stringify({ ...attachingRequest, messages: [{ ...message, ...fields, metadata: { ...message.metadata, attachments } }] });
}

/** The type, the seq, the time and the thread ID of each line, in the order in which the reader wrote the lines. */
function inWriteOrder(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.records.map((record) => [record.type, record.seq, record.time, "threadId" in record ? record.threadId : undefined]);
}

/** A next prompt in the thread `threadId` with an image, screenshot.png, and then a text. */
const imagePrompt = "conversation-with-image.request.json";
/** The message ID of the prompt of conversation-with-image.request.json. */
const imageMessage = "22222222-2222-4222-8222-222222222214";
/** The body of conversation-with-image.request.json, with the field that the tests change. */
const imageRequest = JSON.parse(ChatGptFixtures.text(imagePrompt)) as { readonly messages: readonly [{ readonly content: { readonly parts: readonly unknown[] } }] };
/** The first part of conversation-with-image.request.json: the object that points to the image. It is not a text. */
const [imagePart] = imageRequest.messages[0].content.parts;

/** The body of conversation-with-image.request.json with these items in messages[0].content.parts. */
function withParts(parts: readonly unknown[]): string {
  const [message] = imageRequest.messages;
  return JSON.stringify({ ...imageRequest, messages: [{ ...message, content: { ...message.content, parts } }] });
}

/** The event that adds this message to a stream of the thread `threadId`. */
const add = (message: object) => delta({ p: "", o: "add", v: { message, conversation_id: threadId } });
/** The event that adds this message to a stream, with no conversation ID. */
const addWithNoThread = (message: object) => delta({ p: "", o: "add", v: { message } });
/** A finished note of the scratch pad: an assistant message on the commentary channel to all. */
const searchNote = { author: { role: "assistant" }, recipient: "all", channel: "commentary", status: "finished_successfully", content: { content_type: "text", parts: ["I'll search the web."] } };
/** A finished tool call to web.run, with no text. */
const searchCall = { author: { role: "assistant" }, recipient: "web.run", status: "finished_successfully", content: { content_type: "text", parts: [""] } };
/** The answer message: an assistant message on the final channel, with no text yet. */
const answerMessage = { author: { role: "assistant" }, recipient: "all", channel: "final", status: "in_progress", content: { content_type: "text", parts: [""] } };
/** The event that appends text to the last message. */
const appendText = (text: string) => delta({ p: "/message/content/parts/0", o: "append", v: text });
const streamComplete = data({ type: "message_stream_complete", conversation_id: threadId });
/** A thought of a thoughts message, in the form of the fixtures. */
const thought = (summary: string, finished = false) => ({ summary, content: summary, chunks: [], finished });
/** A thoughts message with these thoughts, which is not finished. */
const thoughtsMessage = (...thoughts: object[]) => ({
  author: { role: "assistant" },
  recipient: "all",
  channel: null,
  status: "in_progress",
  content: { content_type: "thoughts", thoughts },
});

/** The type, the seq and the thread ID of each line, in the order of the log: by time, and then by seq. */
function inLogOrder(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.inLogOrder().map((record) => [record.type, record.seq, "threadId" in record ? record.threadId : undefined]);
}

test("reads both bodies of the conversation request, only the request body of the stop request and only the response body of the account request, and no other of these addresses", () => {
  const { reader } = new ChatGptReaderHarness();

  assert.deepEqual(reader.reads("POST", `${product.origin}${conversationPath}`), { requestBody: true, responseBody: true });
  assert.deepEqual(reader.reads("POST", `${product.origin}${stopPath}`), { requestBody: true, responseBody: false });
  assert.deepEqual(reader.reads("GET", `${product.origin}${accountPath}`), { requestBody: false, responseBody: true });
  assert.equal(reader.reads("GET", `${product.origin}${conversationPath}`), undefined);
  assert.equal(reader.reads("GET", `${product.origin}${stopPath}`), undefined);
  assert.equal(reader.reads("POST", `https://other.example${conversationPath}`), undefined);
  assert.equal(reader.reads("POST", `https://other.example${stopPath}`), undefined);
  assert.equal(reader.reads("GET", `${product.origin}/api/auth/session`), undefined);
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
      formatVersion: 2,
      time: sent,
      seq: 1,
      product: "chatgpt-webapp",
      source: "browser",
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
      formatVersion: 2,
      time: sent,
      seq: 1,
      product: "chatgpt-webapp",
      source: "browser",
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
    formatVersion: 2,
    time: times[firstText],
    seq: 2,
    product: "chatgpt-webapp",
    source: "browser",
    user: "unknown",
    type: "response",
    threadId,
    text: "OK2",
    complete: true,
  });
  assert.deepEqual(harness.sink.types(), ["prompt", "response"]);
});

test("each line of the reader has the product chatgpt-webapp and the format version 2", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");

  harness.stream("r1", completeAnswer);

  const stamps = harness.sink.records.map(({ type, product, formatVersion }) => ({ type, product, formatVersion }));
  assert.deepEqual(stamps, [
    { type: "prompt", product: "chatgpt-webapp", formatVersion: 2 },
    { type: "response", product: "chatgpt-webapp", formatVersion: 2 },
  ]);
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

test("a 304 Not Modified of GET /backend-api/me with a body still gives the email: 304 is not a redirect", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAccount("m1", "me.response.json", 304);

  harness.sendPrompt("r1", followUp);

  assert.deepEqual(
    harness.sink.records.map((record) => record.user),
    ["alex@example.com"],
  );
});

test("a GET /backend-api/me body with no email field does not change the user", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAccount("m1", "me.response.json");
  harness.feed.request("m2", "GET", accountPath);
  harness.feed.response("m2", 200, "application/json");
  harness.feed.data("m2", '{"detail":"No account"}');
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

test("each line takes its seq from the counter of the app, so a seq that another part of the app took is on no line of the reader", () => {
  const harness = new ChatGptReaderHarness();
  // Another part of the app, for example the event log, takes a seq before the prompt, and one before the first text of the answer.
  harness.sequence.next();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  harness.sequence.next();

  harness.stream("r1", completeAnswer);

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq]),
    [
      ["prompt", 2],
      ["response", 4],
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

test("a web search gives a tool-call line, a tool-response line for each tool message, and the response line of the final answer", () => {
  const harness = new ChatGptReaderHarness();
  const events = ChatGptFixtures.events("conversation-web-search.response.sse");
  const sent = harness.sendPrompt("r1", "conversation-web-search.request.json");
  harness.feed.response("r1");

  const times = harness.stream("r1", events);

  const call = events.findIndex((event) => event.includes('"recipient":"web.run"'));
  const [emptyResponse, result] = [events.findIndex((event) => event.includes('"name":"web.run"')), events.findLastIndex((event) => event.includes('"name":"web.run"'))];
  const [thoughts, recap] = [events.findIndex((event) => event.includes('"content_type":"thoughts"')), events.findIndex((event) => event.includes('"content_type":"reasoning_recap"'))];
  const firstText = events.findIndex((event) => event.includes('"v":"Paris, France,"'));
  const tool = { ...base, threadId, tool: "web.run" };
  assert.deepEqual(harness.sink.records, [
    {
      ...base,
      time: sent,
      seq: 1,
      type: "prompt",
      threadId,
      messageId: "22222222-2222-4222-8222-222222222206",
      model: "gpt-6-2",
      text: "@Web search Lucidio capture test 6. Search the web for the current weather in Paris and reply in one short sentence.",
    },
    // ChatGPT sends no input for the web search, and the first tool message has no text.
    { ...tool, time: times[call], seq: 2, type: "tool-call" },
    { ...tool, time: times[emptyResponse], seq: 3, type: "tool-response" },
    {
      ...tool,
      time: times[result],
      seq: 4,
      type: "tool-response",
      output: 'genui_run result of <WeatherLiveSource location "Paris, France" />:\n\nParis, France: cloudy, 7 °C (45 °F).Source: example weather service.',
    },
    // The scratch pad: the summary of the thought, not its content, and the recap.
    { ...base, time: times[thoughts], seq: 5, type: "thinking", threadId, kind: "thought", text: "Weather" },
    { ...base, time: times[recap], seq: 6, type: "thinking", threadId, kind: "recap", text: "Thought for 1s" },
    // The answer is the assistant message on the final channel, not a tool message or the reasoning.
    { ...base, time: times[firstText], seq: 7, type: "response", threadId, text: "Paris, France, is currently cloudy with a temperature of 45°F (7°C).", complete: true },
  ]);
  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, threadId],
    ["tool-call", 2, threadId],
    ["tool-response", 3, threadId],
    ["tool-response", 4, threadId],
    ["thinking", 5, threadId],
    ["thinking", 6, threadId],
    ["response", 7, threadId],
  ]);
});

test("a web search with its search in metadata gives the queries and a readable list of the results as outputs, and each citation of the answer names a result", () => {
  const harness = new ChatGptReaderHarness();

  harness.sendAnswer("r1", newChat, "conversation-web-search-results.response.sse");

  const outputs = harness.sink.records.flatMap((record) => (record.type === "tool-response" ? [record.output] : []));
  assert.equal(outputs.length, 2);
  const [queries, results = ""] = outputs;
  assert.equal(queries, "Paris France weather December 3 2026 today forecast");
  const lines = results.split("\n");
  assert.equal(lines.length, 11);
  for (const line of lines) assert.match(line, /^\[turn\d+[a-z_]+\d+\] (.+ — )?https?:\/\/\S+$/u);
  const answer = harness.sink.records.find((record) => record.type === "response");
  const cited = [...(answer?.type === "response" ? (answer.text ?? "") : "").matchAll(/\[cite: ([^\]]+)\]/gu)].flatMap((match) => (match[1] ?? "").split(", "));
  assert.ok(cited.length > 0, "The answer has no readable citation");
  for (const reference of cited) assert.ok(lines.some((line) => line.startsWith(`[${reference}]`)), `No result has the reference ${reference}`);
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
  for (const end of ["aborted", "finished"] as const) {
    const harness = new ChatGptReaderHarness();
    const sent = harness.sendPrompt("r1", newChat);
    // A failed request ends too, but it also gives an error line: see the tests of failed requests.
    let finished: string | undefined;
    if (end === "aborted") harness.feed.failed("r1", "net::ERR_ABORTED");
    else {
      harness.feed.response("r1");
      finished = harness.feed.finished("r1");
    }

    const thread = "new:22222222-2222-4222-8222-222222222201";
    // An answer that ends with no answer message is a gap (plan, rule 13). An abort is not a gap.
    const gap = {
      ...base,
      time: finished,
      seq: 2,
      type: "gap",
      reason: "unreadable-response",
      message: "The answer stream has no answer message, no tool message and no subagent marker.",
      threadId: thread,
      endpoint: conversationEndpoint,
    };
    assert.deepEqual(harness.sink.records, [
      {
        formatVersion: 2,
        time: sent,
        seq: 1,
        product: "chatgpt-webapp",
        source: "browser",
        user: "unknown",
        type: "prompt",
        threadId: thread,
        messageId: "22222222-2222-4222-8222-222222222201",
        model: "gpt-6-2",
        text: "Lucidio capture test 1. Reply with exactly: OK",
      },
      ...(end === "finished" ? [gap] : []),
    ]);
  }
});

test("a new answer to the same prompt gives a prompt line with no message ID and no text", () => {
  const harness = new ChatGptReaderHarness();

  const sent = harness.sendPrompt("r1", "conversation-retry.request.json");

  assert.deepEqual(harness.sink.records, [
    { formatVersion: 2, time: sent, seq: 1, product: "chatgpt-webapp", source: "browser", user: "unknown", type: "prompt", threadId, model: "gpt-6-2" },
  ]);
});

test("a prompt with an image gives a prompt line with its text, and an attachment line that lists the image with its file ID", () => {
  const harness = new ChatGptReaderHarness();

  const sent = harness.sendPrompt("r1", imagePrompt);

  const image = { name: "screenshot.png", fileId: "file_00000000000040008000000000000003" };
  assert.deepEqual(harness.sink.records, [
    { ...base, time: sent, seq: 1, type: "prompt", threadId, messageId: imageMessage, model: "gpt-6-2", text: "What does this screenshot show?" },
    { ...base, time: sent, seq: 2, type: "attachment", threadId, messageId: imageMessage, files: [image] },
  ]);
});

test("the text of a prompt is the parts that are a text, joined in order with nothing between them, and a prompt with no part that is a text has no text", () => {
  // The prompt line of conversation-with-image.request.json, with no text, no time and no seq.
  const prompt = { ...base, type: "prompt", threadId, messageId: imageMessage, model: "gpt-6-2" };
  const cases = {
    "no part": { parts: [], line: prompt },
    "only an image": { parts: [imagePart], line: prompt },
    "an image and two texts": { parts: [imagePart, "What does ", "this show?"], line: { ...prompt, text: "What does this show?" } },
    "an image and an empty text": { parts: [imagePart, ""], line: { ...prompt, text: "" } },
    "one text": { parts: ["What does this show?"], line: { ...prompt, text: "What does this show?" } },
  };
  for (const [name, { parts, line }] of Object.entries(cases)) {
    const harness = new ChatGptReaderHarness();

    const sent = harness.feed.request("r1", "POST", conversationPath, withParts(parts));

    assert.deepEqual(harness.sink.records[0], { ...line, time: sent, seq: 1 }, name);
  }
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

  const [prompt, recap, response, ...others] = harness.sink.records;
  assert.deepEqual(
    [prompt?.type, prompt?.time, prompt?.seq, prompt?.type === "prompt" && prompt.threadId, prompt?.type === "prompt" && prompt.text],
    ["prompt", sent, 1, threadId, "Lucidio capture test 1. Reply with exactly: OK"],
  );
  assert.deepEqual(recap, { ...handoffRecap, time: times[recapFrame], seq: 2 });
  assert.deepEqual(response, { ...handoffAnswer, time: times[firstTextFrame], seq: 3 });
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
      ["thinking", 3, times[recapFrame]],
      ["response", 4, times[firstTextFrame]],
    ],
  );
});

test("after a hand-off, a frame that comes twice does not change the answer", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1");

  const times = harness.receiveFrames(handoffFrames.flatMap((frame) => [frame, frame]));

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
  assert.deepEqual(harness.sink.records[2], { ...handoffAnswer, time: times[2 * firstTextFrame], seq: 3 });
});

test("after a hand-off, the reader reads the catch-up items of the subscribe reply first, also when they have the start of the answer", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1");
  // The reply has each item up to the first text of the answer, as when the page subscribes late.
  const frames = ChatGptReaderHarness.subscribeLate(handoffFrames, firstTextFrame + 1);

  const times = harness.receiveFrames(frames);

  assert.deepEqual(harness.sink.records[2], { ...handoffAnswer, time: times[0], seq: 3 });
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

  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
  assert.equal(harness.sink.records[2]?.type === "response" && harness.sink.records[2].text, "OK");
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
  assert.deepEqual(harness.sink.types(), ["prompt", ...stoppedHandoffLines, "error"]);
  harness.receiveFrames(stoppedHandoffFrames.slice(interruptedFrame));

  // The scratch pad and the subagent came before the answer. Other tests check their lines.
  const [error, response, ...others] = harness.sink.records.slice(1 + stoppedHandoffLines.length);
  assert.deepEqual(error, { ...userStopped(stopped, stoppedHandoffThread), seq: 20 });
  assert.ok(response?.type === "response", "The line after the error line is not a response line");
  const { text, ...fields } = response;
  assert.ok(text !== undefined, "The response line has no text");
  assert.deepEqual(fields, { ...base, time: times[stoppedHandoffFirstText], seq: 19, type: "response", threadId: stoppedHandoffThread, complete: false });
  // All of the text so far: the 1,186 characters of the sample.
  assert.equal(text.length, 1186);
  assert.ok(text.startsWith(':::writing{variant="standard" id="71382" title="The Last Watch"}\nOn his last evening'), text.slice(0, 80));
  assert.ok(text.endsWith("Arthur identified"), text.slice(-40));
  assert.deepEqual(others, []);
  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, stoppedHandoffThread],
    ...stoppedHandoffLinesInLogOrder,
    ["response", 19, stoppedHandoffThread],
    ["error", 20, stoppedHandoffThread],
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
  // With no resume, the end is the failure (ticket T34).
  harness.feed.captureStopped("quit");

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

  assert.deepEqual(harness.sink.records[2], { ...handoffAnswer, time: times[firstTextFrame], seq: 3, complete: false });
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response"]);
});

test("an HTTP error of the conversation request gives an error line at the time of the status, with the category of the status, the HTTP status and the thread ID of the prompt", () => {
  const categories: readonly (readonly [number, string])[] = [
    [400, "other"],
    [401, "auth"],
    [403, "auth"],
    [404, "other"],
    [429, "rate-limit"],
    [499, "other"],
    [500, "server"],
    [503, "server"],
    [599, "server"],
  ];
  for (const [status, category] of categories) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", followUp);

    const refused = harness.feed.response("r1", status, "application/json");
    harness.feed.finished("r1");

    assert.deepEqual(
      harness.sink.records.slice(1),
      [{ ...base, time: refused, seq: 2, type: "error", threadId, category, endpoint: conversationEndpoint, httpStatus: status }],
      `HTTP ${status}`,
    );
  }
});

test("a status below 400 or above 599 is not an error", () => {
  // A status from 300 to 399 that is not a redirect is a normal response. For the redirects, see test/unit/chatgpt-gap-lines-redirects.test.ts.
  for (const status of [200, 299, 300, 304, 399, 600]) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", followUp);
    harness.feed.response("r1", status);

    harness.stream("r1", completeAnswer);

    assert.deepEqual(harness.sink.types(), ["prompt", "response"], `HTTP ${status}`);
  }
});

test("an HTTP error ends the request: the reader does not read the body, and the prompt line and the error line of a new conversation have the thread new: and the message ID", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", newChat);
  const refused = harness.feed.response("r1", 500);

  // A body with the events of an answer, and the conversation ID.
  harness.stream("r1", completeAnswer);
  harness.feed.finished("r1");

  const thread = "new:22222222-2222-4222-8222-222222222201";
  assert.deepEqual(inLogOrder(harness), [
    ["prompt", 1, thread],
    ["error", 2, thread],
  ]);
  assert.deepEqual(harness.sink.records[1], { ...base, time: refused, seq: 2, type: "error", threadId: thread, category: "server", endpoint: conversationEndpoint, httpStatus: 500 });
});

test("a failed connection of the conversation request with no resume in 60 seconds gives a network error line with the browser's error text, after the response line of the answer so far", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAnswer("r1", followUp, stoppedAnswer);

  const failed = harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");
  // The answer waits for a resume (ticket T34). The first event after 60 seconds ends the wait.
  harness.feed.waitUntil(ChatGptGapLines.after(failed, 60_001));
  harness.feed.request("x1", "GET", "/backend-api/conversations");

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.type === "response" && record.complete]),
    [
      ["prompt", false],
      ["response", false],
      ["error", false],
    ],
  );
  assert.deepEqual(harness.sink.records[2], {
    ...base,
    time: failed,
    seq: 3,
    type: "error",
    threadId,
    category: "network",
    endpoint: conversationEndpoint,
    detail: "net::ERR_CONNECTION_RESET",
  });
});

test("a failed connection with no error text gives a network error line with no detail", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);

  const failed = harness.feed.failed("r1", "");

  assert.deepEqual(harness.sink.records[1], { ...base, time: failed, seq: 2, type: "error", threadId, category: "network", endpoint: conversationEndpoint });
});

test("the page's own abort of a request, with the error text net::ERR_ABORTED, is not an error", () => {
  const harness = new ChatGptReaderHarness();
  // The stop request, before the thread has an answer, and the account request.
  harness.feed.request("s1", "POST", stopPath, ChatGptFixtures.text("stop-conversation.request.json"));
  harness.feed.failed("s1", "net::ERR_ABORTED");
  harness.feed.request("m1", "GET", accountPath);
  harness.feed.failed("m1", "net::ERR_ABORTED");
  // After [DONE].
  harness.sendAnswer("r1", followUp, "conversation-complete.response.sse");
  harness.feed.failed("r1", "net::ERR_ABORTED");
  // At a reload, during an answer.
  harness.sendAnswer("r2", followUp, stoppedAnswer);
  harness.feed.failed("r2", "net::ERR_ABORTED");

  assert.deepEqual(harness.sink.types(), ["prompt", "response", "prompt", "response"]);
});

test("a failed connection after message_stream_complete gives no error line, because the answer is complete", () => {
  for (const errorText of lateFailures) {
    const harness = new ChatGptReaderHarness();
    // ChatGPT keeps the stream open after [DONE]. Here the connection fails before the page aborts the stream.
    harness.sendAnswer("r1", followUp, "conversation-complete.response.sse");

    harness.feed.failed("r1", errorText);

    assert.deepEqual(harness.sink.types(), ["prompt", "response"], errorText);
    const response = harness.sink.records[1];
    assert.equal(response?.type === "response" && response.complete, true, errorText);
  }
});

test("a failed connection after a hand-off gives no error line, because the answer continues on the WebSocket topic", () => {
  for (const errorText of lateFailures) {
    const harness = new ChatGptReaderHarness();
    harness.sendAnswer("r1", newChat, "conversation-handoff.response.sse");
    harness.feed.failed("r1", errorText);

    const times = harness.receiveFrames(handoffFrames);

    assert.deepEqual(
      harness.sink.records.slice(1),
      [
        { ...handoffRecap, time: times[recapFrame], seq: 2 },
        { ...handoffAnswer, time: times[firstTextFrame], seq: 3 },
      ],
      errorText,
    );
  }
});

test("a failed connection after a hand-off does not wait for a resume (ticket T34): it gives no error line, also 61 seconds later and at a stop of the capture", () => {
  for (const errorText of lateFailures) {
    const harness = new ChatGptReaderHarness();
    harness.sendAnswer("r1", newChat, "conversation-handoff.response.sse");
    const failed = harness.feed.failed("r1", errorText);
    harness.receiveFrames(handoffFrames);
    const lines = [...harness.sink.records];

    harness.feed.waitUntil(ChatGptGapLines.after(failed, 61_000));
    harness.feed.request("x1", "GET", "/backend-api/conversations");
    assert.deepEqual(harness.sink.records, lines, errorText);
    const stopped = harness.feed.captureStopped("crash");

    assert.deepEqual(harness.sink.records, [...lines, ...ChatGptGapLines.stopLines(stopped, 4, "crash")], errorText);
  }
});

test("a failed connection after finish_details of the type interrupted, with no message_stream_complete and no hand-off, gives an error line", () => {
  const harness = new ChatGptReaderHarness();
  const interrupted = { finish_details: { type: "interrupted", reason: "client_stopped" }, is_complete: true };
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  harness.stream("r1", [add(answerMessage), appendText("Once"), delta({ p: "", o: "patch", v: [{ p: "/message/metadata", o: "append", v: interrupted }] })]);

  harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.type === "response" ? record.complete : record.type === "error" && record.category]),
    [
      ["prompt", false],
      ["response", false],
      ["error", "network"],
    ],
  );
});

test("a failed connection of a new conversation writes the lines that wait for the conversation ID in the order of seq, with the thread new: and the message ID, and then the error line in the same thread", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.feed.request("r1", "POST", conversationPath, ChatGptFixtures.changed(twoAttachments, { conversation_id: undefined }));
  harness.feed.response("r1");
  const [noteAdded, callAdded, , firstText] = harness.stream("r1", [addWithNoThread(searchNote), addWithNoThread(searchCall), addWithNoThread(answerMessage), appendText("Paris")]);
  assert.deepEqual(harness.sink.types(), []);

  const failed = harness.feed.failed("r1", "net::ERR_CONNECTION_RESET");

  const thread = `new:${attachingMessage}`;
  assert.deepEqual(inWriteOrder(harness), [
    ["prompt", 1, sent, thread],
    ["attachment", 2, sent, thread],
    ["thinking", 3, noteAdded, thread],
    ["tool-call", 4, callAdded, thread],
    ["response", 5, firstText, thread],
    ["error", 6, failed, thread],
  ]);
  assert.deepEqual(harness.sink.records[5], { ...base, time: failed, seq: 6, type: "error", threadId: thread, category: "network", endpoint: conversationEndpoint, detail: "net::ERR_CONNECTION_RESET" });
});

test("a failed conversation request with a body that the reader cannot read gives its gap line and then its error line, with the thread ID of its conversation_id, if it has one", () => {
  for (const { body, links } of [
    { body: "{}", links: {} },
    { body: JSON.stringify({ conversation_id: threadId }), links: { threadId } },
  ]) {
    const harness = new ChatGptReaderHarness();
    const sent = harness.feed.request("r1", "POST", conversationPath, body);

    const refused = harness.feed.response("r1", 429, "application/json");

    assert.deepEqual(
      harness.sink.records,
      [
        { ...base, time: sent, seq: 1, type: "gap", reason: "unreadable-request", message: "The body has no messages.", ...links, endpoint: conversationEndpoint },
        { ...base, time: refused, seq: 2, type: "error", ...links, category: "rate-limit", endpoint: conversationEndpoint, httpStatus: 429 },
      ],
      body,
    );
  }
});

test("a failed stop request gives an error line with the thread ID of its conversation_id, after the user-stopped error line of the answer", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAnswer("r1", followUp, stoppedAnswer);
  harness.feed.failed("r1", "net::ERR_ABORTED");
  const stopped = harness.feed.request("s1", "POST", stopPath, ChatGptFixtures.text("stop-conversation.request.json"));

  const refused = harness.feed.response("s1", 503, "application/json");
  harness.feed.finished("s1");

  assert.deepEqual(harness.sink.records.slice(2), [
    { ...userStopped(stopped, threadId), seq: 3 },
    { ...base, time: refused, seq: 4, type: "error", threadId, category: "server", endpoint: stopEndpoint, httpStatus: 503 },
  ]);
});

test("a failed account request gives an error line with no thread ID, and does not change the user", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAccount("m1", "me.response.json");
  harness.feed.request("m2", "GET", accountPath);
  const refused = harness.feed.response("m2", 401, "application/json");
  // The reader does not read the body of the error.
  harness.feed.data("m2", JSON.stringify({ email: "" }));
  harness.feed.finished("m2");
  harness.feed.request("m3", "GET", accountPath);

  const failed = harness.feed.failed("m3", "net::ERR_INTERNET_DISCONNECTED");

  const user = "alex@example.com";
  assert.deepEqual(harness.sink.records, [
    { ...base, user, time: refused, seq: 1, type: "error", category: "auth", endpoint: accountEndpoint, httpStatus: 401 },
    { ...base, user, time: failed, seq: 2, type: "error", category: "network", endpoint: accountEndpoint, detail: "net::ERR_INTERNET_DISCONNECTED" },
  ]);
});

test("the response line, the output of a tool response and the input of a tool call have ChatGPT's markers in a readable form, also a marker that comes in two pieces", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const call = { author: { role: "assistant" }, recipient: "api_tool", status: "finished_successfully", content: { content_type: "text", parts: ["Read \ue200filecite\ue202turn0file0\ue201"] } };
  const output = { author: { role: "tool", name: "api_tool" }, recipient: "all", status: "in_progress", content: { content_type: "text", parts: ["Minutes: \ue200filecite\ue202turn0"] } };
  const finished = delta({ p: "/message/status", o: "replace", v: "finished_successfully" });

  harness.stream("r1", [
    add(call),
    add(output),
    appendText("file0\ue202L5-L8\ue201"),
    finished,
    add(answerMessage),
    appendText("It is cloudy in Paris. \ue200cite\ue202turn0"),
    delta({ v: "search1\ue202turn0search3\ue201" }),
    streamComplete,
  ]);

  assert.deepEqual(harness.sink.types(), ["prompt", "tool-call", "tool-response", "response"]);
  const [, toolCall, toolResponse, response] = harness.sink.records;
  assert.equal(toolCall?.type === "tool-call" && toolCall.input, "Read [filecite: turn0file0]");
  assert.equal(toolResponse?.type === "tool-response" && toolResponse.output, "Minutes: [filecite: turn0file0, L5-L8]");
  assert.equal(response?.type === "response" && response.text, "It is cloudy in Paris. [cite: turn0search1, turn0search3]");
});

test("the messages that mark the start and the end of a subagent give only the tool lines of the subagent, and the wait for it gives no line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1", "conversation-handoff-stopped.response.sse");
  // The fixture has the start and the end of a subagent, but no wait. This wait has the form that the fixtures README gives.
  const wait = { author: { role: "assistant" }, recipient: "CollabAgentToolCallThreadItem.wait", channel: "commentary", status: "finished_successfully", content: { content_type: "text", parts: [""] } };
  const waitFrame = ChatGptReaderHarness.topicFrame(stoppedHandoffTopic, { type: "stream-item", encoded_item: add(wait), stream_item_id: "item-wait" });
  const subagentEnd = stoppedHandoffFrames.findIndex((frame) => frame.includes("SubAgentActivityThreadItem.completed"));
  assert.ok(subagentEnd > stoppedHandoffFrames.findIndex((frame) => frame.includes("SubAgentActivityThreadItem.started")), "The fixture has no subagent");

  harness.receiveFrames([...stoppedHandoffFrames.slice(0, subagentEnd + 1), waitFrame, ...stoppedHandoffFrames.slice(subagentEnd + 1)]);

  assert.deepEqual(harness.sink.types(), ["prompt", ...stoppedHandoffLines, "response"]);
  assert.deepEqual(
    harness.sink.records.flatMap((record) => ("tool" in record ? [record.tool] : [])),
    ["subagent", "subagent"],
  );
});

test("code tool calls after a hand-off give lines with the code as the input and the execution output as the output", () => {
  const harness = new ChatGptReaderHarness();
  const frames = ChatGptFixtures.frames("conversation-handoff-code-tool.frames.json");
  const sent = harness.sendHandoff("r1", "conversation-handoff-code-tool.response.sse");

  const times = harness.receiveFrames(frames);

  const thread = "11111111-1111-4111-8111-111111111113";
  /** The time of the frame that adds the message with this ID. */
  const added = (id: string) => times[frames.findIndex((frame) => frame.includes(`\\"id\\":\\"${id}\\"`))];
  /** The time of the frame in which a thought with this summary came. */
  const thoughtCame = (summary: string) => times[frames.findIndex((frame) => frame.includes(`\\"summary\\":\\"${summary}\\"`))];
  const firstText = times[frames.findIndex((frame) => frame.includes("[expenses(1).csv]"))];
  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq, record.time, "threadId" in record && record.threadId, "tool" in record && record.tool]),
    [
      ["prompt", 1, sent, thread, false],
      ["thinking", 2, added("44444444-4444-4444-8444-000000000313"), thread, false],
      ["tool-call", 3, added("44444444-4444-4444-8444-000000000318"), thread, "container.exec"],
      ["tool-response", 4, added("44444444-4444-4444-8444-000000000322"), thread, "container.exec"],
      ["thinking", 5, thoughtCame("Calculating CSV totals"), thread, false],
      ["thinking", 6, thoughtCame("Checking CSV totals"), thread, false],
      ["thinking", 7, thoughtCame("Calculated and checked CSV totals"), thread, false],
      ["tool-call", 8, added("44444444-4444-4444-8444-000000000329"), thread, "container.exec"],
      ["tool-response", 9, added("44444444-4444-4444-8444-000000000332"), thread, "container.exec"],
      ["thinking", 10, added("44444444-4444-4444-8444-000000000334"), thread, false],
      ["thinking", 11, added("44444444-4444-4444-8444-000000000337"), thread, false],
      ["response", 12, firstText, thread, false],
    ],
  );
  assert.deepEqual(
    harness.sink.records.flatMap((record) => (record.type === "thinking" ? [[record.kind, record.text]] : [])),
    [
      ["note", "I’ll read the CSV and summarize its contents."],
      ["thought", "Calculating CSV totals"],
      ["thought", "Checking CSV totals"],
      ["thought", "Calculated and checked CSV totals"],
      ["thought", "Read expense CSV and calculated category totals"],
      ["recap", "Worked for 34s"],
    ],
  );
  const texts = harness.sink.records.flatMap((record) => {
    if (record.type === "tool-call") return [record.input ?? ""];
    return record.type === "tool-response" ? [record.output ?? ""] : [];
  });
  const [firstCode = "", firstOutput = "", secondCode = "", secondOutput = ""] = texts;
  assert.deepEqual([firstCode.length, firstOutput.length, secondCode.length], [323, 2846, 686]);
  assert.ok(firstCode.startsWith(`bash -lc /bin/bash -lc "python - <<'PY'\nimport csv, json\nfrom pathlib import Path\n`), firstCode.slice(0, 80));
  assert.ok(firstOutput.startsWith('{"row_count": 54, "rows": [["date", "category", "amount_usd", "note"], '), firstOutput.slice(0, 80));
  assert.ok(secondCode.startsWith(`bash -lc /bin/bash -lc "python - <<'PY'\nimport csv, json\nfrom decimal import Decimal\n`), secondCode.slice(0, 80));
  assert.equal(
    secondOutput,
    '{"count": 54, "total_usd": "14076.00", "first_date": "2026-10-01", "last_date": "2026-10-28", "category_totals": {"meals": "3626.00", "software": "3136.00", "office": "3716.00", "travel": "3598.00"}, "test_labeled_rows": 53}\n',
  );
  const response = harness.sink.records[11];
  assert.deepEqual(response?.type === "response" && [response.complete, response.text?.endsWith("with 53 entries labeled as test rows.")], [true, true]);
});

test("the tool line of a new conversation waits for the conversation ID, or gets the thread new: and the message ID when the request ends first", () => {
  for (const end of ["conversation ID", "aborted request"] as const) {
    const harness = new ChatGptReaderHarness();
    const sent = harness.sendPrompt("r1", newChat);
    harness.feed.response("r1");
    const [, added] = harness.stream("r1", ['event: delta_encoding\ndata: "v1"\n\n', addWithNoThread(searchCall)]);
    assert.deepEqual(harness.sink.types(), []);

    if (end === "conversation ID") harness.stream("r1", [data({ type: "title_generation", title: "Weather", conversation_id: threadId })]);
    else harness.feed.failed("r1", "net::ERR_ABORTED");

    const thread = end === "conversation ID" ? threadId : "new:22222222-2222-4222-8222-222222222201";
    assert.deepEqual(
      inWriteOrder(harness),
      [
        ["prompt", 1, sent, thread],
        ["tool-call", 2, added, thread],
      ],
      end,
    );
  }
});

test("a tool message that streams gives one line with all of its text, at the time of the event that added it, when its status is finished", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const code = { author: { role: "assistant" }, recipient: "container.exec", status: "in_progress", content: { content_type: "code", text: "print(" } };
  const output = { author: { role: "tool", name: "container.exec" }, recipient: "all", status: "in_progress", content: { content_type: "execution_output", text: "" } };
  const finished = { p: "/message/status", o: "replace", v: "finished_successfully" };

  // The second event appends to the text of the code, and the third repeats its path and its op.
  const [callAdded] = harness.stream("r1", [add(code), delta({ p: "/message/content/text", o: "append", v: "6 * 7" }), delta({ v: ")" })]);
  assert.deepEqual(harness.sink.types(), ["prompt"]);
  harness.stream("r1", [delta(finished)]);
  const [outputAdded] = harness.stream("r1", [add(output), delta({ p: "/message/content/text", o: "append", v: "42\n" })]);
  assert.deepEqual(harness.sink.types(), ["prompt", "tool-call"]);
  harness.stream("r1", [delta({ o: "patch", v: [finished] }), add(answerMessage), appendText("42"), streamComplete]);

  const tool = { ...base, threadId, tool: "container.exec" };
  assert.deepEqual(harness.sink.records.slice(1, 3), [
    { ...tool, time: callAdded, seq: 2, type: "tool-call", input: "print(6 * 7)" },
    { ...tool, time: outputAdded, seq: 3, type: "tool-response", output: "42\n" },
  ]);
  assert.deepEqual(harness.sink.types(), ["prompt", "tool-call", "tool-response", "response"]);
});

test("a tool message with no finished status gives its line with the text so far when the stream adds the next message, or when the answer ends", () => {
  for (const next of ["next message", "end of the answer"] as const) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", followUp);
    harness.feed.response("r1");
    const output = { author: { role: "tool", name: "web.run" }, recipient: "all", status: "in_progress", content: { content_type: "text", parts: ["Paris"] } };
    const [added] = harness.stream("r1", [add(output), appendText(": cloudy")]);
    assert.deepEqual(harness.sink.types(), ["prompt"], next);

    if (next === "next message") harness.stream("r1", [add(answerMessage)]);
    else harness.feed.failed("r1", "net::ERR_ABORTED");

    const line = { ...base, time: added, seq: 2, type: "tool-response", threadId, tool: "web.run", output: "Paris: cloudy" };
    assert.deepEqual(harness.sink.records.slice(1), [line], next);
  }
});

test("the scratch pad after a hand-off gives the note, the final summary of each thought and the recap, in the order of time and seq, with no gap in seq", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendHandoff("r1", "conversation-handoff-stopped.response.sse");

  const times = harness.receiveFrames(stoppedHandoffFrames);

  /** The time of the first frame that has this text. */
  const came = (text: string) => times[stoppedHandoffFrames.findIndex((frame) => frame.includes(text))];
  // Frame 24 adds the thought "Drafted The Weather Book", and frame 25 cuts it. Frame 27 adds the two thoughts after "Drafting The Weather Book".
  const thoughts = [
    "Drafting lighthouse story",
    "Developing lighthouse plot",
    "Developed and drafted a lighthouse story plot",
    "Building lighthouse scene",
    "Drafting sea-letter story",
    "Refining lighthouse premise",
    "Developed and refined a lighthouse-themed sea-letter story premise",
    "Drafting The Weather Book",
    "Planning lighthouse story",
    "Drafted The Weather Book and planned a lighthouse story",
    "Checking duckling scene",
    "Checked duckling scene",
  ];
  assert.deepEqual(
    harness.sink.records.flatMap((record) => (record.type === "thinking" ? [[record.kind, record.text, record.time, record.threadId]] : [])),
    [
      ["note", "I’ll write it to exactly 600 words and use the writing-blocks skill to format the finished story.\n", came("I’ll write it"), stoppedHandoffThread],
      // A thought has the time of the frame in which a thought with its summary came, not of a frame that changed it.
      ...thoughts.map((text) => ["thought", text, came(`\\"summary\\":\\"${text}\\"`), stoppedHandoffThread]),
      ["recap", "Worked for 3m 13s", came("Worked for 3m 13s"), stoppedHandoffThread],
    ],
  );
  assert.deepEqual(inLogOrder(harness), [["prompt", 1, stoppedHandoffThread], ...stoppedHandoffLinesInLogOrder, ["response", 19, stoppedHandoffThread]]);
});

test("a thought that a truncate patch cuts gives no line and takes no seq, also when its message was finished before", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const thoughts = "/message/content/thoughts";
  const status = (value: string) => ({ p: "/message/status", o: "replace", v: value });
  const summary = (value: string) => ({ p: `${thoughts}/0/summary`, o: "replace", v: value });

  // As frames 23 to 27 of conversation-handoff-stopped.frames.json: the message is finished, opens again, cuts its last thought, and is finished again.
  const times = harness.stream("r1", [
    add(thoughtsMessage(thought("Reading the file"))),
    delta({ o: "patch", v: [{ p: `${thoughts}/0/finished`, o: "replace", v: true }, { p: thoughts, o: "append", v: [thought("Read the file", true)] }, status("finished_successfully")] }),
    delta({ v: [summary("Counting rows"), { p: thoughts, o: "truncate", v: 1 }, status("in_progress")] }),
    delta({ v: [summary("Reading the file"), { p: thoughts, o: "append", v: [thought("Counting rows", true), thought("Read the file and counted the rows", true)] }, status("finished_successfully")] }),
    add(answerMessage),
    appendText("54 rows"),
    streamComplete,
  ]);

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq, record.time, record.type === "thinking" && record.text]),
    [
      ["prompt", 1, sent, false],
      ["thinking", 2, times[0], "Reading the file"],
      ["thinking", 3, times[3], "Counting rows"],
      ["thinking", 4, times[3], "Read the file and counted the rows"],
      ["response", 5, times[5], false],
    ],
  );
});

test("a hidden commentary message or a subagent marker gives no note, and a thought or a recap with no text gives no line", () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const note = (fields: object) => ({ author: { role: "assistant" }, channel: "commentary", status: "in_progress", content: { content_type: "text", parts: ["I'll check"] }, ...fields });
  const emptyRecap = { author: { role: "assistant" }, recipient: "all", channel: null, status: "finished_successfully", content: { content_type: "reasoning_recap", content: "" } };

  const times = harness.stream("r1", [
    add(note({ recipient: "all", metadata: { is_visually_hidden_from_conversation: true } })),
    // A subagent marker goes to another recipient. This one is not hidden.
    add(note({ recipient: "CollabAgentToolCallThreadItem.wait" })),
    // A note with no recipient. Its text has the appends, also in the short form.
    add(note({})),
    appendText(" the"),
    delta({ v: " file." }),
    // A thought with no summary shows its content.
    add(thoughtsMessage({ summary: "", content: "" }, { summary: "", content: "Read the file" })),
    add(emptyRecap),
    add(answerMessage),
    appendText("Done"),
    streamComplete,
  ]);

  assert.deepEqual(
    harness.sink.records.map((record) => [record.type, record.seq, record.time, "kind" in record && record.kind, record.type === "thinking" && record.text]),
    [
      ["prompt", 1, sent, false, false],
      ["thinking", 2, times[2], "note", "I'll check the file."],
      ["thinking", 3, times[5], "thought", "Read the file"],
      ["response", 4, times[8], false, false],
    ],
  );
});

const visibleSummaries = "The ChatGPT reader writes only the summaries that the page shows";
/** The field of the metadata that hides a message from the conversation. */
const hiddenField = "is_visually_hidden_from_conversation";
/** The path of `hiddenField`, for a patch that adds, replaces or removes it. */
const hiddenPath = `/message/metadata/${hiddenField}`;
/** The event that appends these fields to the metadata of the last message. */
const appendMetadata = (fields: object) => delta({ p: "/message/metadata", o: "append", v: fields });
/** A finished recap of the scratch pad, from this author. */
const recap = (text: string, author: object = { role: "assistant" }) => ({
  author,
  recipient: "all",
  channel: null,
  status: "finished_successfully",
  content: { content_type: "reasoning_recap", content: text },
});

/** The type, the seq and the time of each line, and the text of a thinking line, in the order in which the reader wrote the lines. */
function withThinkingText(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.records.map((record) => [record.type, record.seq, record.time, record.type === "thinking" ? record.text : undefined]);
}

test(`${visibleSummaries}: a hidden thoughts message and a recap from a tool give no thinking line and use no seq, also when a tool is the last author of the recap`, () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");

  const times = harness.stream("r1", [
    add({ ...thoughtsMessage(thought("Reading the file")), metadata: { [hiddenField]: true } }),
    // The author has the role tool, so the message is a tool response, with no text. Its content type does not make it a recap.
    add(recap("Worked for 5s", { role: "tool", name: "python" })),
    add(thoughtsMessage(thought("Counting rows"))),
    // A later change of the author makes a tool the author of this recap.
    add(recap("Worked for 7s")),
    delta({ p: "/message/author/role", o: "replace", v: "tool" }),
    add(recap("Worked for 9s")),
    add(answerMessage),
    appendText("54 rows"),
    streamComplete,
  ]);

  assert.deepEqual(withThinkingText(harness), [
    ["prompt", 1, sent, undefined],
    ["tool-response", 2, times[1], undefined],
    ["thinking", 3, times[2], "Counting rows"],
    ["thinking", 4, times[5], "Worked for 9s"],
    ["response", 5, times[7], undefined],
  ]);
});

test(`${visibleSummaries}: a thoughts message, a recap and a note that later metadata hides before the message ends give no thinking line and use no seq`, () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");

  const times = harness.stream("r1", [
    // An append to the metadata hides the thoughts message.
    add(thoughtsMessage(thought("Reading the file"))),
    appendMetadata({ [hiddenField]: true }),
    // A patch adds the field to the metadata of the recap, and finishes it.
    add({ ...recap("Worked for 5s"), status: "in_progress" }),
    delta({ o: "patch", v: [{ p: hiddenPath, o: "add", v: true }, { p: "/message/status", o: "replace", v: "finished_successfully" }] }),
    // A replace of the field hides the note.
    add({ ...searchNote, metadata: { [hiddenField]: false } }),
    delta({ p: hiddenPath, o: "replace", v: true }),
    add(searchNote),
    add(answerMessage),
    appendText("Done"),
    streamComplete,
  ]);

  assert.deepEqual(withThinkingText(harness), [
    ["prompt", 1, sent, undefined],
    ["thinking", 2, times[6], "I'll search the web."],
    ["response", 3, times[8], undefined],
  ]);
});

test(`${visibleSummaries}: visible summaries, a message that later metadata shows again before its end, and the markers of a subagent keep their lines and their seq`, () => {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const subagentThread = "44444444-4444-4444-8444-000000000201";

  const times = harness.stream("r1", [
    // A note that is hidden when it comes. A patch shows it before its end.
    add({ ...searchNote, metadata: { [hiddenField]: true } }),
    delta({ o: "patch", v: [{ p: hiddenPath, o: "replace", v: false }] }),
    // The markers of a subagent are hidden messages. They are not in the scratch pad.
    ChatGptSubagentMarkers.event("started", "/root/story_review", subagentThread, threadId),
    // A thoughts message that later metadata hides, and then shows again: a patch removes the field.
    add(thoughtsMessage(thought("Reading the file"))),
    appendMetadata({ [hiddenField]: true }),
    delta({ o: "patch", v: [{ p: hiddenPath, o: "remove" }] }),
    ChatGptSubagentMarkers.event("completed", "/root/story_review", subagentThread, threadId),
    add(recap("Worked for 9s")),
    add(answerMessage),
    appendText("54 rows"),
    streamComplete,
  ]);

  assert.deepEqual(withThinkingText(harness), [
    ["prompt", 1, sent, undefined],
    ["thinking", 2, times[0], "I'll search the web."],
    ["tool-call", 3, times[2], undefined],
    ["gap", 4, times[2], undefined],
    ["thinking", 5, times[3], "Reading the file"],
    ["tool-response", 6, times[6], undefined],
    ["thinking", 7, times[7], "Worked for 9s"],
    ["response", 8, times[9], undefined],
  ]);
});

/** A finished message on the commentary channel to all, with this text, and with no author and no metadata. */
const unauthoredNote = (text: string) => ({ recipient: "all", channel: "commentary", status: "finished_successfully", content: { content_type: "text", parts: [text] } });
/** A finished note of the assistant with this text and these other fields. With no other fields, it has no metadata. */
const noteSaying = (text: string, fields: object = {}) => ({ author: { role: "assistant" }, ...unauthoredNote(text), ...fields });
/** A note that is hidden when it comes. */
const hiddenNote = (text: string) => noteSaying(text, { metadata: { [hiddenField]: true } });
/** The path of the role of the author of a message. */
const rolePath = "/message/author/role";

/**
 * Sends a next prompt and an answer stream with these events, and then the
 * answer "Done". Gives the harness, the time of the prompt, the time of each
 * event, and the lines in the form of `withThinkingText()`.
 */
function answerAfter(events: readonly string[]) {
  const harness = new ChatGptReaderHarness();
  const sent = harness.sendPrompt("r1", followUp);
  harness.feed.response("r1");
  const times = harness.stream("r1", [...events, add(answerMessage), appendText("Done"), streamComplete]);
  return { harness, sent, times, lines: withThinkingText(harness) };
}

test(`${visibleSummaries}: an add or a replace of the hidden field with no value keeps a hidden note hidden, and the next line takes the next seq`, () => {
  const { sent, times, lines } = answerAfter([
    add(hiddenNote("I'll search the web.")),
    delta({ o: "patch", v: [{ p: hiddenPath, o: "replace" }] }),
    add(hiddenNote("I'll read the file.")),
    delta({ o: "patch", v: [{ p: hiddenPath, o: "add" }] }),
  ]);

  assert.deepEqual(lines, [
    ["prompt", 1, sent, undefined],
    ["response", 2, times[5], undefined],
  ]);
});

test(`${visibleSummaries}: a message that is a tool response when it comes gives only its tool line, also when a later patch makes the assistant its author`, () => {
  const search = { role: "tool", name: "web.run" };

  // A finished commentary message to all from a tool. A later patch makes the assistant its author.
  const note = answerAfter([add(noteSaying("Paris: cloudy, 7 degrees", { author: search })), delta({ p: rolePath, o: "replace", v: "assistant" })]);

  assert.deepEqual(note.lines, [
    ["prompt", 1, note.sent, undefined],
    ["tool-response", 2, note.times[0], undefined],
    ["response", 3, note.times[3], undefined],
  ]);
  assert.equal(note.harness.sink.records[1]?.type === "tool-response" && note.harness.sink.records[1].output, "Paris: cloudy, 7 degrees");

  const others = answerAfter([
    // The same for a recap, in a patch list.
    add(recap("Worked for 5s", search)),
    delta({ o: "patch", v: [{ p: rolePath, o: "replace", v: "assistant" }] }),
    // A note of the assistant that a later patch gives to a tool is not a tool message, and is not visible.
    add(noteSaying("I'll read the file.")),
    delta({ p: rolePath, o: "replace", v: "tool" }),
  ]);

  assert.deepEqual(others.lines, [
    ["prompt", 1, others.sent, undefined],
    ["tool-response", 2, others.times[0], undefined],
    ["response", 3, others.times[5], undefined],
  ]);
});

test(`${visibleSummaries}: a remove with no value of the hidden field or of the role of the author has the same effect alone and in a patch list`, () => {
  /** The answer of a stream in which `remove` gives each event that removes a field. */
  const linesWith = (remove: (path: string) => string) =>
    answerAfter([
      // A remove of the hidden field shows the note.
      add(hiddenNote("I'll search the web.")),
      remove(hiddenPath),
      // A remove of the role of the author: the author is not the assistant, so the note is not visible.
      add(noteSaying("I'll read the file.")),
      remove(rolePath),
    ]);

  const alone = linesWith((path) => delta({ p: path, o: "remove" }));
  const inPatchList = linesWith((path) => delta({ o: "patch", v: [{ p: path, o: "remove" }] }));

  assert.deepEqual(alone.lines, [
    ["prompt", 1, alone.sent, undefined],
    ["thinking", 2, alone.times[0], "I'll search the web."],
    ["response", 3, alone.times[5], undefined],
  ]);
  assert.deepEqual(inPatchList.lines, alone.lines);
});

test(`${visibleSummaries}: a change of all of the metadata or the author gives the hidden field and the role of the new object, and only an append keeps a field that it does not name`, () => {
  const metadataPath = "/message/metadata";
  const authorPath = "/message/author";

  const { sent, times, lines } = answerAfter([
    // An add of the metadata to a note with no metadata hides it.
    add(noteSaying("1 hidden by an add")),
    delta({ p: metadataPath, o: "add", v: { [hiddenField]: true } }),
    // A replace of the metadata with no hidden field shows a hidden note.
    add(hiddenNote("2 shown by a replace")),
    delta({ o: "patch", v: [{ p: metadataPath, o: "replace", v: { other: 1 } }] }),
    // A replace of the metadata with the hidden field hides the note.
    add(noteSaying("3 hidden by a replace", { metadata: { [hiddenField]: false } })),
    delta({ p: metadataPath, o: "replace", v: { [hiddenField]: true } }),
    // An append to the metadata with no hidden field keeps the note hidden.
    add(hiddenNote("4 hidden after an append")),
    delta({ p: metadataPath, o: "append", v: { other: 1 } }),
    // A remove of the metadata shows a hidden note.
    add(hiddenNote("5 shown by a remove")),
    delta({ o: "patch", v: [{ p: metadataPath, o: "remove" }] }),
    // An add of the author to a note with no author shows it.
    add(unauthoredNote("6 shown by an add")),
    delta({ o: "patch", v: [{ p: authorPath, o: "add", v: { role: "assistant", name: null } }] }),
    // A replace of the author with a tool hides the note.
    add(noteSaying("7 hidden by a replace")),
    delta({ p: authorPath, o: "replace", v: { role: "tool", name: "python" } }),
    // A replace of the author with no role hides the note.
    add(noteSaying("8 hidden by a replace with no role")),
    delta({ p: authorPath, o: "replace", v: { name: null } }),
    // An append to the author with no role keeps the role of the assistant.
    add(noteSaying("9 shown after an append")),
    delta({ p: authorPath, o: "append", v: { name: null } }),
    // A remove of the author hides the note.
    add(noteSaying("10 hidden by a remove")),
    delta({ o: "patch", v: [{ p: authorPath, o: "remove" }] }),
  ]);

  assert.deepEqual(lines, [
    ["prompt", 1, sent, undefined],
    ["thinking", 2, times[2], "2 shown by a replace"],
    ["thinking", 3, times[8], "5 shown by a remove"],
    ["thinking", 4, times[10], "6 shown by an add"],
    ["thinking", 5, times[16], "9 shown after an append"],
    ["response", 6, times[21], undefined],
  ]);
});

test("the thinking line of a new conversation waits for the conversation ID, or gets the thread new: and the message ID when the request ends first", () => {
  const threads = { "conversation ID": threadId, "aborted request": "new:22222222-2222-4222-8222-222222222201" };
  for (const [end, thread] of Object.entries(threads)) {
    const harness = new ChatGptReaderHarness();
    harness.sendPrompt("r1", newChat);
    harness.feed.response("r1");
    // The thoughts message with no thoughts ends the note, and gives no line.
    const [added] = harness.stream("r1", [addWithNoThread(searchNote), delta({ v: { message: thoughtsMessage() } })]);
    assert.deepEqual(harness.sink.records, [], end);

    if (end === "conversation ID") harness.stream("r1", [data({ type: "title_generation", title: "Search", conversation_id: threadId })]);
    else harness.feed.failed("r1", "net::ERR_ABORTED");

    const line = { ...base, time: added, seq: 2, type: "thinking", threadId: thread, kind: "note", text: "I'll search the web." };
    assert.deepEqual(harness.sink.records.slice(1), [line], end);
  }
});

test("the attachment line lists the files of the prompt in their order, right after the prompt line, and each file has the file ID of its file-upload line", () => {
  const harness = new ChatGptReaderHarness();
  harness.sendUploadRequest("u1", reservationFlow);
  harness.sendPut("p1", reservationFlow);
  harness.sendClaim("c1");
  harness.sendUploadRequest("u2", createFlow);
  harness.sendPut("p2", createFlow);

  const sent = harness.sendPrompt("r1", twoAttachments);

  const files = [
    { name: "minutes.txt", fileId: reservedFile.fileId },
    { name: "expenses.csv", fileId: createdFile.fileId },
  ];
  assert.deepEqual(harness.sink.records.slice(2), [
    { ...base, time: sent, seq: 3, type: "prompt", threadId, messageId: attachingMessage, model: "gpt-6-2", text: "Summarize these files in one sentence." },
    { ...base, time: sent, seq: 4, type: "attachment", threadId, messageId: attachingMessage, files },
  ]);
  const uploaded = harness.sink.records.flatMap((record) => (record.type === "file-upload" ? [{ name: record.name, fileId: record.fileId }] : []));
  assert.deepEqual(uploaded, files);
  // No line has the signed query of an upload address.
  assert.doesNotMatch(JSON.stringify(harness.sink.records), /sig=|\?/u);
});

test("the attachment line of a new conversation waits with the prompt line for the conversation ID, or gets the thread new: and the message ID when the request ends first, and has the seq after the prompt's", () => {
  const threads = { "conversation ID": threadId, "aborted request": `new:${attachingMessage}` };
  for (const [end, thread] of Object.entries(threads)) {
    const harness = new ChatGptReaderHarness();
    const sent = harness.feed.request("r1", "POST", conversationPath, ChatGptFixtures.changed(twoAttachments, { conversation_id: undefined }));
    const next = harness.sendPrompt("r2", followUp);
    harness.feed.response("r1");
    assert.deepEqual(harness.sink.types(), ["prompt"], end);

    if (end === "conversation ID") harness.stream("r1", completeAnswer.slice(0, 2));
    else harness.feed.failed("r1", "net::ERR_ABORTED");

    assert.deepEqual(
      harness.sink.records.map((record) => [record.type, record.seq, record.time, "threadId" in record && record.threadId, "messageId" in record && record.messageId]),
      [
        ["prompt", 3, next, threadId, "22222222-2222-4222-8222-222222222202"],
        ["prompt", 1, sent, thread, attachingMessage],
        ["attachment", 2, sent, thread, attachingMessage],
      ],
      end,
    );
  }
});

test("the attachment line leaves out a file with no name, and gives no file ID to a file with no ID", () => {
  const harness = new ChatGptReaderHarness();
  const attachments = [
    { ...minutesAttachment, name: undefined },
    { ...minutesAttachment, name: "" },
    { ...minutesAttachment, name: 7 },
    "minutes.txt",
    { ...expensesAttachment, id: undefined },
    { ...expensesAttachment, id: "" },
    expensesAttachment,
  ];

  harness.feed.request("r1", "POST", conversationPath, withAttachments(attachments));

  const [, attachment, ...others] = harness.sink.records;
  const expenses = { name: "expenses.csv" };
  assert.deepEqual(attachment?.type === "attachment" && attachment.files, [expenses, expenses, { ...expenses, fileId: createdFile.fileId }]);
  assert.deepEqual(others, []);
});

test("a prompt with no file that has a name, or with no message ID, gives no attachment line", () => {
  const bodies = {
    "no attachments": withAttachments([]),
    "attachments that are not a list": withAttachments([]).replace('"attachments":[]', '"attachments":{}'),
    "no file with a name": withAttachments([{ ...minutesAttachment, name: undefined }, { ...expensesAttachment, name: "" }]),
    "no message ID": withAttachments([minutesAttachment, expensesAttachment], { id: undefined }),
  };
  for (const [name, body] of Object.entries(bodies)) {
    const harness = new ChatGptReaderHarness();

    harness.feed.request("r1", "POST", conversationPath, body);

    assert.deepEqual(harness.sink.types(), ["prompt"], name);
  }
});

// Ticket ER11. After a hand-off, the answer comes on a topic of the WebSocket of the page. A reload replaces the document
// of the page, and the new document does not have the subscription of the old one. The reader then waits 60 seconds
// for a stream item of the topic that it can read, or for done, as after the hand-off. If none comes, the next event cuts
// the answer off, with no gap line and no error line. If the new page subscribes to the topic again in that time, the
// answer goes on as before.

const reload = "A reload during a ChatGPT answer on the WebSocket gives the response line";
const { after, gap, handOff, heartbeat, lateHandOff, lateHandOffLines, messages, stopLines } = ChatGptGapLines;
/** The frames of the topic of conversation-handoff.frames.json up to the frame with the first text of the answer, "OK". */
const framesToFirstText = handoffFrames.slice(0, firstTextFrame + 1);
/** The frames of the topic after the frame with the first text: the end of the answer, and done. */
const framesAfterFirstText = handoffFrames.slice(firstTextFrame + 1);
/** The browser's ID of a WebSocket that the page opens later, for example the WebSocket of the new page after a reload. */
const newSocket = "socket-2";
/** The reply to a presence command. It is not a message of a topic. */
const presenceReply = JSON.stringify([{ id: 2, type: "reply", reply: { type: "presence" } }]);
/** The answer of `framesToFirstText` when the reader cuts it off: the text "OK", not complete. */
const cutOffAnswer = { ...handoffAnswer, complete: false };

/** The thinking line and the response line of the answer of conversation-handoff, with the time of each frame of the topic. */
function handoffLines(times: readonly string[], answer: object): object[] {
  return [
    { ...handoffRecap, time: times[recapFrame], seq: 2 },
    { ...answer, time: times[firstTextFrame], seq: 3 },
  ];
}

/** Sends the hand-off of conversation-handoff.response.sse, and the frames of the topic up to the first text of the answer. Gives the time of each frame. */
function answerToFirstText(harness: ChatGptReaderHarness): string[] {
  harness.sendHandoff("r1");
  return harness.receiveFrames(framesToFirstText);
}

/** Sends frames that the page received on the new WebSocket. Gives the time of each frame. */
function receiveOnNewSocket(harness: ChatGptReaderHarness, frames: readonly string[]): string[] {
  return frames.map((frame) => harness.feed.frame(newSocket, frame));
}

/** The type and the seq of each line, in the order in which the reader wrote the lines. */
function typesAndSeqs(harness: ChatGptReaderHarness): unknown[][] {
  return harness.sink.records.map((record) => [record.type, record.seq]);
}

test(`${reload}: with no stream item that the reader can read and no done in 60 seconds after the reload, the next event cuts the answer off: its response line has the text so far, the time of its first text and its own seq, and is not complete`, () => {
  const harness = new ChatGptReaderHarness();
  const times = answerToFirstText(harness);
  const replaced = harness.feed.documentReplaced();
  // The new page opens a new WebSocket, and does not subscribe to the topic again. An event at the limit is not after it.
  harness.feed.waitUntil(after(replaced, 60_000));
  receiveOnNewSocket(harness, [presenceReply]);
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  harness.feed.waitUntil(after(replaced, 60_001));
  const next = harness.sendPrompt("r2", followUp);

  // No gap line and no error line. The response line has the seq that its first text took, so seq has no hole.
  assert.deepEqual(harness.sink.records.slice(1, 3), handoffLines(times, cutOffAnswer));
  assert.deepEqual(typesAndSeqs(harness), [
    ["prompt", 1],
    ["thinking", 2],
    ["response", 3],
    ["prompt", 4],
  ]);
  assert.equal(harness.sink.records[3]?.time, next);
  // The answer has ended: the later frames of the topic give no line, also when the new page subscribes to it late.
  receiveOnNewSocket(harness, ChatGptReaderHarness.subscribeLate(handoffFrames, firstTextFrame + 1));
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "response", "prompt"]);
});

test(`${reload}: when the new page subscribes to the topic again in 60 seconds after the reload, the catch-up items and done complete the answer, as with no reload`, () => {
  const harness = new ChatGptReaderHarness();
  const times = answerToFirstText(harness);
  const replaced = harness.feed.documentReplaced();
  // The reply to the subscribe command of the new page has each item so far in its catchups. The reader has them already.
  const [reply = "", ...others] = ChatGptReaderHarness.subscribeLate(handoffFrames, firstTextFrame + 1);
  harness.feed.waitUntil(after(replaced, 59_990));
  receiveOnNewSocket(harness, [reply]);

  harness.feed.waitUntil(after(replaced, 600_000));
  receiveOnNewSocket(harness, others);

  assert.deepEqual(harness.sink.records.slice(1), handoffLines(times, handoffAnswer));
});

test(`${reload}: with no reload, the answer stays open after its first text until done, also on a new WebSocket and after 60 seconds. A change of the page inside the same document gives the reader no event`, () => {
  const harness = new ChatGptReaderHarness();
  const times = answerToFirstText(harness);
  // The page opens a new WebSocket, for example after the first one closed.
  const [opened = ""] = receiveOnNewSocket(harness, [presenceReply, heartbeat]);
  harness.feed.waitUntil(after(opened, 600_000));
  receiveOnNewSocket(harness, [heartbeat]);
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking"]);

  receiveOnNewSocket(harness, framesAfterFirstText);

  assert.deepEqual(harness.sink.records.slice(1), handoffLines(times, handoffAnswer));
});

test(`${reload}: a stop of the capture in the 60 seconds after the reload cuts the answer off, as before, and the end of the 60 seconds gives no other line`, () => {
  for (const cause of ["quit", "crash"] as const) {
    const harness = new ChatGptReaderHarness();
    const times = answerToFirstText(harness);
    const replaced = harness.feed.documentReplaced();
    harness.feed.waitUntil(after(replaced, 30_000));

    const stopped = harness.feed.captureStopped(cause);
    harness.feed.waitUntil(after(replaced, 60_001));
    receiveOnNewSocket(harness, [presenceReply]);

    assert.deepEqual(harness.sink.records.slice(1), [...handoffLines(times, cutOffAnswer), ...stopLines(stopped, 4, cause)], cause);
  }
});

test(`${reload}: the reload starts the 60 seconds again for each open topic of the page, also for a topic with no stream item yet, and a second reload starts them again. A topic with no stream item that the reader can read since its hand-off then gets its gap line of a late topic, as with no reload`, () => {
  const harness = new ChatGptReaderHarness();
  const times = answerToFirstText(harness);
  // A second answer in another thread, with no stream item of its topic yet.
  harness.sendPrompt("r2", "conversation-new-chat.request.json");
  harness.feed.response("r2");
  const [, , handedOff = ""] = harness.stream("r2", ChatGptFixtures.events("conversation-handoff-stopped.response.sse"));
  harness.feed.failed("r2", "net::ERR_ABORTED");
  const first = harness.feed.documentReplaced();
  harness.feed.waitUntil(after(first, 50_000));
  const second = harness.feed.documentReplaced();
  // More than 60 seconds after each hand-off and after the first reload, but not after the second reload.
  harness.feed.waitUntil(after(first, 60_001));
  receiveOnNewSocket(harness, [presenceReply]);
  assert.deepEqual(harness.sink.types(), ["prompt", "thinking", "prompt"]);

  harness.feed.waitUntil(after(second, 60_001));
  receiveOnNewSocket(harness, [presenceReply]);

  // The second answer has no answer message, so it has no response line. The gap line has the time of its hand-off.
  assert.deepEqual(harness.sink.records.slice(3), [
    gap(handedOff, 5, "unreadable-response", messages.lateTopic, conversationEndpoint, { threadId: stoppedHandoffThread }),
    { ...cutOffAnswer, time: times[firstTextFrame], seq: 3 },
  ]);
  // The answers are forgotten: later frames of their topics give no line.
  receiveOnNewSocket(harness, [...ChatGptReaderHarness.subscribeLate(handoffFrames, firstTextFrame + 1), ...stoppedHandoffFrames]);
  assert.equal(harness.sink.records.length, 5);
});

test(`${reload}: a topic that comes in 60 seconds after the reload gives no gap line, also more than 60 seconds after its hand-off. A topic that has its gap line gets no second one at the cut-off`, () => {
  const comesLate = new ChatGptReaderHarness();
  comesLate.sendHandoff("r1");
  const replaced = comesLate.feed.documentReplaced();
  comesLate.feed.waitUntil(after(replaced, 59_990));
  const times = receiveOnNewSocket(comesLate, ChatGptReaderHarness.subscribeLate(handoffFrames, 0)).slice(1);
  assert.deepEqual(comesLate.sink.records.slice(1), handoffLines(times, handoffAnswer));

  const hasGap = new ChatGptReaderHarness();
  const handedOff = hasGap.sendHandoff("r1");
  hasGap.feed.waitUntil(after(handedOff, 60_100));
  const reloaded = hasGap.feed.documentReplaced();
  hasGap.feed.waitUntil(after(reloaded, 60_001));
  receiveOnNewSocket(hasGap, [presenceReply]);
  assert.deepEqual(hasGap.sink.types(), ["prompt", "gap"]);
});

test(`${reload}: the response line of the cut-off answer names the user of its prompt, also after a change of the account, and its OTEL record has that user, the product and the line with its seq and complete false`, async () => {
  const harness = new ChatGptReaderHarness();
  harness.sendAccount("m1", "me.response.json");
  const times = answerToFirstText(harness);
  const replaced = harness.feed.documentReplaced();
  // The new page signs in with another account.
  harness.feed.request("m2", "GET", accountPath);
  harness.feed.response("m2", 200, "application/json");
  harness.feed.data("m2", JSON.stringify({ email: "sam@example.org" }));
  harness.feed.finished("m2");

  harness.feed.waitUntil(after(replaced, 60_001));
  receiveOnNewSocket(harness, [presenceReply]);

  const response = harness.sink.records.find((record) => record.type === "response");
  assert.ok(response !== undefined, "The log has no response line");
  assert.deepEqual(response, { ...cutOffAnswer, user: "alex@example.com", time: times[firstTextFrame], seq: 3 });
  const [record, ...others] = await ExportedLines.records([response]);
  assert.deepEqual(others, []);
  assert.deepEqual(record?.attributes, { "lucidio.type": "response", "user.email": "alex@example.com", "lucidio.product": "chatgpt-webapp" });
  assert.deepEqual(JSON.parse(record?.body ?? ""), response);
});

// Review of PR 210. The tap can give an event of the old document after the document-replaced event: data of an old
// request, or a frame of an old WebSocket. Only the new page can continue an answer after the reload.

test(`${reload}: a hand-off that comes on a request of the old document after the reload waits 60 seconds from the reload or the hand-off, and then the next event cuts the answer off`, () => {
  const harness = new ChatGptReaderHarness();
  const times = lateHandOff(harness, "before-hand-off");

  receiveOnNewSocket(harness, [presenceReply]);

  // The answer has text from HTTP, and its topic gave no item: the gap line of the late topic and the response line.
  assert.deepEqual(harness.sink.records.slice(1), lateHandOffLines(times));
  // The answer has ended: the topic later gives no line.
  receiveOnNewSocket(harness, ChatGptReaderHarness.subscribeLate(handoffFrames, 0));
  assert.deepEqual(harness.sink.types(), ["prompt", "gap", "response"]);
});

test(`${reload}: a request of the new page keeps the usual limit of its hand-off: the gap line of a late topic 60 seconds after the hand-off, and its topic can come later`, () => {
  const harness = new ChatGptReaderHarness();
  const replaced = harness.feed.documentReplaced();
  harness.feed.waitUntil(after(replaced, 30_000));
  const handedOff = handOff(harness);
  harness.feed.waitUntil(after(replaced, 60_001));
  receiveOnNewSocket(harness, [presenceReply]);
  assert.deepEqual(harness.sink.types(), ["prompt"]);

  harness.feed.waitUntil(after(handedOff, 60_001));
  receiveOnNewSocket(harness, [presenceReply]);
  assert.deepEqual(harness.sink.types(), ["prompt", "gap"]);

  // The topic comes later, and the answer is complete.
  const times = receiveOnNewSocket(harness, handoffFrames);
  assert.deepEqual(harness.sink.records.slice(2), [
    { ...handoffRecap, time: times[recapFrame], seq: 3 },
    { ...handoffAnswer, time: times[firstTextFrame], seq: 4 },
  ]);
});

test(`${reload}: a frame of the WebSocket of the old document after the reload does not stop the 60 seconds of the reload. The same frame on a WebSocket of the new page stops them, and the answer then ends as usual`, () => {
  const replayed = handoffFrames[firstTextFrame] ?? "";
  // The frames before the reload came on the WebSocket of the old document, socket-1.
  const fromOld = new ChatGptReaderHarness();
  const times = answerToFirstText(fromOld);
  const replaced = fromOld.feed.documentReplaced();
  fromOld.receiveFrames([replayed]);
  fromOld.feed.waitUntil(after(replaced, 60_001));
  fromOld.sendPrompt("r2", followUp);
  assert.deepEqual(fromOld.sink.records.slice(1, 3), handoffLines(times, cutOffAnswer));
  assert.deepEqual(typesAndSeqs(fromOld), [
    ["prompt", 1],
    ["thinking", 2],
    ["response", 3],
    ["prompt", 4],
  ]);

  const fromNew = new ChatGptReaderHarness();
  const newTimes = answerToFirstText(fromNew);
  const reloaded = fromNew.feed.documentReplaced();
  receiveOnNewSocket(fromNew, [replayed]);
  fromNew.feed.waitUntil(after(reloaded, 60_001));
  receiveOnNewSocket(fromNew, framesAfterFirstText);
  assert.deepEqual(fromNew.sink.records.slice(1), handoffLines(newTimes, handoffAnswer));
});

test(`${reload}: an answer with text from HTTP whose topic gave no item when the page reloads gets both lines at the end of the 60 seconds of the reload: the gap line of the late topic, and the response line with the text, not complete`, () => {
  const harness = new ChatGptReaderHarness();
  const times = lateHandOff(harness, "after-hand-off");

  receiveOnNewSocket(harness, [presenceReply]);

  // The gap line depends on the topic, and the response line on the text (owner's decision of 17 December 2026).
  assert.deepEqual(harness.sink.records.slice(1), lateHandOffLines(times));
});
