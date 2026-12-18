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
/** The message of the gap line of a lookup that the app did not send, because it had no sign-in of the page. */
const noSignInMessage = "The app has no sign-in of the page, so it did not send GET /backend-api/flora/subagent/thread/turns.";

/**
 * The outcome of four lookups of alex (see `ChatGptCapture.outcome()`), with sorted lines: three lookups went with the
 * sign-in of alex, and the account of sam cancelled the fourth (ticket ER07).
 */
const threeWentOneCancelled = { sent: ["alex", "alex", "alex"], lines: [`not sent ${alex}`, `result ${alex}`, `result ${alex}`, `result ${alex}`], errors: [] };
/**
 * The outcome of four lookups of alex, with the lines in the order of writing: the AI product refused the sign-in of
 * the third lookup, and the fourth went with no sign-in. The second lookup has not ended.
 */
const refusedThirdLookup = { sent: ["alex", "alex", "alex"], lines: [`result ${alex}`, `no sign-in ${alex}`], errors: [] };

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

  /** The page sends GET /backend-api/me with this sign-in, or with none. Gives its request ID. */
  startAccount(signIn?: FakeSignIn): string {
    return this.send({ method: "GET", path: ChatBackend.accountPath, headers: signIn?.headers() ?? {} });
  }

  /** The response of the account request comes, with this email, and ends. */
  endAccount(requestId: string, email: string): void {
    this.page.respond(requestId, "application/json", JSON.stringify({ email }));
  }

  /** The employee sends a prompt with this sign-in, and its answer with one subagent ends: the reader asks for the result of the subagent. */
  answer(signIn: FakeSignIn): void {
    this.page.respond(this.prompt(signIn), "text/event-stream", ChatGptFixtures.text("conversation-subagent.response.sse"));
  }

  /**
   * The employee sends a prompt with this sign-in. Its answer has no subagent, and the browser holds the command of the
   * tap for the body of the answer: each later event of the page waits in the queue of the tap, but the event that the
   * tap handles is not a request event. Resolves when the tap waits. Gives the release of the command.
   */
  async holdAnswerBody(signIn: FakeSignIn): Promise<() => void> {
    const requestId = this.prompt(signIn);
    const release = this.respondWithHeldBody(requestId);
    await this.waitForCommand("the command of the tap for the body of the answer", "Network.streamResourceContent", requestId);
    return release;
  }

  /** The employee sends a prompt with this sign-in. Its answer comes later: see `respondWithHeldBody()`. Gives the request ID. */
  prompt(signIn: FakeSignIn): string {
    const headers = { ...signIn.headers(), "Content-Type": "application/json" };
    return this.send({ method: "POST", path: ChatBackend.conversationPath, headers, body: ChatGptFixtures.text("conversation-follow-up.request.json") });
  }

  /** The answer of the prompt comes, with no subagent, and the browser holds the command of the tap for its body. Gives the release of the command. */
  respondWithHeldBody(requestId: string): () => void {
    const release = this.holdResponseBody();
    this.page.respond(requestId, "text/event-stream", ChatGptFixtures.text("conversation-complete.response.sse"));
    return release;
  }

  /** The page sends a prompt with this sign-in, but the request event has no body: the reader holds the request until the next event. */
  promptWithNoBody(signIn: FakeSignIn): void {
    this.send({ method: "POST", path: ChatBackend.conversationPath, headers: signIn.headers() });
  }

  /** The browser redirects the request with this ID to `path`, with HTTP 302: the redirected request has the same request ID, and this sign-in. */
  redirect(requestId: string, path: string, signIn: FakeSignIn): void {
    this.page.request(requestId, { method: "GET", path, headers: signIn.headers(), redirectStatus: 302 });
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
    const { requestId, release } = this.stopWithHeldBody(signIn);
    await this.waitForCommand("the command of the tap for the body of the stop request", "Network.getRequestPostData", requestId);
    return release;
  }

  /**
   * The page stops an answer with a Blob body, with this sign-in, and the browser will hold the command of the tap for
   * that body, at the turn of the request in the queue of the tap. Gives the request ID and the release of the command.
   */
  stopWithHeldBody(signIn: FakeSignIn): { readonly requestId: string; readonly release: () => void } {
    const release = this.hold("Network.getRequestPostData");
    const stop = ChatGptFixtures.text("stop-conversation.request.json");
    return { requestId: this.send({ method: "POST", path: ChatBackend.stopPath, headers: signIn.headers(), body: stop, bodyByCommand: true }), release };
  }

  /** Holds the next command of the tap for a response body, until the test calls the release. Gives the release. */
  holdResponseBody(): () => void {
    return this.hold("Network.streamResourceContent");
  }

  /** The lookups with these indexes end with a result, in this order, and the code that waits runs. */
  async endLookups(...indexes: number[]): Promise<void> {
    for (const index of indexes) this.fetches.answer(index, turnsBody);
    await ChatGptCapture.settle();
  }

  /** The AI product refuses the sign-in of the lookup with this index, with this HTTP status, and the code that waits runs. */
  async refuseLookup(index: number, status: number): Promise<void> {
    this.fetches.refuse(index, status);
    await ChatGptCapture.settle();
  }

  /**
   * The name in `signIns` of the sign-in of each lookup that went, the lines of the lookups (see `lookupLines()`), in
   * the order of writing or sorted, and the errors of the capture.
   */
  outcome(signIns: Readonly<Record<string, FakeSignIn>>, lines: "written" | "sorted"): { sent: string[]; lines: string[]; errors: unknown[] } {
    const written = this.lookupLines();
    return { sent: this.fetches.signIns(signIns), lines: lines === "sorted" ? written.toSorted() : written, errors: this.errors };
  }

  /**
   * The kind and the user of each line of a lookup: its result, or its not-available gap line when the app did not send
   * it because the account changed (`not sent`) or because it had no sign-in (`no sign-in`).
   */
  lookupLines(): string[] {
    return this.sink.records.flatMap((line) => {
      if (line.type === "response" && line.parentThreadId !== undefined) return [`result ${line.user}`];
      if (line.type !== "gap") return [];
      if (line.message === accountChangedMessage) return [`not sent ${line.user}`];
      return line.message === noSignInMessage ? [`no sign-in ${line.user}`] : [];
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

  /** Waits until the tap sent the command with this method for the request with this ID. */
  private async waitForCommand(what: string, method: string, requestId: string): Promise<void> {
    await Poll.until(what, () => this.page.probe.commands.find((command) => command.method === method && command.requestId === requestId));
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
  await capture.endLookups(0);

  // Then the lookup that waited does not go while the tap waits for the body of a request event: the shell holds its
  // queue during the turn of each request event (review of PR 218)
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex"]);

  // When the tap gets the body, and the reader starts to check the account, while the browser holds the account body
  const releaseAccount = capture.holdResponseBody();
  releaseTap();
  await ChatGptCapture.settle();
  // Then the lookup that waited went at the end of the turn of the stop request, before the turn of the account request:
  // with the sign-in of alex, which the reader saw, and not with the sign-in of sam
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);
  // And a lookup that runs ends during the check
  await capture.endLookups(1);
  // Then no lookup goes during the check
  assert.equal(capture.fetches.count, 3, "A lookup went while the reader checked the account");
  // When the check tells the account of sam
  releaseAccount();
  await ChatGptCapture.settle();
  // And the last lookup that went ends
  await capture.endLookups(2);

  // Then the lookup of alex that waited never went, and its not-available gap line names alex (ticket ER07)
  // And the result line of each lookup that went names alex
  assert.deepEqual(
    capture.outcome(signIns, "sorted"),
    threeWentOneCancelled,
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
  await capture.endLookups(0);
  // Then the lookup that waited does not go while the tap waits for the body of the stop request (review of PR 218)
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex"]);

  // When the tap gets the body, and the request with the newer sign-in has its turn
  releaseTap();
  await ChatGptCapture.settle();
  // Then the lookup that waited went at the end of the turn of the stop request, with the sign-in that the tap gave
  // last: the older sign-in of alex. This is the trade-off of ticket ER29: if the AI product refuses that sign-in, the
  // app forgets it, as before.
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);
  // And another lookup that runs ends
  await capture.endLookups(1);
  await capture.endLookups(2, 3);

  // Then the last lookup that waited goes with the newer sign-in of alex (ticket ER07), and each result line names alex
  assert.deepEqual(
    capture.outcome(signIns, "written"),
    { sent: ["alex", "alex", "alex", "newer"], lines: Array.from({ length: 4 }, () => `result ${alex}`), errors: [] },
  );
});

// Review of PR 218, P1: a refused sign-in. The shell compares sign-ins by the values of their headers, and a copy of a
// refused sign-in that CDP gave before the refusal does not make it usable again.

test(`${ticket}: a sign-in that the AI product refused is not used again when the turn of an older copy came before the refusal`, async (t) => {
  const signIns = { alex: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the tap waits for the body of an answer: each later event of the page waits in the queue of the tap
  const releaseBody = await capture.holdAnswerBody(signIns.alex);
  // And the page sends a request of the API with the same sign-in of alex: a copy of the sign-in waits in the queue
  capture.refresh(signIns.alex);
  // And a lookup that runs ends: a lookup that waited goes with the sign-in of alex
  await capture.endLookups(0);
  assert.equal(capture.fetches.count, 3, "The lookup that waited did not go");
  // And the tap gets the body, and the copy of the sign-in has its turn
  releaseBody();
  await ChatGptCapture.settle();

  // When the AI product refuses the sign-in of that lookup with HTTP 401: the last lookup that waited goes
  await capture.refuseLookup(2, 401);

  // Then the last lookup does not go with the refused sign-in: the app has no sign-in of the page
  assert.deepEqual(
    capture.outcome(signIns, "written"),
    refusedThirdLookup,
  );
});

test(`${ticket}: a sign-in that the AI product refused is not used again when the turn of an older copy comes after the refusal`, async (t) => {
  const signIns = { alex: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the tap waits for the body of an answer: each later event of the page waits in the queue of the tap
  const releaseBody = await capture.holdAnswerBody(signIns.alex);
  // And the page sends its account request, here with no sign-in, so that the only copy of the sign-in whose turn comes
  // after the refusal is the next request
  const account = capture.startAccount();
  // And the page stops an answer with the same sign-in of alex, and the browser will hold the body of the stop request
  const stop = capture.stopWithHeldBody(signIns.alex);
  // And a lookup that runs ends: a lookup that waited goes with the sign-in of alex
  await capture.endLookups(0);
  assert.equal(capture.fetches.count, 3, "The lookup that waited did not go");
  // And the tap gets the body of the answer: the reader starts to check the account, and the tap waits for the body of
  // the stop request
  releaseBody();
  await ChatGptCapture.settle();

  // When the AI product refuses the sign-in of the lookup with HTTP 403, while the check holds the last lookup
  await capture.refuseLookup(2, 403);
  // And the tap gets the body of the stop request: the copy of the sign-in has its turn after the refusal
  stop.release();
  await ChatGptCapture.settle();
  // And the check tells the account of alex again
  capture.endAccount(account, alex);
  await ChatGptCapture.settle();

  // Then the last lookup does not go with the refused sign-in: the app has no sign-in of the page
  assert.deepEqual(
    capture.outcome(signIns, "written"),
    refusedThirdLookup,
  );
});

test(`${ticket}: after a refusal, a sign-in that the page sends again, and a newer sign-in, reach the later lookups`, async (t) => {
  const signIns = { alex: new FakeSignIn(), newer: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the AI product refuses the sign-in of a lookup with HTTP 401: the two lookups that waited go with no sign-in
  await capture.refuseLookup(0, 401);

  // When the page sends the same sign-in of alex again, after the refusal, and an answer with one subagent ends
  capture.answer(signIns.alex);
  await ChatGptCapture.settle();
  // And the AI product refuses that sign-in again with HTTP 403
  await capture.refuseLookup(2, 403);
  // And the page sends a newer sign-in of alex, and an answer with one subagent ends
  capture.answer(signIns.newer);
  await ChatGptCapture.settle();

  // Then the lookup after each new request of the page goes with the sign-in of that request
  assert.deepEqual(
    capture.outcome(signIns, "written"),
    { sent: ["alex", "alex", "alex", "newer"], lines: [`no sign-in ${alex}`, `no sign-in ${alex}`], errors: [] },
  );
});

// Review of PR 218, P1: a new sign-in that the page sends on another request of the API, while its account request
// waits in the queue of the tap.

test(`${ticket}: a new sign-in on a request of the API before the account request does not reach the lookups before the check of the account`, async (t) => {
  const signIns = { alex: new FakeSignIn(), sam: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // When the employee sends a prompt as alex
  const prompt = capture.prompt(signIns.alex);
  // And sam signs in, and the page sends a request of the API that the reader does not read, with the sign-in of sam
  capture.refresh(signIns.sam);
  // And the answer of alex comes, and the browser holds its body: each later event waits in the queue of the tap
  const releaseBody = capture.respondWithHeldBody(prompt);
  // And the page sends the account request of sam
  const account = capture.startAccount(signIns.sam);
  await ChatGptCapture.settle();
  // And a lookup that runs ends, while the account request waits in the queue of the tap
  await capture.endLookups(0);

  // Then the lookup that waited goes with the sign-in of alex, and not with the sign-in of sam
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);

  // When the tap gets the body, and the check tells the account of sam
  capture.endAccount(account, sam);
  releaseBody();
  await ChatGptCapture.settle();
  // And the lookups that went end
  await capture.endLookups(1, 2);

  // Then the lookup of alex that waited never went (ticket ER07), and no lookup went with the sign-in of sam
  assert.deepEqual(
    capture.outcome(signIns, "sorted"),
    threeWentOneCancelled,
  );
});

// Review of PR 218, P2: a request event whose delivery to the reader throws.

test(`${ticket}: the sign-in of an account request does not reach the lookups when the reader throws for the request`, async (t) => {
  const signIns = { alex: new FakeSignIn(), sam: new FakeSignIn() };
  const failure = new Error("The event log is closed.");
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the page sent a prompt with no body in its request event: the reader holds it until the next event
  capture.promptWithNoBody(signIns.alex);
  await ChatGptCapture.settle();
  // And the event log fails each write
  capture.sink.failWith(failure);
  // When sam signs in: the reader throws for the account request of sam, when it writes the line of the held prompt
  capture.startAccount(signIns.sam);
  await ChatGptCapture.settle();
  // And a lookup that runs ends
  await capture.endLookups(0);

  // Then the lookup that waited goes with the sign-in of alex, and not with the sign-in of sam
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);
  // And the capture reported only the failed writes
  assert.ok(capture.errors.length > 0 && capture.errors.every((error) => error === failure), "The capture did not report the failed write");
});

// Review of PR 218, P2: a redirect of the account request, in one request event.

test(`${ticket}: no lookup goes during a redirect of the account request to another account request, and the check of the new account cancels the lookups that wait`, async (t) => {
  const signIns = { alex: new FakeSignIn(), sam: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And sam signs in: the reader starts to check the account
  const account = capture.startAccount(signIns.sam);
  await ChatGptCapture.settle();
  // And a lookup that runs ends during the check
  await capture.endLookups(0);

  // When the browser redirects the account request to another account request
  capture.redirect(account, `${ChatBackend.accountPath}?next=1`, signIns.sam);
  await ChatGptCapture.settle();

  // Then no lookup goes between the end of the first check and the start of the second check
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex"]);

  // When the second check tells the account of sam
  capture.endAccount(account, sam);
  await ChatGptCapture.settle();
  // And the last lookup that went ends
  await capture.endLookups(1);

  // Then the two lookups of alex that waited never went (ticket ER07)
  assert.deepEqual(
    capture.outcome(signIns, "sorted"),
    { sent: ["alex", "alex"], lines: [`not sent ${alex}`, `not sent ${alex}`, `result ${alex}`, `result ${alex}`], errors: [] },
  );
});

test(`${ticket}: a redirect of the account request that starts no other check lets the lookups that wait go at the end of its turn`, async (t) => {
  const signIns = { alex: new FakeSignIn() };
  // Given the page of alex, with two lookups that run and two that wait
  const capture = await fourLookups(t, signIns.alex);
  // And the page sends the account request of alex again: the reader starts to check the account
  const account = capture.startAccount(signIns.alex);
  await ChatGptCapture.settle();
  // And a lookup that runs ends during the check
  await capture.endLookups(0);
  assert.equal(capture.fetches.count, 2, "A lookup went during the check");

  // When the browser redirects the account request to an address that the reader does not read
  capture.redirect(account, "/auth/login", signIns.alex);
  await ChatGptCapture.settle();

  // Then the lookup that waited goes, with the sign-in of alex
  assert.deepEqual(capture.fetches.signIns(signIns), ["alex", "alex", "alex"]);
});
