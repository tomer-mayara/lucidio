import assert from "node:assert/strict";
import { test } from "node:test";
import { AccountPage } from "../fixtures/account-page.ts";
import { ChatGptReaderHarness } from "../fixtures/chatgpt-reader-harness.ts";
import { ClaudeFixtures } from "../fixtures/claude/claude-fixtures.ts";
import { ClaudeReaderHarness } from "../fixtures/claude-reader-harness.ts";

// The scenario "A late account response does not undo a sign-out or a change of account" (ticket ER06), for the reader
// of Claude. Each account request takes a number at its request event. The body of its response sets the user only when
// the reader set no user from a newer account request before, and no successful sign-out came after the request. A
// successful sign-out always sets "unknown". A sign-out whose body the tap could not get, after a status from 200 to
// 299, is a successful sign-out too. A body that does not change the user today still changes nothing. The README of
// the fixtures of Claude gives the paths.

const scenario = "A late account response does not undo a sign-out or a change of account";
/** The path of the account request, with a fake organization ID. */
const appStartPath = "/edge-api/bootstrap/00000000-0000-4000-8000-0000000d0001/app_start";
/** The account request that the page sends with no sign-in, and its response with no account. */
const signedOutAccount = { method: "GET", path: "/edge-api/bootstrap", body: ClaudeFixtures.text("bootstrap-signed-out.response.json") } as const;
/** The sign-out, and its response. */
const logout = { method: "POST", path: "/api/auth/logout", body: ClaudeFixtures.text("logout.response.json") } as const;
/** The email of app-start.response.json, and a second fake email. */
const alex = "alex@example.org";
const sam = "sam@example.org";
/** The ends of a response that do not change the user. `{}` has no account and no `success`. */
const endsWithNoUser = AccountPage.endsWithNoUser("{}");
/**
 * The ends of a failed sign-out, which do not change the user. A lost body after a status from 200 to 299 is not here:
 * it is a sign-out.
 */
const failedSignOuts = {
  ...Object.fromEntries(Object.entries(endsWithNoUser).filter(([name]) => name !== "a lost body")),
  "a body with success false": (page: AccountPage, requestId: string) => page.answer(requestId, '{"success": false}'),
  "a lost body after the status 304": (page: AccountPage, requestId: string) => page.loseBody(requestId, 304),
};

/** The page of Claude, as the reader of Claude sees it. */
class ClaudePage extends AccountPage {
  constructor(harness = new ClaudeReaderHarness()) {
    super(harness.feed, harness.sink);
  }

  /** The page sends the account request, with no response yet. */
  askAccount(requestId: string): void {
    this.send(requestId, "GET", appStartPath);
  }

  /** The response of the account request ends, with the account of `email`, in the form of app-start.response.json. */
  answerAccount(requestId: string, email: string): void {
    this.answer(requestId, JSON.stringify({ account: { uuid: "00000000-0000-4000-8000-0000000d0001", email_address: email } }));
  }

  /** The page sends a prompt, the sample `name`. Its prompt line comes at once. */
  prompt(requestId: string, name = "prompt-new-conversation.request.message.json"): void {
    this.feed.requestBytes(requestId, "POST", "/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/PerformAction", ClaudeFixtures.body(name));
  }
}

test(`${scenario}: in Claude, after the account response of B, a late account response of A does not change the user`, () => {
  const page = new ClaudePage();
  page.askAccount("a1");
  page.askAccount("a2");

  page.answerAccount("a2", sam);
  page.answerAccount("a1", alex);
  page.prompt("p1");

  assert.deepEqual(page.promptUsers(), [sam]);
});

test(`${scenario}: in Claude, after a sign-out, a late account response of A does not change the user, until the next account request`, () => {
  for (const signOut of [logout, signedOutAccount]) {
    const page = new ClaudePage();
    page.askAccount("a1");
    page.send("s1", signOut.method, signOut.path);

    page.answer("s1", signOut.body);
    page.answerAccount("a1", alex);
    page.prompt("p1");
    page.askAccount("a2");
    page.answerAccount("a2", alex);
    page.prompt("p2", "prompt-next.request.message.json");

    assert.deepEqual(page.promptUsers(), ["unknown", alex], signOut.path);
  }
});

test(`${scenario}: in Claude, a late account response that does not change the user changes nothing`, () => {
  for (const [name, end] of Object.entries(endsWithNoUser)) {
    const page = new ClaudePage();
    page.askAccount("a1");
    page.askAccount("a2");

    page.answerAccount("a2", sam);
    end(page, "a1");
    page.prompt("p1");

    assert.deepEqual(page.promptUsers(), [sam], name);
  }
});

test(`${scenario}: in Claude, a newer response that does not change the user does not stop a late account response`, () => {
  for (const [newer, ends] of [
    [logout, failedSignOuts],
    [signedOutAccount, endsWithNoUser],
  ] as const) {
    for (const [name, end] of Object.entries(ends)) {
      const page = new ClaudePage();
      page.askAccount("a1");
      page.send("s1", newer.method, newer.path);

      end(page, "s1");
      page.answerAccount("a1", alex);
      page.prompt("p1");

      assert.deepEqual(page.promptUsers(), [alex], `${name}, ${newer.path}`);
    }
  }
});

/**
 * A page of Claude where A is signed in, with a prompt line that names A. Then the sign-out `s1` starts, and an account
 * request `a1` starts while the sign-out waits, as when the page loads again. The two wait for their responses.
 */
function refreshWhileSignOutWaits(): ClaudePage {
  const page = new ClaudePage();
  page.askAccount("a0");
  page.answerAccount("a0", alex);
  page.prompt("p0");
  page.send("s1", logout.method, logout.path);
  page.askAccount("a1");
  return page;
}

test(`${scenario}: in Claude, an account response of A that started while the sign-out waited does not stop the sign-out, before or after the end of the sign-out`, async () => {
  for (const accountEndsFirst of [true, false]) {
    const page = refreshWhileSignOutWaits();

    if (accountEndsFirst) page.answerAccount("a1", alex);
    page.answer("s1", logout.body);
    if (!accountEndsFirst) page.answerAccount("a1", alex);
    page.prompt("p1", "prompt-next.request.message.json");

    const order = `the account response ends first: ${accountEndsFirst}`;
    assert.deepEqual(page.promptUsers(), [alex, "unknown"], order);
    assert.deepEqual(await page.promptEmails(), [alex, undefined], order);
  }
});

test(`${scenario}: in Claude, a failed sign-out does not stop an account response that started while it waited, and a lost body after a status from 200 to 299 is not a failed sign-out`, () => {
  for (const [name, fail] of Object.entries(failedSignOuts)) {
    for (const accountEndsFirst of [true, false]) {
      const page = new ClaudePage();
      page.send("s1", logout.method, logout.path);
      page.askAccount("a1");

      if (accountEndsFirst) page.answerAccount("a1", alex);
      fail(page, "s1");
      if (!accountEndsFirst) page.answerAccount("a1", alex);
      page.prompt("p1");

      assert.deepEqual(page.promptUsers(), [alex], `${name}, the account response ends first: ${accountEndsFirst}`);
    }
  }
});

test(`${scenario}: in Claude, a sign-out whose body the tap could not get is a sign-out, and its gap line names the user before it`, async () => {
  for (const accountEndsFirst of [true, false]) {
    const page = refreshWhileSignOutWaits();

    if (accountEndsFirst) page.answerAccount("a1", alex);
    page.loseBody("s1");
    if (!accountEndsFirst) page.answerAccount("a1", alex);
    page.prompt("p1", "prompt-next.request.message.json");

    const lines = [
      ["prompt", alex],
      ["gap", alex],
      ["prompt", "unknown"],
    ];
    assert.deepEqual(page.lineUsers(), lines, `the account response ends first: ${accountEndsFirst}`);
    assert.deepEqual(await page.promptEmails(), [alex, undefined], `the account response ends first: ${accountEndsFirst}`);
  }
});

test(`${scenario}: in Claude, after a sign-out, an account request that starts after it sets the user, and a late account response of A does not change it`, async () => {
  const page = refreshWhileSignOutWaits();

  page.answer("s1", logout.body);
  page.askAccount("a2");
  page.answerAccount("a2", sam);
  page.answerAccount("a1", alex);
  page.prompt("p1", "prompt-next.request.message.json");

  assert.deepEqual(page.promptUsers(), [alex, sam]);
  assert.deepEqual(await page.promptEmails(), [alex, sam]);
});

test(`${scenario}: in Claude, the account responses of the page of ChatGPT do not change the order of the account responses of Claude`, () => {
  const page = new ClaudePage();
  const chatGpt = new ChatGptReaderHarness();
  page.askAccount("a1");

  chatGpt.sendAccount("m1", "me.response.json");
  chatGpt.sendAccount("m2", "me-signed-out.response.json");
  page.answerAccount("a1", alex);
  page.prompt("p1");

  assert.deepEqual(page.promptUsers(), [alex]);
});

test(`${scenario}: in Claude, the account responses of a second page of Claude do not change the order of the account responses of the first page`, () => {
  const first = new ClaudePage();
  const second = new ClaudePage();
  first.askAccount("a1");
  second.askAccount("b1");

  second.answerAccount("b1", sam);
  first.answerAccount("a1", alex);
  first.prompt("p1");
  second.prompt("p2");

  assert.deepEqual(first.promptUsers(), [alex]);
  assert.deepEqual(second.promptUsers(), [sam]);
});
