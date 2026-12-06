import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptGapLines, GapLineHarnesses } from "../fixtures/chatgpt-gap-lines.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The redirects that the reader gets (plan, rules 3 and 13): a redirect of the conversation request gives an
// unreadable-response gap line, and a redirect of another request gives no line.

const {
  conversationEndpoint,
  followUp,
  followUpPrompt,
  gap,
  messages,
  newChat,
  newChatPrompt,
  newThread,
  threadId,
  unknownEndpoint,
  unknownPath,
} = ChatGptGapLines;
const { reservationFlow, createFlow } = ChatGptReaderHarness;
const { stopPath, accountPath } = ChatBackend;

const harnesses = new GapLineHarnesses();

afterEach(() => harnesses.checkSeqs());

test("a redirect of the conversation request ends it with no error line: the reader writes the prompt line that it holds, and an unreadable-response gap line at the time of the redirect", () => {
  for (const status of [301, 302, 303, 307, 308]) {
    const harness = harnesses.create();
    const sent = harness.sendPrompt("r1", newChat);

    const redirected = harness.feed.redirect("r1", status);

    assert.deepEqual(
      harness.sink.records,
      [{ ...newChatPrompt, time: sent, seq: 1, threadId: newThread }, gap(redirected, 2, "unreadable-response", messages.redirect, conversationEndpoint, { threadId: newThread })],
      `HTTP ${status}`,
    );
  }

  const harness = harnesses.create();
  const sent = harness.sendPrompt("r1", followUp);
  const redirected = harness.feed.redirect("r1");
  assert.deepEqual(harness.sink.records, [{ ...followUpPrompt, time: sent, seq: 1 }, gap(redirected, 2, "unreadable-response", messages.redirect, conversationEndpoint, { threadId })]);
});

test("after a redirect, the request to the new address is a new request with the same request ID", () => {
  const harness = harnesses.create();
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
    const harness = harnesses.create();
    start(harness);
    const lines = harness.sink.records.length;

    harness.feed.redirect("x1");

    assert.deepEqual(harness.sink.records.slice(lines), [], `request ${index}`);
  }
});
