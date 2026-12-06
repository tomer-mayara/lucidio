import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptGapLines, GapLineHarnesses, type GapLinks } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The gap lines of the reader for requests (plan, rule 13): conversation requests that it cannot read, and answers at
// addresses that it does not know. The last test checks the message of each kind of gap line.

const {
  base,
  causes,
  changedRequest,
  conversationEndpoint,
  createdFileId,
  encoding,
  followUp,
  followUpPrompt,
  gap,
  messages,
  newChat,
  streamComplete,
  systemMessage,
  threadId,
  unknownEndpoint,
  unknownPath,
} = ChatGptGapLines;
const { product, reservationFlow, createFlow, reservedFileId } = ChatGptReaderHarness;
const { conversationPath, stopPath, accountPath } = ChatBackend;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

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
    const { harness, sent } = harnesses.sendBody(body);

    assert.deepEqual(harness.sink.records, [gap(sent, 1, "unreadable-request", message, conversationEndpoint, links)], `case ${index}`);
  }
});

test("another action, a second message and a part that is not a text are not gaps", () => {
  const image = { content_type: "image_asset_pointer", asset_pointer: "file-service://file_00000000000040008000000000000003" };
  const second = { id: "22222222-2222-4222-8222-222222222299", author: { role: "user" }, content: { content_type: "text", parts: ["A second message"] } };
  const cases = [
    { body: changedRequest(followUp, { fields: { action: "variant" } }), prompt: followUpPrompt },
    { body: changedRequest(followUp, { more: [second] }), prompt: followUpPrompt },
    { body: changedRequest(followUp, { message: { content: { content_type: "multimodal_text", parts: [image, "Describe it"] } } }), prompt: { ...followUpPrompt, text: "Describe it" } },
  ];
  for (const [index, { body, prompt }] of cases.entries()) {
    const { harness, sent } = harnesses.sendBody(body);

    assert.deepEqual(harness.sink.types(), ["prompt", "response"], `case ${index}`);
    assert.deepEqual(harness.sink.records[0], { ...prompt, time: sent, seq: 1 }, `case ${index}`);
  }
});

test("a redirect of a conversation request that the reader cannot read gives only its gap line, and a failed connection gives its error line in the same thread", () => {
  const body = JSON.stringify({ conversation_id: threadId });
  const redirected = harnesses.create();
  const sent = redirected.feed.request("r1", "POST", conversationPath, body);

  redirected.feed.redirect("r1");

  assert.deepEqual(redirected.sink.records, [gap(sent, 1, "unreadable-request", messages.noMessages, conversationEndpoint, { threadId })]);
  const failing = harnesses.create();
  failing.feed.request("r1", "POST", conversationPath, body);
  const failed = failing.feed.failed("r1", "net::ERR_CONNECTION_RESET");
  assert.deepEqual(failing.sink.records.slice(1), [
    { ...base, time: failed, seq: 2, type: "error", threadId, category: "network", endpoint: conversationEndpoint, detail: "net::ERR_CONNECTION_RESET" },
  ]);
});

test("names each other POST to the origin of the AI product with no body, but not POST /backend-api/files/process_upload_stream, and reads the other requests as before", () => {
  const { reader } = harnesses.create();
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
    const harness = harnesses.create();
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
    const harness = harnesses.create();
    harness.feed.request("x1", "POST", unknownPath);

    end(harness);
    harness.feed.finished("x1");

    assert.deepEqual(harness.sink.records, [], `ending ${index}`);
  }
});

test("the message of a gap line is a fixed text: it never contains the prompt or another value from the traffic", () => {
  const prompt = "Hello, the plan for 2027 is in minutes.txt";
  const promptIn = (fixture: string) => changedRequest(fixture, { message: { content: { content_type: "text", parts: [prompt] } } });
  const harness = harnesses.create();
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
  // A lost request body, a lost response body, and a reservation with a PUT and no claim. Then a stop for each cause (plan, rule 14).
  harness.feed.request("r7", "POST", conversationPath);
  harness.feed.lost("r7", "request");
  harness.feed.request("r8", "POST", conversationPath, promptIn(followUp));
  harness.feed.response("r8");
  harness.feed.lost("r8", "response");
  harness.sendUploadRequest("u2", reservationFlow);
  harness.sendPut("p2", reservationFlow);
  for (const cause of causes) harness.feed.captureStopped(cause);

  const gaps = harness.sink.records.flatMap((record) => (record.type === "gap" ? [record.message] : []));
  assert.equal(gaps.length, 14);
  const values = [prompt, "2027", threadId, "22222222-2222-4222-8222-22222222220", reservedFileId, createdFileId, "minutes.txt", "expenses.csv", unknownPath, "oaiusercontent.com", product.hostname];
  for (const message of gaps) {
    for (const value of values) assert.ok(!message.includes(value), `"${message}" contains "${value}"`);
  }
});
