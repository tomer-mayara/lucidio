import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";
import { ChatGptReader } from "../../src/lucidio-app/capture/chatgpt/chatgpt-reader.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { NetworkEventFeed } from "../fixtures/network-event-feed.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";
import { FakeSignIn, HeldFetches } from "../fixtures/fake-sign-in.ts";
import { SignedInRequestsHarness } from "../fixtures/signed-in-requests-harness.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// The scenario "A line of delayed work names the user who started the work" (ticket ER07), with the reader of ChatGPT
// and the app's own requests of the shell together (review of PR 124). The shell sends at most two requests for the
// results of the subagents at the same time. The other requests wait. A request that waits when the account of the
// page changes does not go: it gives one not-available gap line, which names the user of its turn. The shell cannot
// tell a newer sign-in of the same account from a change of the account, so it waits while the reader checks the
// account. The fetch of the session is a fake, so each test controls when a request ends.

const scenario = "A line of delayed work names the user who started the work";
const alex = "alex@example.org";
const sam = "sam@example.org";
/** The message of the gap line of a request for the result of a subagent that the app did not send, because the account changed. */
const accountChangedMessage = "The account of the page changed before the app asked for this result.";
/** The body of the response of the app's request for the result of a subagent. */
const turnsBody = ChatGptFixtures.text("subagent-thread-turns.response.json");

/** The page of ChatGPT: the reader of the page, and the app's own requests with the sign-in of the page. */
class ChatGptPage {
  readonly sink = new RecordingRecordSink();
  /** The errors that the reader reported. */
  readonly errors: unknown[] = [];
  readonly feed: NetworkEventFeed;

  private constructor(
    private readonly harness: SignedInRequestsHarness,
    /** The requests that the app sent. */
    readonly fetches: HeldFetches,
  ) {
    const { accountCheckPath } = new ChatGptProduct().ownRequests;
    const reader = new ChatGptReader("chatgpt-webapp", harness.product.url, accountCheckPath, this.sink, new RecordSequence(), harness.requests, (error) => this.errors.push(error));
    this.feed = new NetworkEventFeed(reader, harness.product.url.origin);
  }

  static async open(t: TestContext): Promise<ChatGptPage> {
    const fetches = new HeldFetches();
    return new ChatGptPage(await SignedInRequestsHarness.open(t, { session: fetches.session }), fetches);
  }

  /**
   * The page sends GET /backend-api/me, with this sign-in, or with no sign-in
   * after a sign-out. As in the app, the shell keeps the sign-in after the
   * reader got the request event (ticket ER29). Here the shell gets the
   * request event only then, and its whole turn at once.
   */
  startAccount(requestId: string, signIn?: FakeSignIn): void {
    this.feed.request(requestId, "GET", ChatBackend.accountPath);
    this.harness.emitRequestEvent(this.harness.product.page(ChatBackend.accountPath), signIn?.headers() ?? {});
  }

  /** The response of the account request ends with this email. An empty email is a sign-out. */
  endAccount(requestId: string, email: string): void {
    this.feed.response(requestId, 200, "application/json");
    this.feed.data(requestId, JSON.stringify({ email }));
    this.feed.finished(requestId);
  }

  /** The page checks its account, with this sign-in, and the response has this email. */
  signIn(requestId: string, signIn: FakeSignIn | undefined, email: string): void {
    this.startAccount(requestId, signIn);
    this.endAccount(requestId, email);
  }

  /** The employee sends a prompt, and its answer with one subagent ends: the reader asks for the result of the subagent. */
  answer(requestId: string): void {
    this.feed.request(requestId, "POST", ChatBackend.conversationPath, ChatGptFixtures.text("conversation-follow-up.request.json"));
    this.feed.response(requestId);
    for (const event of ChatGptFixtures.events("conversation-subagent.response.sse")) this.feed.data(requestId, event);
  }

  /** The user of each not-available gap line of a request that the app did not send because the account changed. */
  notSent(): string[] {
    return this.sink.records.flatMap((record) => (record.type === "gap" && record.message === accountChangedMessage ? [record.user] : []));
  }

  /** The user of each response line of the result of a subagent. */
  subagentResults(): string[] {
    return this.sink.records.flatMap((record) => (record.type === "response" && record.parentThreadId !== undefined ? [record.user] : []));
  }

  /** Lets the code that waits for a result run. */
  static async settle(): Promise<void> {
    for (let turn = 0; turn < 3; turn += 1) await nextTurn();
  }
}

/** A page with alex signed in, and three answers of alex, each with one subagent. Two requests went, and the third waits. */
async function threeRequests(t: TestContext, signIn: FakeSignIn): Promise<ChatGptPage> {
  const page = await ChatGptPage.open(t);
  page.signIn("m1", signIn, alex);
  for (const requestId of ["r1", "r2", "r3"]) page.answer(requestId);
  assert.equal(page.fetches.count, 2);
  return page;
}

// The review of PR 124: the page sends a newer sign-in with its account request, and a request ends before the
// response of the account request. A newer sign-in of alex lets the request that waits go, with the newer sign-in. A
// sign-in of sam does not.
test(`${scenario}: in ChatGPT, a request for a subagent that waits while the page checks its account goes after a newer sign-in of the same account, and does not go after a change of the account`, async (t) => {
  const signIns = { alex: new FakeSignIn(), newer: new FakeSignIn(), sam: new FakeSignIn() };
  const checks: readonly (readonly [string, FakeSignIn, string, readonly string[], readonly string[]])[] = [
    ["sam signs in", signIns.sam, sam, ["alex", "alex"], [alex]],
    ["a newer sign-in of alex", signIns.newer, alex, ["alex", "alex", "newer"], []],
  ];
  for (const [name, signIn, email, sent, notSent] of checks) {
    const page = await threeRequests(t, signIns.alex);

    page.startAccount("m2", signIn);
    page.fetches.answer(0, turnsBody);
    await ChatGptPage.settle();
    assert.deepEqual(page.fetches.signIns(signIns), ["alex", "alex"], `${name}: a request went while the page checked its account`);
    page.endAccount("m2", email);
    await ChatGptPage.settle();

    assert.deepEqual(page.fetches.signIns(signIns), sent, name);
    assert.deepEqual(page.notSent(), notSent, name);
    for (let index = 1; index < page.fetches.count; index += 1) page.fetches.answer(index, turnsBody);
    await ChatGptPage.settle();
    assert.deepEqual(page.subagentResults(), [alex, alex, alex].slice(0, 3 - notSent.length), name);
    assert.deepEqual(page.errors, [], name);
  }
});

// The review of PR 124: a request ends, and the next request in the queue takes its place. A sign-out at each point
// after the end either cancels the next request, or comes after the next request went. Each step lets the code that
// waits run once more.
test(`${scenario}: in ChatGPT, a sign-out at each point after the end of a request either cancels the request that waits or comes after it went, and the shell still sends two requests at the same time`, async (t) => {
  const signIns = { alex: new FakeSignIn(), sam: new FakeSignIn() };
  let cancelled = 0;
  for (let steps = 0; ; steps += 1) {
    const page = await threeRequests(t, signIns.alex);

    page.fetches.fail(0);
    for (let step = 0; step < steps; step += 1) await Promise.resolve();
    const sentBefore = page.fetches.count;
    page.signIn("m2", undefined, "");
    await ChatGptPage.settle();

    if (sentBefore === 3) {
      assert.deepEqual(page.notSent(), [], `after ${steps} steps`);
      break;
    }
    cancelled += 1;
    assert.deepEqual([page.fetches.count, page.notSent()], [2, [alex]], `after ${steps} steps`);
    // Sam signs in, and sends two answers. One request goes at once, because only one request of alex is open. The other waits until it ends.
    page.signIn("m3", signIns.sam, sam);
    for (const requestId of ["r4", "r5"]) page.answer(requestId);
    await ChatGptPage.settle();
    assert.equal(page.fetches.count, 3, `after ${steps} steps`);
    page.fetches.answer(1, turnsBody);
    await ChatGptPage.settle();
    assert.deepEqual(page.fetches.signIns(signIns), ["alex", "alex", "sam", "sam"], `after ${steps} steps`);
    assert.deepEqual(page.errors, [], `after ${steps} steps`);
  }
  assert.ok(cancelled > 0, "No sign-out came before the request that waited went");
});

// The owner's decision of 17 December 2026: a request for a subagent that waits when the capture of the page stops
// does not go, also when it waits for an account check. It gives no line of its own: the capture-stopped gap line of
// the stop covers it, as for each other work of the page that did not end. A request that went ends as usual.
test(`${scenario}: in ChatGPT, a request for a subagent that waits when the capture stops does not go, in the queue or while the page checks its account, and the requests after the stop go as usual`, async (t) => {
  const signIns = { alex: new FakeSignIn() };
  const waits: readonly (readonly [string, (page: ChatGptPage) => void, readonly number[]])[] = [
    ["in the queue", () => {}, [0, 1]],
    [
      "while the page checks its account",
      (page) => {
        page.startAccount("m2", signIns.alex);
        page.fetches.answer(0, turnsBody);
      },
      [1],
    ],
  ];
  for (const [name, wait, open] of waits) {
    const page = await threeRequests(t, signIns.alex);
    wait(page);
    await ChatGptPage.settle();

    const before = page.sink.records.length;
    page.feed.captureStopped("detach");
    for (const index of open) page.fetches.answer(index, turnsBody);
    await ChatGptPage.settle();

    assert.equal(page.fetches.count, 2, `${name}: the request that waited went after the stop`);
    // The lines after the stop: the capture-stopped gap line, and the result of each request that went.
    const afterStop = page.sink.records.slice(before).map((record) => (record.type === "gap" ? record.reason : record.type));
    assert.deepEqual(afterStop, ["capture-stopped", ...open.map(() => "response")], name);
    assert.deepEqual(page.subagentResults(), [alex, alex], name);
    // After the stop, three answers: two requests go at the same time, and the third goes when one of them ends.
    for (const requestId of ["r4", "r5", "r6"]) page.answer(requestId);
    await ChatGptPage.settle();
    assert.equal(page.fetches.count, 4, name);
    page.fetches.answer(2, turnsBody);
    await ChatGptPage.settle();
    assert.equal(page.fetches.count, 5, name);
    assert.deepEqual(page.errors, [], name);
  }
});
