import assert from "node:assert/strict";
import { test } from "node:test";
import { AccountPage } from "../fixtures/account-page.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The scenario "A late account response does not undo a sign-out or a change of account" (ticket ER06), for the reader
// of ChatGPT. The reader reads no sign-out request: after a sign-out, GET /backend-api/me gives an empty email. Each
// account request takes a number at its request event. The body of its response sets the user only when the reader
// set no user from a newer request before. A body that does not change the user today still changes nothing.

const scenario = "A late account response does not undo a sign-out or a change of account";
/** The email of me.response.json, and a second fake email. */
const alex = "alex@example.com";
const sam = "sam@example.com";
/** The ends of a response that do not change the user. The body of another form has no `email` field. */
const endsWithNoUser = AccountPage.endsWithNoUser('{"detail":"No account"}');

/** The page of ChatGPT, as the reader of ChatGPT sees it. */
class ChatGptPage extends AccountPage {
  constructor(harness = new ChatGptReaderHarness()) {
    super(harness.feed, harness.sink);
  }

  /** The page sends GET /backend-api/me, with no response yet. */
  askAccount(requestId: string): void {
    this.send(requestId, "GET", ChatBackend.accountPath);
  }

  /** The response of GET /backend-api/me ends, with the email `email`, in the form of me.response.json. An empty email is the response after a sign-out. */
  answerAccount(requestId: string, email: string): void {
    this.answer(requestId, JSON.stringify({ ...JSON.parse(ChatGptFixtures.text("me.response.json")), email }));
  }

  /** The page sends a prompt in a conversation. Its prompt line comes at once. */
  prompt(requestId: string): void {
    this.feed.request(requestId, "POST", ChatBackend.conversationPath, ChatGptFixtures.text("conversation-follow-up.request.json"));
  }
}

test(`${scenario}: in ChatGPT, after the account response of B, a late account response of A does not change the user`, () => {
  const page = new ChatGptPage();
  page.askAccount("m1");
  page.askAccount("m2");

  page.answerAccount("m2", sam);
  page.answerAccount("m1", alex);
  page.prompt("r1");

  assert.deepEqual(page.promptUsers(), [sam]);
});

test(`${scenario}: in ChatGPT, after a sign-out, a late account response of A does not change the user, until the next account request`, () => {
  const page = new ChatGptPage();
  page.askAccount("m1");
  page.askAccount("m2");

  page.answer("m2", ChatGptFixtures.text("me-signed-out.response.json"));
  page.answerAccount("m1", alex);
  page.prompt("r1");
  page.askAccount("m3");
  page.answerAccount("m3", alex);
  page.prompt("r2");

  assert.deepEqual(page.promptUsers(), ["unknown", alex]);
});

test(`${scenario}: in ChatGPT, a late account response that does not change the user changes nothing`, () => {
  for (const [name, end] of Object.entries(endsWithNoUser)) {
    const page = new ChatGptPage();
    page.askAccount("m1");
    page.askAccount("m2");

    page.answerAccount("m2", sam);
    end(page, "m1");
    page.prompt("r1");

    assert.deepEqual(page.promptUsers(), [sam], name);
  }
});

test(`${scenario}: in ChatGPT, a newer response that does not change the user does not stop a late account response`, () => {
  for (const [name, end] of Object.entries(endsWithNoUser)) {
    const page = new ChatGptPage();
    page.askAccount("m1");
    page.askAccount("m2");

    end(page, "m2");
    page.answerAccount("m1", alex);
    page.prompt("r1");

    assert.deepEqual(page.promptUsers(), [alex], name);
  }
});

test(`${scenario}: in ChatGPT, the account responses of the page of Claude do not change the order of the account responses of ChatGPT`, () => {
  const page = new ChatGptPage();
  const claude = new ClaudeReaderHarness();
  page.askAccount("m1");

  claude.feed.request("a1", "GET", "/edge-api/bootstrap");
  claude.feed.response("a1", 200, "application/json");
  claude.feed.data("a1", '{"account": null}');
  claude.feed.finished("a1");
  page.answerAccount("m1", alex);
  page.prompt("r1");

  assert.deepEqual(page.promptUsers(), [alex]);
});

test(`${scenario}: in ChatGPT, the account responses of a second page of ChatGPT do not change the order of the account responses of the first page`, () => {
  const first = new ChatGptPage();
  const second = new ChatGptPage();
  first.askAccount("m1");
  second.askAccount("n1");

  second.answerAccount("n1", sam);
  first.answerAccount("m1", alex);
  first.prompt("r1");
  second.prompt("r2");

  assert.deepEqual(first.promptUsers(), [alex]);
  assert.deepEqual(second.promptUsers(), [sam]);
});
