import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { RecordSequence } from "../../src/lucidio-app/audit-log/record-sequence.ts";
import { ChatGptProduct } from "../../src/lucidio-app/capture/chatgpt/chatgpt-product.ts";
import { type PageReaders, ProductSession } from "../../src/lucidio-app/shell/product-session.ts";
import { ChatGptFixtures } from "../fixtures/chatgpt/chatgpt-fixtures.ts";
import { FakeNetworkPage } from "../fixtures/fake-network-page.ts";
import { FakeSignIn, HeldFetches } from "../fixtures/fake-sign-in.ts";
import { Poll } from "../fixtures/poll.ts";
import { RecordingRecordSink } from "../fixtures/recording-record-sink.ts";
import { ChatBackend } from "../fixtures/test-site/chat-backend.ts";

// Ticket ER29. The capture of one page of ChatGPT, as the app makes it: the tap of the page gives its traffic to the
// reader of ChatGPT, and the reader asks the app's own requests of the page for the result of each subagent (a
// lookup). The shell keeps the sign-in headers of a request of the page in the order of the queue of the tap, after the
// reader got the request, and not at the CDP event. Thus a lookup never goes with the sign-in of a new account before
// the reader starts to check that account. The page and the session of the page are fakes with no browser: the test
// sends the CDP events of the page, holds a command of the tap, and ends each lookup. All sign-ins and emails are fake.

const ticket = "A ChatGPT lookup does not go between new sign-in headers and the account check";
const alex = "alex@example.org";
const sam = "sam@example.org";
/** The address of the fake AI product. */
const address = new URL("https://chatgpt.example.test/");
/** The body of the answer of the AI product to a lookup. */
const turnsBody = ChatGptFixtures.text("subagent-thread-turns.response.json");
/** The message of the gap line of a lookup that the app did not send, because the account changed. */
const accountChangedMessage = "The account of the page changed before the app asked for this result.";

/**
 * The capture of one page of ChatGPT, as the app makes it with `ProductSession`, on a `FakeNetworkPage`. Each lookup
 * of the app waits until the test ends it (see `HeldFetches`).
 */
class ChatGptCapture {
  readonly sink = new RecordingRecordSink();
  /** The errors that the capture reported. */
  readonly errors: unknown[] = [];
  readonly fetches = new HeldFetches();
  private readonly page = new FakeNetworkPage(address, this.fetches.session);
  private readonly session: ProductSession;
  /** The number of requests that the page sent, for their request IDs. */
  private sent = 0;
  /** The release of each command of the tap that the browser holds. */
  private readonly holds: (() => void)[] = [];

  private constructor() {
    const sequence = new RecordSequence();
    const readers: PageReaders = {
      sendOwnRequests: true,
      reader: (product, at, requests) => product.reader(at, this.sink, sequence, requests, (error) => this.errors.push(error)),
    };
    this.session = new ProductSession(this.page.asProductView, new ChatGptProduct(), address, readers, (operation, error) => this.errors.push(error ?? operation));
  }

  /** Starts the capture of the page. It ends when the test ends. */
  static async open(t: TestContext): Promise<ChatGptCapture> {
    const capture = new ChatGptCapture();
    t.after(() => capture.end());
    await capture.session.start();
    return capture;
  }

  /** Lets the code that waits run: the queue of the tap, the reader and the lookups. */
  static async settle(): Promise<void> {
    for (let turn = 0; turn < 5; turn += 1) await nextTurn();
  }

  /** The page sends GET /backend-api/me with this sign-in. Gives its request ID. */
  startAccount(signIn: FakeSignIn): string {
    return this.send({ method: "GET", path: ChatBackend.accountPath, headers: signIn.headers() });
  }

  /** The response of the account request comes, with this email, and ends. */
  endAccount(requestId: string, email: string): void {
    this.page.respond(requestId, "application/json", JSON.stringify({ email }));
  }

  /** The employee sends a prompt with this sign-in, and its answer with one subagent ends: the reader asks for the result of the subagent. */
  answer(signIn: FakeSignIn): void {
    const headers = { ...signIn.headers(), "Content-Type": "application/json" };
    const requestId = this.send({ method: "POST", path: ChatBackend.conversationPath, headers, body: ChatGptFixtures.text("conversation-follow-up.request.json") });
    this.page.respond(requestId, "text/event-stream", ChatGptFixtures.text("conversation-subagent.response.sse"));
  }

  /** The page sends a request of the API that the reader does not read, with this sign-in, for example with a newer token of the same account. */
  refresh(signIn: FakeSignIn): void {
    this.send({ method: "GET", path: "/backend-api/conversations", headers: signIn.headers() });
  }

  /**
   * Makes the tap wait for a body: the page stops an answer with a Blob body, with this sign-in, and the browser holds
   * the command of the tap for that body. The tap handles the events of the page in their order, so each later event
   * waits behind the command. Resolves when the tap waits. Gives the release of the command.
   */
  async holdTap(signIn: FakeSignIn): Promise<() => void> {
    const release = this.hold("Network.getRequestPostData");
    const stop = ChatGptFixtures.text("stop-conversation.request.json");
    const requestId = this.send({ method: "POST", path: ChatBackend.stopPath, headers: signIn.headers(), body: stop, bodyByCommand: true });
    await Poll.until("the command of the tap for the body of the stop request", () =>
      this.page.probe.commands.find((command) => command.method === "Network.getRequestPostData" && command.requestId === requestId),
    );
    return release;
  }

  /** Holds the next command of the tap for a response body, until the test calls the release. Gives the release. */
  holdResponseBody(): () => void {
    return this.hold("Network.streamResourceContent");
  }

  /** The kind and the user of each line of a lookup: its result, or its not-available gap line when the app did not send it. */
  lookupLines(): string[] {
    return this.sink.records.flatMap((line) => {
      if (line.type === "response" && line.parentThreadId !== undefined) return [`result ${line.user}`];
      return line.type === "gap" && line.message === accountChangedMessage ? [`not sent ${line.user}`] : [];
    });
  }

  /**
   * Ends the capture, as at the quit. First the browser gives each command of the tap that it holds, and each lookup
   * that runs ends, because the end waits for them. A lookup that ended does not change.
   */
  private async end(): Promise<void> {
    for (const release of this.holds) release();
    for (let index = 0; index < this.fetches.count; index += 1) this.fetches.answer(index, turnsBody);
    await this.session.end();
  }

  /** Holds the next command of the tap with this method, until the release. Gives the release. */
  private hold(method: string): () => void {
    const command = Promise.withResolvers<void>();
    this.page.probe.holdNext(method, command.promise);
    const release = (): void => command.resolve();
    this.holds.push(release);
    return release;
  }

  private send(request: Parameters<FakeNetworkPage["request"]>[1]): string {
    this.sent += 1;
    const requestId = `page-${this.sent}`;
    this.page.request(requestId, request);
    return requestId;
  }
}

/** The page of alex, with the sign-in `signIn`, and four answers of alex, each with one subagent: two lookups run, and two wait. */
async function fourLookups(t: TestContext, signIn: FakeSignIn): Promise<ChatGptCapture> {
  const capture = await ChatGptCapture.open(t);
  capture.endAccount(capture.startAccount(signIn), alex);
  for (let answer = 0; answer < 4; answer += 1) capture.answer(signIn);
  await ChatGptCapture.settle();
  assert.equal(capture.fetches.count, 2, "The page of alex does not have two lookups that run");
  return capture;
}

test(`${ticket}: a lookup that goes while the account request of sam waits in the queue of the tap has the sign-in of alex, and after the check of the account of sam, the lookup of alex that waits does not go`, async (t) => {
  const signIns = { alex: new FakeSignIn(), sam: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the tap waits for a body: each later event of the page waits in the queue of the tap
  const releaseTap = await capture.holdTap(signIns.alex);
  // When sam signs in on the page: the browser gives the account request with the sign-in of sam
  const account = capture.startAccount(signIns.sam);
  capture.endAccount(account, sam);
  // And a lookup that runs ends, before the reader gets the account request
  capture.fetches.answer(0, turnsBody);
  await ChatGptCapture.settle();

  // Then the lookup that waited goes with the sign-in of alex, which the reader saw, and not with the sign-in of sam
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);

  // When the tap gets the body, and the reader starts to check the account, while the browser holds the account body
  const releaseAccount = capture.holdResponseBody();
  releaseTap();
  await ChatGptCapture.settle();
  // And a lookup that runs ends during the check
  capture.fetches.answer(1, turnsBody);
  await ChatGptCapture.settle();
  // Then no lookup goes during the check
  assert.equal(capture.fetches.count, 3, "A lookup went while the reader checked the account");
  // When the check tells the account of sam
  releaseAccount();
  await ChatGptCapture.settle();
  // And the last lookup that went ends
  capture.fetches.answer(2, turnsBody);
  await ChatGptCapture.settle();

  // Then the lookup of alex that waited never went, and its not-available gap line names alex (ticket ER07)
  // And the result line of each lookup that went names alex
  assert.deepEqual(
    { sent: capture.fetches.signIns(signIns), lines: capture.lookupLines().toSorted(), errors: capture.errors },
    { sent: ["alex", "alex", "alex"], lines: [`not sent ${alex}`, `result ${alex}`, `result ${alex}`, `result ${alex}`], errors: [] },
  );
});

test(`${ticket}: a newer sign-in of the same account reaches the lookups at its turn in the queue of the tap, and then a lookup that waits goes with it`, async (t) => {
  const signIns = { alex: new FakeSignIn(), newer: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the tap waits for a body
  const releaseTap = await capture.holdTap(signIns.alex);
  // When the page sends a request with a newer sign-in of alex, for example a new token
  capture.refresh(signIns.newer);
  // And a lookup that runs ends while the request with the newer sign-in waits in the queue of the tap
  capture.fetches.answer(0, turnsBody);
  await ChatGptCapture.settle();
  // Then the lookup that waited goes with the sign-in that the tap gave last: the older sign-in of alex. This is the
  // trade-off of ticket ER29: if the AI product refuses that sign-in, the app forgets it, as before.
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);

  // When the tap gets the body, and the request with the newer sign-in has its turn
  releaseTap();
  await ChatGptCapture.settle();
  // And another lookup that runs ends
  capture.fetches.answer(1, turnsBody);
  await ChatGptCapture.settle();
  for (const index of [2, 3]) capture.fetches.answer(index, turnsBody);
  await ChatGptCapture.settle();

  // Then the last lookup that waited goes with the newer sign-in of alex (ticket ER07), and each result line names alex
  assert.deepEqual(
    { sent: capture.fetches.signIns(signIns), lines: capture.lookupLines(), errors: capture.errors },
    { sent: ["alex", "alex", "alex", "newer"], lines: Array.from({ length: 4 }, () => `result ${alex}`), errors: [] },
  );
});
